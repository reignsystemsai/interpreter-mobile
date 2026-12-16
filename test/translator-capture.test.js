const assert = require("node:assert/strict");
const { test } = require("node:test");
const { LocalAudioTrack, RoomEvent, TrackKind, TrackSource } = require("@livekit/rtc-node");
const { RealtimeDirection, TranslatorBridge } = require("../src/server/translator/TranslatorBridge");
const { PlaybackHistory } = require("../src/server/translator/TranslationGuard");
const { CallRecording, purgeExpiredRecordings } = require("../src/server/translator/CallRecording");

const callId = "40000000-0000-4000-8000-000000000001";
const caller = "40000000-0000-4000-8000-000000000002";
const recipient = "40000000-0000-4000-8000-000000000003";

function startDirection(role, rows, playback) {
  const played = [];
  const outgoing = [];
  const direction = new RealtimeDirection({
    admin: { from(table) {
      assert.equal(table, "call_transcripts");
      return { upsert: async (row) => { rows.push(row); return {}; } };
    } },
    playback, callId, sourceDeviceId: role === "caller" ? caller : recipient,
    sourceLanguage: role === "caller" ? "en" : "es", sourceRole: role,
    targetLanguage: role === "caller" ? "es" : "en", voice: "female"
  });
  direction.socket = { readyState: 1, send: (json) => outgoing.push(JSON.parse(json)), close() {} };
  direction.playTranslation = async (text) => { played.push(text); };
  return { direction, outgoing, played };
}

function begin(direction, id, speechMs = 800) {
  direction.handleUtteranceEvent({ type: "input_audio_buffer.speech_started", item_id: id, audio_start_ms: 0 });
  direction.handleUtteranceEvent({ type: "input_audio_buffer.speech_stopped", item_id: id, audio_end_ms: 800 + speechMs });
}

function translate(direction, id, transcript) {
  direction.handleUtteranceEvent({
    type: "response.done",
    response: {
      status: "completed", metadata: { source_item_id: id },
      output: [{ content: [{ type: "output_text", text: JSON.stringify({ translation: transcript }) }] }]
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
  transcribe(a, "item_a2", "Meet me at five.");
  assert.equal(aRequests.length, 0);
  transcribe(a, "item_a1", "It is four o'clock.");
  assert.deepEqual(aRequests.map((event) => JSON.parse(event.response.input[0].content[0].text).transcript),
    ["It is four o'clock."]);
  assert.deepEqual(aRequests[0].response.output_modalities, ["text"]);
  translate(a, "item_a1", "Son las cuatro.");
  assert.deepEqual(aRequests.map((event) => event.response.metadata.source_item_id), ["item_a1", "item_a2"]);
  translate(a, "item_a2", "Encuéntrame a las cinco.");
  transcribe(b, "item_b1", "Hasta luego.");
  translate(b, "item_b1", "See you later.");
  transcribe(b, "item_b1", "Hasta luego.");
  await Promise.all([a.close(), b.close()]);
  assert.deepEqual(rows.map((row) => [
    row.call_id, row.speaker_device_id, row.speaker_role,
    row.spoken_language, row.original_text, row.translated_text, row.translated_language
  ]), [
    [callId, caller, "caller", "en", "It is four o'clock.", "Son las cuatro.", "es"],
    [callId, caller, "caller", "en", "Meet me at five.", "Encuéntrame a las cinco.", "es"],
    [callId, recipient, "recipient", "es", "Hasta luego.", "See you later.", "en"]
  ]);
  assert.ok(rows.every((row) => Number.isFinite(Date.parse(row.started_at))));
});

test("drops short sounds, lone fillers, and recent playback before asking for translation", () => {
  const playback = new PlaybackHistory();
  const { direction, outgoing } = startDirection("recipient", [], playback);
  const recent = playback.start("recipient", "Voy a estar en Colombia en enero.", Date.now() - 100);
  recent.end = Date.now() + 500;
  for (const [id, text, duration] of [
    ["short", "Hello!", 460],
    ["oh", "Oh.", 900],
    ["very", "Very.", 900],
    ["bang", "Bang.", 900],
    ["loop", "Voy a estar en Colombia en enero", 1200]
  ]) {
    begin(direction, id, duration);
    transcribe(direction, id, text);
  }
  assert.equal(outgoing.length, 0);
  assert.equal(direction.utterances.size, 0);
  begin(direction, "genuine");
  transcribe(direction, "genuine", "Nos vemos mañana.");
  assert.equal(outgoing.length, 1);
  translate(direction, "genuine", "See you tomorrow.");
  assert.equal(playback.matches("caller", "Voy a estar en Colombia en enero", Date.now()), false);
  assert.equal(playback.matches("recipient", "Voy a estar en Colombia en enero", Date.now() + 2000), false);
});

test("does not synthesize interpreter chatter, and preserves a greeting the speaker actually said", async () => {
  const { direction, played } = startDirection("caller", []);
  for (const [id, text] of [
    ["chatter", "Entendido. Voy a traducir todo al español."],
    ["wait", "One moment."], ["hello", "OK, hello."], ["ack", "Entendido."]
  ]) {
    begin(direction, id);
    transcribe(direction, id, "Have that thing ready for me.");
    translate(direction, id, text);
  }
  begin(direction, "greeting");
  transcribe(direction, "greeting", "Hello.");
  translate(direction, "greeting", "Hola.");
  await direction.outputChain;
  assert.deepEqual(played, ["Hola."]);
});

test("streams only the accepted translation as PCM to the other side", async (t) => {
  const playback = new PlaybackHistory();
  const pcmFrames = [];
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push([url, JSON.parse(options.body)]);
    return new Response(new ReadableStream({
      start(controller) {
        const pcm = Buffer.alloc(1440);
        pcm.writeInt16LE(500, 0);
        controller.enqueue(pcm.subarray(0, 511));
        controller.enqueue(pcm.subarray(511));
        controller.close();
      }
    }));
  });
  const { direction } = startDirection("caller", [], playback);
  delete direction.playTranslation;
  direction.output = { queuedDuration: 0, async captureFrame(frame) { pcmFrames.push(frame); } };
  begin(direction, "valid");
  transcribe(direction, "valid", "Please meet me tomorrow.");
  translate(direction, "valid", "Por favor, nos vemos mañana.");
  await direction.outputChain;
  assert.deepEqual(requests, [["https://api.openai.com/v1/audio/speech", {
    model: "gpt-4o-mini-tts", voice: "marin", input: "Por favor, nos vemos mañana.", response_format: "pcm"
  }]]);
  assert.deepEqual(pcmFrames.map((frame) => frame.samplesPerChannel), [480, 240]);
  assert.equal(pcmFrames[0].data[0], 500);
  assert.equal(playback.matches("recipient", "Por favor, nos vemos mañana.", Date.now()), true);
  assert.equal(playback.matches("caller", "Por favor, nos vemos mañana.", Date.now()), false);
});

test("each isolated room subscribes only to its own human mic and publishes only its intended translation", async (t) => {
  const outputs = { caller: { role: "caller" }, recipient: { role: "recipient" } };
  const attached = { caller: [], recipient: [] };
  const connections = [];
  const tracks = [];
  function room(role) {
    const handlers = new Map();
    const publication = { sid: "mic-" + role, kind: TrackKind.KIND_AUDIO, source: TrackSource.SOURCE_MICROPHONE };
    const participants = { caller: { identity: caller }, recipient: { identity: recipient }, bridge: { identity: "translator:" + callId } };
    const remote = { on: (event, callback) => handlers.set(event, callback), remoteParticipants: new Map() };
    remote.localParticipant = {
      async publishTrack(track) { tracks.push([role, track]); return { sid: "out-" + role }; }
    };
    remote.connect = async (_url, token, options) => {
      connections.push([role, token, options]);
      const mic = { ...publication, setSubscribed(value) { assert.equal(value, true); } };
      const unexpected = { ...publication, setSubscribed() { assert.fail("foreign publication subscribed"); } };
      for (const name of [role === "caller" ? "recipient" : "caller", "bridge", role]) {
        const candidate = name === role ? mic : unexpected;
        handlers.get(RoomEvent.TrackPublished)(candidate, participants[name]);
        handlers.get(RoomEvent.TrackSubscribed)({ sid: candidate.sid }, candidate, participants[name]);
      }
    };
    return remote;
  }
  t.mock.method(LocalAudioTrack, "createAudioTrack", (name, source) => ({ name, source }));
  const bridge = {
    call: { id: callId, callerIdentity: caller, recipientIdentity: recipient },
    bridgeAccess: {
      caller: { roomName: "caller-room", participantToken: "caller-leg" },
      recipient: { roomName: "recipient-room", participantToken: "recipient-leg" }
    },
    rooms: { caller: room("caller"), recipient: room("recipient") }, outputs,
    directions: {
      caller: { attach: (track) => attached.caller.push(track.sid) },
      recipient: { attach: (track) => attached.recipient.push(track.sid) }
    }
  };
  await Promise.all(["caller", "recipient"].map((role) => TranslatorBridge.prototype.connectRoom.call(bridge, role)));
  assert.deepEqual(connections, [
    ["caller", "caller-leg", { autoSubscribe: false }],
    ["recipient", "recipient-leg", { autoSubscribe: false }]
  ]);
  assert.deepEqual(attached, { caller: ["mic-caller"], recipient: ["mic-recipient"] });
  assert.deepEqual(tracks, [
    ["caller", { name: "translation-to-caller", source: outputs.caller }],
    ["recipient", { name: "translation-to-recipient", source: outputs.recipient }]
  ]);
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
