const { setTimeout: delay } = require("node:timers/promises");
const {
  EgressClient, EgressStatus, EncodedFileOutput, EncodedFileType, S3Upload, WebhookConfig, WebhookReceiver
} = require("livekit-server-sdk");

const BUCKET = "call-recordings";
const WEBHOOK_PATH = "/api/translator-egress";
const ROOM_ID = /^translator-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const httpUrl = (url) => new URL(url.replace(/^ws/, "http"));

async function writeWithRetry(write) {
  for (const pause of [0, 200, 1000]) {
    if (pause) await delay(pause);
    const { error } = await write();
    if (!error) return;
    if (pause === 1000) throw new Error(error.code || "database request failed");
  }
}

async function saveRecording(admin, egress) {
  const callId = ROOM_ID.exec(egress.roomName)?.[1];
  if (!callId || egress.status !== EgressStatus.EGRESS_COMPLETE) return;
  const filename = callId + ".ogg";
  const file = egress.fileResults.find((result) => result.filename === filename);
  if (!file || file.size <= 0n || file.duration <= 0n) {
    console.warn("[Translator] recording completed without the expected audio file", { callId });
    return;
  }
  const { data: call, error } = await admin.from("app_calls").select("id")
    .eq("id", callId).eq("translation_enabled", true).eq("app_id", "interpreter").maybeSingle();
  if (error) throw new Error(error.code || "call lookup failed");
  if (!call) return;
  // FileInfo.duration is expressed in nanoseconds.
  await writeWithRetry(() => admin.from("call_recordings").upsert({
    call_id: callId,
    storage_path: BUCKET + "/" + filename,
    duration_s: Math.max(0.001, Number(file.duration) / 1e9)
  }, { onConflict: "call_id", ignoreDuplicates: true }));
  console.info("[Translator] recording stored", { callId });
}

function recordingClient(serverUrl) {
  const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = process.env;
  if (!LIVEKIT_URL || !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET ||
      httpUrl(LIVEKIT_URL).origin !== httpUrl(serverUrl).origin) {
    throw new Error("LiveKit Egress signer does not match the Translator room");
  }
  return new EgressClient(httpUrl(serverUrl).origin, LIVEKIT_API_KEY, LIVEKIT_API_SECRET, { requestTimeout: 12 });
}

async function startRecording(callId, roomName, serverUrl) {
  const { SUPABASE_S3_ENDPOINT, SUPABASE_S3_REGION, SUPABASE_S3_ACCESS_KEY_ID,
    SUPABASE_S3_SECRET_ACCESS_KEY, RENDER_EXTERNAL_URL, LIVEKIT_API_KEY, SUPABASE_URL } = process.env;
  if (!SUPABASE_S3_ENDPOINT || !SUPABASE_S3_REGION || !SUPABASE_S3_ACCESS_KEY_ID ||
      !SUPABASE_S3_SECRET_ACCESS_KEY || !RENDER_EXTERNAL_URL) {
    throw new Error("Recording storage is not configured");
  }
  const endpoint = new URL(SUPABASE_S3_ENDPOINT);
  const project = new URL(SUPABASE_URL).hostname.split(".")[0];
  const storageHosts = [project + ".storage.supabase.co", project + ".supabase.co"];
  if (endpoint.protocol !== "https:" || !storageHosts.includes(endpoint.hostname) ||
      endpoint.pathname.replace(/\/$/, "") !== "/storage/v1/s3" || endpoint.username ||
      endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error("Recording storage must be the Interpreter Supabase S3 endpoint");
  }
  const client = recordingClient(serverUrl);
  const file = new EncodedFileOutput({
    fileType: EncodedFileType.OGG,
    filepath: callId + ".ogg",
    disableManifest: true,
    output: {
      case: "s3",
      value: new S3Upload({
        accessKey: SUPABASE_S3_ACCESS_KEY_ID,
        secret: SUPABASE_S3_SECRET_ACCESS_KEY,
        region: SUPABASE_S3_REGION,
        endpoint: endpoint.href.replace(/\/$/, ""),
        bucket: BUCKET,
        forcePathStyle: true
      })
    }
  });
  const result = await client.startRoomCompositeEgress(roomName, file, {
    audioOnly: true,
    webhooks: [new WebhookConfig({ url: new URL(WEBHOOK_PATH, RENDER_EXTERNAL_URL).href, signingKey: LIVEKIT_API_KEY })]
  });
  if (![EgressStatus.EGRESS_STARTING, EgressStatus.EGRESS_ACTIVE].includes(result.status)) {
    throw new Error("LiveKit did not start the recording");
  }
  console.info("[Translator] recording requested", { callId, egressId: result.egressId });
  return { client, egressId: result.egressId };
}

async function finishRecording(admin, { client, egressId }) {
  let result;
  try {
    result = await client.stopEgress(egressId);
  } catch {
    // The room or webhook may already have finished the export.
    [result] = await client.listEgress({ egressId });
  }
  for (const pause of [0, 1000, 2000, 4000, 8000]) {
    if (pause) {
      await delay(pause);
      [result] = await client.listEgress({ egressId });
    }
    if (!result || result.status < EgressStatus.EGRESS_COMPLETE) continue;
    if (result.status !== EgressStatus.EGRESS_COMPLETE) throw new Error("LiveKit recording did not complete");
    return saveRecording(admin, result);
  }
  // The per-egress webhook handles uploads that are still finalizing.
}

function recordingWebhook(getAdmin) {
  return async (req, res) => {
    const { LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = process.env;
    if (!LIVEKIT_API_KEY || !LIVEKIT_API_SECRET) return res.sendStatus(503);
    let event;
    try {
      const receiver = new WebhookReceiver(LIVEKIT_API_KEY, LIVEKIT_API_SECRET);
      event = await receiver.receive(req.body, req.get("authorization"));
    } catch {
      return res.sendStatus(401);
    }
    if (event.event !== "egress_ended" || !event.egressInfo) return res.sendStatus(204);
    const admin = getAdmin();
    if (!admin) return res.sendStatus(503);
    try {
      await saveRecording(admin, event.egressInfo);
      return res.sendStatus(204);
    } catch {
      console.error("[Translator] recording metadata write failed", { egressId: event.egressInfo.egressId });
      return res.sendStatus(503);
    }
  };
}

module.exports = { WEBHOOK_PATH, recordingWebhook, startRecording, finishRecording, writeWithRetry };
