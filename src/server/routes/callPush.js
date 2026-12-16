const express = require("express");

const { getSupabaseAdmin } = require("../supabase");
const { EXPO_PUSH_URL, validExpoPushToken } = require("../push");

const router = express.Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CALL_TTL_SECONDS = 45;
const queuedClassicPushes = new Map();

router.put("/device", async (req, res) => {
  const { deviceId, phone, email, token } = req.body ?? {};
  const registrationDevice = typeof deviceId === "string" && UUID.test(deviceId)
    ? deviceId.slice(0, 8)
    : "invalid";
  const reply = (status) => {
    console.info("[CallPush] registration", {
      status, device: registrationDevice, hasToken: typeof token === "string" && token.length > 0
    });
    return res.status(status);
  };
  if (!UUID.test(deviceId) || typeof phone !== "string" || typeof email !== "string" ||
      !(token === null || (validExpoPushToken(token) && /^[A-Za-z]+\[[\w-]{1,250}\]$/.test(token)))) {
    return reply(400).json({ error: "Invalid call notification registration." });
  }
  const admin = getSupabaseAdmin();
  if (!admin) return reply(503).end();
  const { data, error } = await admin.from("speak_profiles").select("device_id")
    .eq("device_id", deviceId).eq("phone_e164", phone).eq("email", email).maybeSingle();
  if (error) return reply(500).end();
  if (!data) return reply(404).end();
  const devices = admin.from("interpreter_call_push_devices");
  const result = token === null
    ? await devices.delete().eq("device_id", deviceId)
    : await devices.upsert({ device_id: deviceId, expo_token: token });
  return reply(result.error ? 500 : 204).end();
});

async function sendCallPush(admin, { callId, recipientId, kind, createdAt, cancel = false }) {
  if (!admin) return;
  const expiresAt = createdAt + CALL_TTL_SECONDS * 1000;
  const ttl = Math.floor((expiresAt - Date.now()) / 1000);
  if (ttl <= 0) return;
  const { data, error } = await admin.from("interpreter_call_push_devices").select("expo_token")
    .eq("device_id", recipientId).maybeSingle();
  if (error) throw new Error("Call notification registration lookup failed");
  const token = data?.expo_token;
  if (!validExpoPushToken(token)) return;
  const response = await fetch(EXPO_PUSH_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(5000),
    body: JSON.stringify({
      to: token,
      priority: "high",
      channelId: "calls",
      ttl,
      data: { type: cancel ? "interpreter_call_cancelled" : "interpreter_incoming_call", callId, kind, expiresAt }
    })
  });
  if (!response.ok) throw new Error(`Call push HTTP status ${response.status}`);
  const ticket = (await response.json()).data;
  if (ticket?.details?.error === "DeviceNotRegistered") {
    await admin.from("interpreter_call_push_devices").delete().eq("device_id", recipientId).eq("expo_token", token);
  } else if (ticket?.status !== "ok") {
    throw new Error("Expo did not accept the call push");
  }
}

function queueCallPush(admin, options) {
  void sendCallPush(admin, options).catch((error) => {
    console.warn("[CallPush] delivery failed", { callId: options.callId, reason: error.message });
  });
}

router.post("/classic/:callId", async (req, res) => {
  const { callId } = req.params;
  const { deviceId, cancel = false } = req.body ?? {};
  if (!UUID.test(callId) || !UUID.test(deviceId) || typeof cancel !== "boolean") return res.status(400).end();
  const admin = getSupabaseAdmin();
  if (!admin) return res.status(503).end();
  const { data, error } = await admin.rpc("get_interpreter_classic_call_push", {
    p_call_id: callId, p_device_id: deviceId, p_cancel: cancel
  }).maybeSingle();
  if (error) return res.status(500).end();
  if (!data) return res.status(404).end();
  const createdAt = Date.parse(data.created_at);
  const cutoff = Date.now() - CALL_TTL_SECONDS * 1000;
  for (const [key, date] of queuedClassicPushes) {
    if (date <= cutoff) queuedClassicPushes.delete(key);
  }
  const key = `${callId}:${cancel}`;
  if (!queuedClassicPushes.has(key)) {
    queuedClassicPushes.set(key, createdAt);
    queueCallPush(admin, { callId, recipientId: data.recipient_device_id, kind: "classic", createdAt, cancel });
  }
  return res.status(202).end();
});

module.exports = { queueCallPush, router };
