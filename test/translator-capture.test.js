const assert = require("node:assert/strict");
const { test } = require("node:test");
const { RealtimeDirection } = require("../src/server/translator/TranslatorBridge");
const { CallRecording, purgeExpiredRecordings } = require("../src/server/translator/CallRecording");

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

test("mixes both microphone sides into one WAV and saves its private path", async () => {
  const events = [];
  const admin = {
    storage: { from(bucket) {
      assert.equal(bucket, "call-recordings");
      return { async upload(name, blob, options) {
        const wav = Buffer.from(await blob.arrayBuffer());
        assert.equal(wav.toString("ascii", 0, 4), "RIFF");
        assert.equal(wav.toString("ascii", 8, 12), "WAVE");
        assert.equal(wav.readUInt32LE(24), 12000);
        assert.equal(wav.readUInt32LE(40), 960);
        assert.equal(wav.readInt16LE(44), 2100);
        assert.equal(wav.readInt16LE(44 + 480), 100);
        assert.equal(options.contentType, "audio/wav");
        events.push(name);
        return {};
      } };
    } },
    from(table) {
      assert.equal(table, "call_recordings");
      return { async upsert(row) { events.push(row); return {}; } };
    }
  };
  const recording = new CallRecording(admin, callId);
  recording.capture("caller", new Int16Array(480).fill(100), 1000);
  recording.capture("recipient", new Int16Array(480).fill(2000), 1000);
  recording.capture("caller", new Int16Array(480).fill(100), 1020);
  await Promise.all([recording.finish(), recording.finish()]);
  assert.deepEqual(events, [callId + ".wav", {
    call_id: callId, storage_path: "call-recordings/" + callId + ".wav", duration_s: 0.04
  }]);
});

test("removes expired storage objects before deleting their metadata", async () => {
  const path = callId + ".wav";
  const now = Date.parse("2026-12-16T00:00:00Z");
  const before = "2026-12-09T00:00:00.000Z";
  const operations = [];
  const admin = {
    async rpc(name, args) {
      assert.equal(name, "expired_translator_recordings");
      assert.deepEqual(args, { p_before: before });
      return { data: [{ object_name: path }] };
    },
    storage: { from(bucket) {
      assert.equal(bucket, "call-recordings");
      return { async remove(names) { operations.push(names); return {}; } };
    } },
    from(table) {
      assert.equal(table, "call_recordings");
      return {
        delete() { return this; },
        in(column, names) {
          assert.equal(column, "storage_path");
          operations.push(names);
          return this;
        },
        async lt(column, cutoff) {
          assert.equal(column, "created_at");
          assert.equal(cutoff, before);
          return {};
        }
      };
    }
  };
  await purgeExpiredRecordings(admin, now);
  assert.deepEqual(operations, [[path], ["call-recordings/" + path]]);
});
