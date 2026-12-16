const crypto = require("crypto");
const express = require("express");

const { getSupabaseAdmin, isSupabaseConfigured } = require("../supabase");
const { createVoiceToken, isLiveKitConfigured } = require("../livekit");
const { queueCallPush } = require("../routes/callPush");
const { writeWithRetry } = require("./CallCapture");
const { LANGUAGE_NAMES, TranslatorBridge } = require("./TranslatorBridge");

const router = express.Router();
const calls = new Map();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const FINAL = new Set(["declined", "ended", "failed"]);
const VOICES = new Set(["male", "female"]);
const MAX_CALL_MS = 30 * 60_000;

async function issueTranslatorToken(roomName, identity) {
  const admin = getSupabaseAdmin();
  if (!admin) throw new Error("Supabase token signer is not configured");
  const { data, error } = await admin.rpc("issue_translator_livekit_token", {
    p_room_name: roomName,
    p_identity: identity
  });
  if (error && !error.code && /fetch failed|networkerror|network request failed/i.test(error.message) && isLiveKitConfigured()) {
    const transportCode = error.details?.match(/\b(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT)\b/)?.[1];
    console.warn("[Translator] Vault signer unreachable; using Render LiveKit signer", {
      transportCode: transportCode || "unknown",
      interpreterProjectConfigured: new URL(process.env.SUPABASE_URL).hostname === "dgiwbhgxjqisroilttok.supabase.co"
    });
    return {
      participantToken: await createVoiceToken({ roomName, identity }),
      serverUrl: process.env.LIVEKIT_URL
    };
  }
  if (error || !data?.participant_token || !data?.server_url) {
    throw new Error(error?.message || "Translator token could not be issued");
  }
  return { participantToken: data.participant_token, serverUrl: data.server_url };
}

function publicCall(call) {
  return {
    id: call.id, callerIdentity: call.callerIdentity, callerLabel: call.callerLabel,
    recipientIdentity: call.recipientIdentity, recipientLabel: call.recipientLabel,
    status: call.status, createdAt: call.createdAt
  };
}

function participant(call, deviceId) {
  return call && (call.callerIdentity === deviceId || call.recipientIdentity === deviceId);
}

async function startCapture(call, admin) {
  try {
    await writeWithRetry(() => admin.rpc("start_translator_capture_call", {
      p_call_id: call.id,
      p_caller_device_id: call.callerIdentity,
      p_recipient_device_id: call.recipientIdentity,
      p_caller_language: call.callerLanguage,
      p_recipient_language: call.recipientLanguage,
      p_caller_voice: call.callerVoice,
      p_recipient_voice: call.recipientVoice,
      p_created_at: new Date(call.createdAt).toISOString()
    }));
    call.captureAdmin = admin;
  } catch {
    console.error("[Translator] unable to persist call for capture", { callId: call.id });
  }
}

async function closeCall(call) {
  clearTimeout(call.expiration);
  await call.startup?.catch(() => undefined);
  const admin = call.captureAdmin;
  const bridgeClosed = call.bridge?.stop();
  if (admin) {
    try {
      await writeWithRetry(() => admin.rpc("finish_translator_capture_call", {
        p_call_id: call.id,
        p_caller_device_id: call.callerIdentity,
        p_recipient_device_id: call.recipientIdentity,
        p_status: call.status === "declined" ? "declined" : "ended",
        p_ended_at: new Date(call.endedAt).toISOString()
      }));
    } catch {
      console.error("[Translator] unable to mark captured call ended", { callId: call.id });
    }
  }
  await bridgeClosed;
}

function endCall(call, status) {
  if (call.closing) return;
  call.status = status;
  call.endedAt = Date.now();
  call.closing = closeCall(call).catch(() => {
    console.error("[Translator] call cleanup failed", { callId: call.id });
  });
}

function expireCalls() {
  for (const [id, call] of calls) {
    if (FINAL.has(call.status) && call.endedAt < Date.now() - 60_000) calls.delete(id);
  }
}

async function connectCall(call) {
  // Keep the client-visible bridge identity and track names while isolating the
  // two participants in different LiveKit rooms on the server.
  call.rooms = { caller: `translator-${call.id}`, recipient: `translator-${crypto.randomUUID()}` };
  const bridgeIdentity = `translator:${call.id}`;
  const [recipientAccess, callerBridge, recipientBridge] = await Promise.all([
    issueTranslatorToken(call.rooms.recipient, call.recipientIdentity),
    issueTranslatorToken(call.rooms.caller, bridgeIdentity),
    issueTranslatorToken(call.rooms.recipient, bridgeIdentity)
  ]);
  const bridgeAccess = {
    caller: { ...callerBridge, roomName: call.rooms.caller },
    recipient: { ...recipientBridge, roomName: call.rooms.recipient }
  };
  if (call.status !== "connecting") return;
  await startCapture(call, getSupabaseAdmin());
  if (call.status !== "connecting") return;
  call.bridge = new TranslatorBridge(call, bridgeAccess, call.captureAdmin);
  await call.bridge.start();
  return recipientAccess;
}

router.post("/", (req, res) => {
  expireCalls();
  const { callerIdentity, callerLabel, callerLanguage, callerVoice, recipientIdentity, recipientLabel, recipientLanguage, recipientVoice, handoff } = req.body ?? {};
  if (!UUID.test(callerIdentity) || !UUID.test(recipientIdentity) || callerIdentity === recipientIdentity
    || !LANGUAGE_NAMES[callerLanguage] || !LANGUAGE_NAMES[recipientLanguage] || callerLanguage === recipientLanguage
    || !VOICES.has(callerVoice) || !VOICES.has(recipientVoice)) {
    return res.status(400).json({ error: "Invalid Translator Call configuration." });
  }
  if ([...calls.values()].some((call) => !FINAL.has(call.status) && [call.callerIdentity, call.recipientIdentity].some((id) => id === callerIdentity || id === recipientIdentity))) {
    return res.status(409).json({ error: "One of these devices is already in a Translator Call." });
  }
  const id = crypto.randomUUID();
  calls.set(id, {
    id, callerIdentity, callerLabel: String(callerLabel || "Caller").slice(0, 100), callerLanguage, callerVoice,
    recipientIdentity, recipientLabel: String(recipientLabel || "Contact").slice(0, 100), recipientLanguage, recipientVoice,
    status: "ringing", createdAt: Date.now(), endedAt: null, bridge: null
  });
  const created = calls.get(id);
  created.expiration = setTimeout(() => {
    endCall(created, "ended");
    calls.delete(id);
  }, MAX_CALL_MS);
  created.expiration.unref();
  if (handoff !== true) queueCallPush(getSupabaseAdmin(), { callId: id, recipientId: recipientIdentity, kind: "translator", createdAt: created.createdAt });
  return res.status(201).json({ call: publicCall(created) });
});

router.get("/incoming", (req, res) => {
  expireCalls();
  const deviceId = req.query.deviceId;
  if (!UUID.test(deviceId)) return res.status(400).json({ error: "Invalid device." });
  const call = [...calls.values()].find((candidate) => candidate.recipientIdentity === deviceId && candidate.status === "ringing");
  return res.json({ call: call ? publicCall(call) : null });
});

router.get("/:callId", (req, res) => {
  const call = calls.get(req.params.callId);
  if (!participant(call, req.query.deviceId)) return res.status(404).json({ error: "Translator Call not found." });
  return res.json({ call: publicCall(call) });
});

router.post("/:callId/answer", async (req, res) => {
  const call = calls.get(req.params.callId);
  if (!call || call.recipientIdentity !== req.body?.deviceId || call.status !== "ringing") return res.status(409).json({ error: "Translator Call is no longer available." });
  if (!isSupabaseConfigured()) return res.status(503).json({ error: "Calling is not configured." });
  call.status = "connecting";
  call.startup = connectCall(call);
  try {
    const recipientAccess = await call.startup;
    if (call.status !== "connecting") return res.status(409).json({ error: "Translator Call is no longer available." });
    call.status = "active";
    return res.json({ call: publicCall(call), ...recipientAccess });
  } catch (error) {
    endCall(call, "failed");
    console.error("[Translator] startup failed", { callId: call.id, reason: error instanceof Error ? error.message : "unknown" });
    return res.status(502).json({ error: "Translator could not start. Please try again." });
  }
});

router.post("/:callId/token", async (req, res) => {
  const call = calls.get(req.params.callId);
  const deviceId = req.body?.deviceId;
  if (!participant(call, deviceId) || call.status !== "active") return res.status(409).json({ error: "Translator Call is not active." });
  try {
    const access = await issueTranslatorToken(call.rooms[deviceId === call.callerIdentity ? "caller" : "recipient"], deviceId);
    return res.json({ serverUrl: access.serverUrl, participantToken: access.participantToken });
  } catch (error) {
    console.error("[Translator] token failed", { callId: call.id, reason: error instanceof Error ? error.message : "unknown" });
    return res.status(502).json({ error: "Translator could not connect. Please try again." });
  }
});

router.post("/:callId/end", async (req, res) => {
  const call = calls.get(req.params.callId);
  if (!participant(call, req.body?.deviceId)) return res.status(404).json({ error: "Translator Call not found." });
  if (call.status === "ringing" && call.callerIdentity === req.body?.deviceId) {
    queueCallPush(getSupabaseAdmin(), { callId: call.id, recipientId: call.recipientIdentity, kind: "translator", createdAt: call.createdAt, cancel: true });
  }
  endCall(call, req.body?.status === "declined" ? "declined" : "ended");
  return res.status(204).end();
});

module.exports = { calls, issueTranslatorToken, participant, publicCall, router };
