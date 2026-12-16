const assert = require("node:assert/strict");
const { test } = require("node:test");
const { LocalAudioTrack, RoomEvent, TrackKind, TrackSource } = require("@livekit/rtc-node");
const { RealtimeDirection, TranslatorBridge } = require("../src/server/translator/TranslatorBridge");
const { PlaybackHistory, validatedTranslation } = require("../src/server/translator/TranslationGuard");
const { CallRecording, purgeExpiredRecordings } = require("../src/server/translator/CallRecording");

const callId = "40000000-0000-4000-8000-000000000001";
const caller = "40000000-0000-4000-8000-000000000002";
const recipient = "40000000-0000-4000-8000-000000000003";

function startDirection(role, rows, playback) {
  const outgoing = [];
  const played = [];
  const responses = [];
  const direction = new RealtimeDirection({
    admin: { from(table) {
      assert.equal(table, "call_transcripts");
      return { upsert: async (row) => { rows.push(row); return {}; } };
    } },
    playback, callId, sourceDeviceId: role === "caller" ? caller : recipient,
    sourceLanguage: role === "caller" ? "en" : "es", sourceRole: role,
    targetLanguage: role === "caller" ? "es" : "en", voice: "female"
  });
  direction.socket = { readyState: 1, send() {}, close() {} };
  direction.playTranslation = async (text) => { played.push(text); };
  direction.requestTranslation = (original) => {
    outgoing.push(original);
    return new Promise((resolve) => responses.push((text) => resolve(
      validatedTranslation(JSON.stringify({ translation: text }), original, direction.sourceLanguage)
    )));
  };
  return { direction, outgoing, played, responses };
}

function startSpeech(direction, id) {
  direction.handleUtteranceEvent({ type: "input_audio_buffer.speech_started", item_id: id, audio_start_ms: 0 });
}

function stopSpeech(direction, id, speechMs = 800) {
  direction.handleUtteranceEvent({ type: "input_audio_buffer.speech_stopped", item_id: id, audio_end_ms: 800 + speechMs });
}

function begin(direction, id, duration) {
  startSpeech(direction, id);
  stopSpeech(direction, id, duration);
}

async function translate(side, translation) {
  side.responses.shift()(translation);
  await new Promise(setImmediate);
}

function transcribe(direction, id, transcript) {
  direction.handleUtteranceEvent({ type: "conversation.item.input_audio_transcription.completed", item_id: id, transcript });
}

test("preserves both directions and speaking order with early or out-of-order ASR", async () => {
  const rows = [];
  const a = startDirection("caller", rows);
  const b = startDirection("recipient", rows);
  startSpeech(a.direction, "item_a1");
  transcribe(a.direction, "item_a1", "It is four o'clock.");
  assert.deepEqual(a.outgoing, []);
  stopSpeech(a.direction, "item_a1");
  begin(a.direction, "item_a2");
  begin(b.direction, "item_b1");
  transcribe(a.direction, "item_a2", "Meet me at five.");
  assert.deepEqual(a.outgoing, ["It is four o'clock."]);
  await translate(a, "Son las cuatro.");
  assert.deepEqual(a.outgoing, ["It is four o'clock.", "Meet me at five."]);
  await translate(a, "Encuéntrame a las cinco.");
  transcribe(b.direction, "item_b1", "Hasta luego.");
  await translate(b, "See you later.");
  transcribe(b.direction, "item_b1", "Hasta luego.");
  await Promise.all([a.direction.close(), b.direction.close()]);
  assert.deepEqual(rows.map((row) => [
    row.call_id, row.speaker_device_id, row.speaker_role,
    row.spoken_language, row.original_text, row.translated_text, row.translated_language
  ]), [
    [callId, caller, "caller", "en", "It is four o'clock.", "Son las cuatro.", "es"],
    [callId, caller, "caller", "en", "Meet me at five.", "Encuéntrame a las cinco.", "es"],
    [callId, recipient, "recipient", "es", "Hasta luego.", "See you later.", "en"]
  ]);
});

test("drops short sounds, lone fillers, and recent playback before translation", async () => {
  const playback = new PlaybackHistory();
  const side = startDirection("recipient", [], playback);
  const recent = playback.start("recipient", "Voy a estar en Colombia en enero.", Date.now() - 100);
  recent.end = Date.now() + 500;
  for (const [id, text, duration] of [
    ["short", "Hello!", 460], ["oh", "Oh.", 900], ["very", "Very.", 900], ["bang", "Bang.", 900],
    ["loop", "Voy a estar en Colombia en enero", 1200]
  ]) {
    begin(side.direction, id, duration);
    transcribe(side.direction, id, text);
  }
  assert.equal(side.outgoing.length, 0);
  assert.equal(side.direction.utterances.size, 0);
  begin(side.direction, "genuine");
  transcribe(side.direction, "genuine", "Nos vemos mañana.");
  assert.equal(side.outgoing.length, 1);
  await translate(side, "See you tomorrow.");
  assert.equal(playback.matches("caller", "Voy a estar en Colombia en enero", Date.now()), false);
});

test("preserves a target-language greeting while rejecting unsolicited commentary", async () => {
  const side = startDirection("recipient", []);
  const text = "Hello, hello, hello, hello, hello.";
  for (const [id, output] of [
    ["chatter", "Sure, please go ahead and speak, and I'll translate for you."],
    ["wait", "One moment."], ["hello", "OK, hello."], ["ack", "Understood."]
  ]) {
    begin(side.direction, id);
    transcribe(side.direction, id, "Ten eso listo para mí.");
    await translate(side, output);
  }
  begin(side.direction, "greeting");
  transcribe(side.direction, "greeting", text);
  await translate(side, text);
  await side.direction.outputChain;
  assert.deepEqual(side.played, [text]);
});

test("requests structured translation and streams the resulting PCM to the other side", async (t) => {
  const playback = new PlaybackHistory();
  const pcmFrames = [];
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const body = JSON.parse(options.body);
    requests.push([url, body]);
    if (url.endsWith("/responses")) {
      return Response.json({ status: "completed", output: [{ content: [{ type: "output_text",
        text: JSON.stringify({ translation: "Por favor, nos vemos mañana." }) }] }] });
    }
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
  delete direction.requestTranslation;
  delete direction.playTranslation;
  direction.output = { queuedDuration: 0, async captureFrame(frame) { pcmFrames.push(frame); } };
  begin(direction, "valid");
  transcribe(direction, "valid", "Please meet me tomorrow.");
  await new Promise(setImmediate);
  await direction.outputChain;
  assert.equal(requests[0][0], "https://api.openai.com/v1/responses");
  assert.equal(requests[0][1].text.format.strict, true);
  assert.deepEqual(JSON.parse(requests[0][1].input), { transcript: "Please meet me tomorrow." });
  assert.deepEqual(requests[1], ["https://api.openai.com/v1/audio/speech", {
    model: "gpt-4o-mini-tts", voice: "marin", input: "Por favor, nos vemos mañana.", response_format: "pcm"
  }]);
  assert.deepEqual(pcmFrames.map((frame) => frame.samplesPerChannel), [480, 240]);
  assert.equal(pcmFrames[0].data[0], 500);
  assert.equal(playback.matches("recipient", "Por favor, nos vemos mañana.", Date.now()), true);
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
