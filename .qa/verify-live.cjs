const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { readFile } = require("node:fs/promises");
const { setTimeout: delay } = require("node:timers/promises");
const { AudioFrame, AudioSource, AudioStream, LocalAudioTrack, Room, RoomEvent,
  TrackPublishOptions, TrackSource, dispose } = require("@livekit/rtc-node");

const api = "https://interpreter-api-fycw.onrender.com/api/translator-calls";
const callerId = randomUUID(), recipientId = randomUUID();
const reversed = process.env.REVERSE_ROLES === "true";
const sides = {
  caller: { room: new Room(), audibleSamples: 0, subscribed: 0 },
  recipient: { room: new Room(), audibleSamples: 0, subscribed: 0 }
};
let callId;

async function post(path, body) {
  const response = await fetch(api + path, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body), signal: AbortSignal.timeout(35_000)
  });
  if (!response.ok) throw new Error("Call API HTTP " + response.status + " (" + (path.split("/").at(-1) || "create") + ")");
  return response.status === 204 ? undefined : response.json();
}

async function connect(role, access) {
  const side = sides[role], room = side.room;
  const isTranslation = (publication, participant) =>
    participant.identity === "translator:" + callId && publication.name === "translation-to-" + role;
  const subscribe = (publication, participant) => {
    if (isTranslation(publication, participant)) publication.setSubscribed(true);
  };
  room.on(RoomEvent.TrackPublished, subscribe);
  room.on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
    if (!isTranslation(publication, participant)) return;
    side.subscribed += 1;
    const stream = new AudioStream(track, { sampleRate: 24000, numChannels: 1, frameSizeMs: 20 });
    void (async () => {
      for await (const frame of stream) {
        for (const sample of frame.data) if (Math.abs(sample) >= 100) side.audibleSamples += 1;
      }
    })().catch(() => undefined);
  });
  await room.connect(access.serverUrl, access.participantToken, { autoSubscribe: false });
  for (const participant of room.remoteParticipants.values()) {
    for (const publication of participant.trackPublications.values()) subscribe(publication, participant);
  }
  side.source = new AudioSource(48000, 1, 100);
  const track = LocalAudioTrack.createAudioTrack("synthetic-" + role + "-microphone", side.source);
  const options = new TrackPublishOptions();
  options.source = TrackSource.SOURCE_MICROPHONE;
  options.dtx = false;
  await room.localParticipant.publishTrack(track, options);
}

async function play(role, path) {
  const audio = await readFile(path);
  const frames = Math.ceil(audio.length / 1920);
  for (let frame = -15; frame < frames + 45; frame += 1) {
    const samples = new Int16Array(960);
    if (frame >= 0 && frame < frames) {
      for (let i = 0; i < samples.length && frame * 1920 + i * 2 + 1 < audio.length; i += 1) {
        samples[i] = audio.readInt16LE(frame * 1920 + i * 2);
      }
    }
    await sides[role].source.captureFrame(new AudioFrame(samples, 48000, 1, samples.length));
  }
}

async function expectAudio(role) {
  for (let i = 0; i < 16 && sides[role].audibleSamples < 1000; i += 1) await delay(1000);
  const { subscribed, audibleSamples } = sides[role];
  console.log(JSON.stringify({ role, subscribed, audibleSamples }));
  assert.equal(subscribed, 1);
  assert.ok(audibleSamples >= 1000, "No audible translated PCM reached " + role);
}

async function main() {
  try {
    const { call } = await post("", {
      callerIdentity: callerId, recipientIdentity: recipientId, callerLabel: "Media QA caller",
      recipientLabel: "Media QA recipient", callerLanguage: reversed ? "es" : "en", recipientLanguage: reversed ? "en" : "es",
      callerVoice: "male", recipientVoice: "female", handoff: true
    });
    callId = call.id;
    console.log("CALL " + JSON.stringify({ callId, callerId, recipientId, callerLanguage: reversed ? "es" : "en" }));
    const recipient = await post("/" + callId + "/answer", { deviceId: recipientId });
    const caller = await post("/" + callId + "/token", { deviceId: callerId });
    await Promise.all([connect("caller", caller), connect("recipient", recipient)]);
    console.log("Both participants published microphones");
    await delay(1200);
    await play("caller", process.argv[reversed ? 3 : 2]);
    await expectAudio("recipient");
    assert.equal(sides.caller.audibleSamples, 0, "Caller received audio before recipient spoke");
    await play("recipient", process.argv[reversed ? 2 : 3]);
    await expectAudio("caller");
    console.log("PASS: translated PCM received in both directions");
    await delay(1000);
  } finally {
    if (callId) await post("/" + callId + "/end", { deviceId: callerId }).catch(() => undefined);
    await Promise.allSettled(Object.values(sides).flatMap(({ room, source }) => [room.disconnect(), source?.close()]));
    await dispose();
  }
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
