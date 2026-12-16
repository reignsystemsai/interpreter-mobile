const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { test } = require("node:test");
const { AccessToken, EgressInfo, EgressStatus } = require("livekit-server-sdk");
const { RealtimeDirection } = require("../src/server/translator/TranslatorBridge");
const { recordingWebhook } = require("../src/server/translator/CallCapture");

const callId = "40000000-0000-4000-8000-000000000001";
const caller = "40000000-0000-4000-8000-000000000002";
const recipient = "40000000-0000-4000-8000-000000000003";

function startDirection(role, rows) {
  const outgoing = [];
  const direction = new RealtimeDirection({
    admin: { from(table) {
      assert.equal(table, "call_transcripts");
      return { upsert: async (row) => { rows.push(row); return {}; } };
    } },
    callId, sourceDeviceId: role === "caller" ? caller : recipient,
    sourceLanguage: role === "caller" ? "en" : "es", sourceRole: role,
    targetLanguage: role === "caller" ? "es" : "en", voice: "female"
  });
  direction.socket = { readyState: 1, send: (json) => outgoing.push(JSON.parse(json)), close() {} };
  return { direction, outgoing };
}

function begin(direction, id) {
  direction.handleUtteranceEvent({ type: "input_audio_buffer.speech_started", item_id: id, audio_start_ms: 0 });
  direction.handleUtteranceEvent({ type: "input_audio_buffer.committed", item_id: id });
}

function translate(direction, id, transcript) {
  direction.handleUtteranceEvent({
    type: "response.done",
    response: {
      status: "completed", metadata: { source_item_id: id },
      output: [{ content: [{ type: "output_audio", transcript }] }]
    }
  });
}

function transcribe(direction, id, transcript) {
  direction.handleUtteranceEvent({ type: "conversation.item.input_audio_transcription.completed", item_id: id, transcript });
}

test("pairs original and translated text by input item across both directions and out-of-order ASR", async () => {
  const rows = [];
  const { direction: a, outgoing: aRequests } = startDirection("caller", rows);
  const { direction: b } = startDirection("recipient", rows);
  begin(a, "item_a1");
  begin(a, "item_a2");
  begin(b, "item_b1");
  assert.deepEqual(aRequests.map((event) => event.response.input[0].id), ["item_a1"]);
  transcribe(a, "item_a2", "Meet me at five.");
  translate(a, "item_a1", "Son las cuatro.");
  assert.deepEqual(aRequests.map((event) => event.response.metadata.source_item_id), ["item_a1", "item_a2"]);
  translate(a, "item_a2", "Encuéntrame a las cinco.");
  transcribe(a, "item_a1", "It is four o'clock.");
  transcribe(b, "item_b1", "Hasta luego.");
  translate(b, "item_b1", "See you later.");
  transcribe(b, "item_b1", "Hasta luego.");
  await Promise.all([a.close(), b.close()]);
  assert.deepEqual(rows.map((row) => [
    row.call_id, row.speaker_device_id, row.speaker_role,
    row.spoken_language, row.original_text, row.translated_text, row.translated_language
  ]), [
    [callId, caller, "caller", "en", "Meet me at five.", "Encuéntrame a las cinco.", "es"],
    [callId, caller, "caller", "en", "It is four o'clock.", "Son las cuatro.", "es"],
    [callId, recipient, "recipient", "es", "Hasta luego.", "See you later.", "en"]
  ]);
  assert.ok(rows.every((row) => Number.isFinite(Date.parse(row.started_at))));
});

test("requires a signed Egress webhook and records the completed private object", async (t) => {
  const key = "TestApiKey";
  const secret = "test-signing-key-for-translator-egress";
  const oldKey = process.env.LIVEKIT_API_KEY;
  const oldSecret = process.env.LIVEKIT_API_SECRET;
  process.env.LIVEKIT_API_KEY = key;
  process.env.LIVEKIT_API_SECRET = secret;
  t.after(() => {
    if (oldKey === undefined) delete process.env.LIVEKIT_API_KEY;
    else process.env.LIVEKIT_API_KEY = oldKey;
    if (oldSecret === undefined) delete process.env.LIVEKIT_API_SECRET;
    else process.env.LIVEKIT_API_SECRET = oldSecret;
  });

  const rows = [];
  const admin = { from(table) {
    if (table === "app_calls") return {
      select() { return this; }, eq() { return this; },
      async maybeSingle() { return { data: { id: callId } }; }
    };
    assert.equal(table, "call_recordings");
    return { upsert: async (row) => { rows.push(row); return {}; } };
  } };
  const handler = recordingWebhook(() => admin);
  const body = JSON.stringify({
    event: "egress_ended",
    egressInfo: new EgressInfo({
      roomName: "translator-" + callId,
      egressId: "EG_test",
      status: EgressStatus.EGRESS_COMPLETE,
      fileResults: [{ filename: callId + ".ogg", size: 16000n, duration: 2_400_000_000n }]
    }).toJson()
  });
  const token = new AccessToken(key, secret);
  token.sha256 = createHash("sha256").update(body).digest("base64");
  const response = { sendStatus(code) { return code; } };
  assert.equal(await handler({ body, get: () => "bogus" }, response), 401);
  assert.equal(rows.length, 0);
  const auth = await token.toJwt();
  assert.equal(await handler({ body, get: () => auth }, response), 204);
  assert.deepEqual(rows, [{
    call_id: callId, storage_path: "call-recordings/" + callId + ".ogg", duration_s: 2.4
  }]);
});
