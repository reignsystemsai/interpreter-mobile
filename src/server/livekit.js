const { AccessToken, RoomServiceClient, TrackSource } = require("livekit-server-sdk");

function isLiveKitConfigured() {
  return Boolean(process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET);
}

async function createVoiceToken({ identity, roomName }) {
  if (!isLiveKitConfigured()) throw new Error("LiveKit is not configured");
  const token = new AccessToken(process.env.LIVEKIT_API_KEY, process.env.LIVEKIT_API_SECRET, {
    identity,
    name: identity,
    ttl: "10m"
  });
  token.addGrant({
    room: roomName,
    roomJoin: true,
    canPublish: true,
    canPublishData: false,
    canPublishSources: [TrackSource.MICROPHONE],
    canSubscribe: true
  });
  return token.toJwt();
}

async function verifyLiveKitCredentials() {
  if (!isLiveKitConfigured()) return { ok: false, code: "LIVEKIT_NOT_CONFIGURED" };
  try {
    const url = new URL(process.env.LIVEKIT_URL);
    if (url.protocol === "wss:") url.protocol = "https:";
    if (url.protocol === "ws:") url.protocol = "http:";
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
      return { ok: false, code: "LIVEKIT_INVALID_URL" };
    }
    const client = new RoomServiceClient(url.toString(), process.env.LIVEKIT_API_KEY, process.env.LIVEKIT_API_SECRET, { requestTimeout: 8 });
    await client.listRooms(["speaktele-credential-check"]);
    return { ok: true };
  } catch (error) {
    const networkCode = error.cause?.code;
    const code = Number.isInteger(error.status) ? `HTTP_${error.status}`
      : error.code === "ERR_INVALID_URL" ? "LIVEKIT_INVALID_URL"
      : ["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ETIMEDOUT", "UND_ERR_CONNECT_TIMEOUT"].includes(networkCode)
        ? networkCode : "LIVEKIT_REQUEST_FAILED";
    return { ok: false, code };
  }
}

module.exports = { createVoiceToken, isLiveKitConfigured, verifyLiveKitCredentials };
