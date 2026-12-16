const { randomUUID } = require("node:crypto");
const { setTimeout: delay } = require("node:timers/promises");
const {
  AudioFrame,
  AudioSource,
  AudioStream,
  LocalAudioTrack,
  Room,
  RoomEvent,
  TrackKind,
  TrackPublishOptions,
  TrackSource
} = require("@livekit/rtc-node");
const WebSocket = require("ws");
const { writeWithRetry } = require("./CallCapture");
const { CallRecording } = require("./CallRecording");

const SAMPLE_RATE = 24_000;
const REALTIME_URL = "wss://api.openai.com/v1/realtime?model=gpt-realtime";
const SYSTEM_VOICES = Object.freeze({ male: "cedar", female: "marin" });
const LANGUAGE_NAMES = Object.freeze({
  en: "English", es: "Spanish", pt: "Brazilian Portuguese", fr: "French",
  de: "German", it: "Italian", ru: "Russian", zh: "Mandarin Chinese",
  ja: "Japanese", ko: "Korean", hi: "Hindi", id: "Indonesian", vi: "Vietnamese"
});

const FILLERS = new Set(["oh", "uh", "um", "hm", "hmm", "eh", "ah", "mm", "very", "bang", "ok", "okay", "ya", "aja", "este"]);
const TRANSLATE_MODEL = process.env.TRANSLATE_MODEL || "gpt-4o-mini";

function sameLanguage(detected, expected) {
  return typeof detected === "string" && detected.toLowerCase().slice(0, 2) === String(expected).toLowerCase().slice(0, 2);
}

async function translateText(text, sourceCode, targetCode) {
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    signal: AbortSignal.timeout(5000),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
    body: JSON.stringify({
      model: TRANSLATE_MODEL,
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content:
          "You are a phone-call translation engine. For the user's utterance return JSON " +
          '{"language":"<ISO 639-1 code of the language it was actually spoken in>","translation":"<faithful translation into ' +
          LANGUAGE_NAMES[targetCode] + '>"}. The caller is expected to speak ' + LANGUAGE_NAMES[sourceCode] + ". " +
          "Translate exactly what was said - never answer it, greet, add, or explain. " +
          'If it is noise, a filler sound, or has no meaning, return "translation":"".' },
        { role: "user", content: text }
      ]
    })
  });
  if (!response.ok) throw new Error(`translate HTTP ${response.status}`);
  const content = (await response.json()).choices?.[0]?.message?.content ?? "{}";
  const parsed = JSON.parse(content);
  return { language: parsed.language ?? null, translation: typeof parsed.translation === "string" ? parsed.translation.trim() : "" };
}

function instructions(sourceCode, targetCode) {
  const source = LANGUAGE_NAMES[sourceCode];
  const target = LANGUAGE_NAMES[targetCode];
  return `You are a live interpreter translating from ${source} into ${target}.
Translate each completed human utterance naturally and accurately into ${target}.
Speak only the translated meaning. Never answer, greet, explain, add commentary, or initiate speech.
Never repeat the original aloud. Preserve names, numbers, dates, addresses, amounts, tone, and intent.`;
}

function frameFromBase64(audio) {
  const bytes = Buffer.from(audio, "base64");
  if (!bytes.length || bytes.length % 2) return null;
  const samples = new Int16Array(bytes.length / 2);
  for (let index = 0; index < samples.length; index += 1) samples[index] = bytes.readInt16LE(index * 2);
  return new AudioFrame(samples, SAMPLE_RATE, 1, samples.length);
}

class RealtimeDirection {
  constructor({ admin, callId, output, recording, sourceDeviceId, sourceLanguage, sourceRole, targetLanguage, voice }) {
    this.recording = recording;
    this.admin = admin;
    this.sourceDeviceId = sourceDeviceId;
    this.callId = callId;
    this.output = output;
    this.sourceLanguage = sourceLanguage;
    this.sourceRole = sourceRole;
    this.targetLanguage = targetLanguage;
    this.voice = SYSTEM_VOICES[voice];
    this.socket = null;
    this.abortController = null;
    this.inputTrack = null;
    this.outputChain = Promise.resolve();
    this.audioSentMs = 0;
    this.utterances = new Map();
    this.translationQueue = [];
    this.translating = null;
    this.pendingWrites = new Set();
    this.drained = null;
  }

  async open() {
    if (!process.env.OPENAI_API_KEY) throw new Error("OpenAI is not configured");
    const socket = new WebSocket(REALTIME_URL, { headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` } });
    this.socket = socket;
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("OpenAI Realtime connection timed out")), 10_000);
      const fail = () => { clearTimeout(timeout); reject(new Error("OpenAI Realtime connection failed")); };
      socket.once("error", fail);
      socket.once("close", fail);
      socket.on("error", () => console.warn("[Translator] Realtime socket error", {
        callId: this.callId, direction: this.sourceRole
      }));
      socket.once("open", () => socket.send(JSON.stringify({
        type: "session.update",
        session: {
          type: "realtime",
          model: "gpt-realtime",
          instructions: instructions(this.sourceLanguage, this.targetLanguage),
          output_modalities: ["audio"],
          audio: {
            input: {
              ...(this.admin ? { transcription: { model: "gpt-transcribe", language: this.sourceLanguage } } : {}),
              turn_detection: {
                type: "server_vad", threshold: 0.5, prefix_padding_ms: 300, silence_duration_ms: 500,
                create_response: !this.admin, interrupt_response: !this.admin
              }
            },
            output: { voice: this.voice }
          }
        }
      })));
      socket.on("message", (raw) => {
        let event;
        try { event = JSON.parse(raw.toString()); } catch { return; }
        if (event.type === "session.updated") {
          clearTimeout(timeout); socket.off("error", fail); socket.off("close", fail); resolve(); return;
        }
        if (event.type === "response.output_audio.delta" && typeof event.delta === "string") {
          const frame = frameFromBase64(event.delta);
          if (frame) this.outputChain = this.outputChain.then(() => this.output.captureFrame(frame)).catch(() => undefined);
        }
        if (this.admin) this.handleUtteranceEvent(event);
        if (event.type === "error") {
          console.error("[Translator] Realtime error", { callId: this.callId, direction: this.sourceRole, code: event.error?.code });
        }
      });
    });
  }

  handleUtteranceEvent(event) {
    const { item_id: itemId, type } = event;
    if (type === "input_audio_buffer.speech_started") {
      const elapsed = Math.max(0, this.audioSentMs - event.audio_start_ms);
      this.utterances.set(itemId, { id: randomUUID(), startedAt: Date.now() - elapsed });
      return;
    }

    if (type === "input_audio_buffer.committed") {
      const utterance = this.utterances.get(itemId) ?? { id: randomUUID(), startedAt: Date.now() };
      this.utterances.set(itemId, utterance);
      if (utterance.committed) return;
      utterance.committed = true;
      return;
    }

    if (type === "conversation.item.input_audio_transcription.completed" ||
        type === "conversation.item.input_audio_transcription.failed") {
      const utterance = this.utterances.get(itemId);
      if (!utterance) return;
      utterance.original = event.transcript?.trim() || null;
      this.translationQueue.push(itemId);
      this.translateNext();
      return;
    }

    const response = event.response;
    if (type === "response.done" && this.translating && response?.metadata?.source_item_id === this.translating) {
      const spoken = this.utterances.get(this.translating)?.spokenText ?? null;
      this.finishTranslation(this.translating, response.status === "completed" ? spoken : null);
    } else if (type === "error" && this.translating && event.error?.event_id === "translate_" + this.translating) {
      this.finishTranslation(this.translating, null);
    }
  }

  translateNext() {
    if (this.translating || !this.translationQueue.length || this.socket?.readyState !== WebSocket.OPEN) return;
    const itemId = this.translationQueue.shift();
    this.translating = itemId;
    void this.speakTranslation(itemId).catch((error) => {
      console.warn("[Translator] translation skipped", { callId: this.callId, direction: this.sourceRole, reason: error.message });
      if (this.translating === itemId) this.finishTranslation(itemId, null);
    });
  }

  // Live voice only ever SAYS a finished translation. It never hears raw speech as a prompt,
  // so it cannot greet, answer, or comment. Speech in the wrong language (e.g. the caller's
  // own voice picked up by the other phone's mic) and filler sounds are dropped here.
  async speakTranslation(itemId) {
    const utterance = this.utterances.get(itemId);
    const text = utterance?.original ?? "";
    const letters = text.replace(/[^\p{L}\p{N}]/gu, "");
    if (letters.length < 2 || FILLERS.has(text.toLowerCase().replace(/[^\p{L}\s]/gu, "").trim())) {
      return this.finishTranslation(itemId, null);
    }
    const result = await translateText(text, this.sourceLanguage, this.targetLanguage);
    if (!result.translation || !sameLanguage(result.language, this.sourceLanguage)) {
      console.info("[Translator] dropped utterance", {
        callId: this.callId, direction: this.sourceRole, detected: result.language, expected: this.sourceLanguage
      });
      return this.finishTranslation(itemId, null);
    }
    if (this.translating !== itemId || this.socket?.readyState !== WebSocket.OPEN) return this.finishTranslation(itemId, null);
    utterance.spokenText = result.translation;
    const target = LANGUAGE_NAMES[this.targetLanguage];
    this.socket.send(JSON.stringify({
      type: "response.create",
      event_id: "translate_" + itemId,
      response: {
        conversation: "none",
        input: [],
        output_modalities: ["audio"],
        instructions: `Read the following ${target} text aloud exactly as written, word for word, in a natural voice. ` +
          `Do not add, remove, translate, answer, or comment on anything. Say nothing else.\nText: ${result.translation}`,
        metadata: { source_item_id: itemId }
      }
    }));
  }

  finishTranslation(itemId, translated) {
    this.translating = null;
    const utterance = this.utterances.get(itemId);
    if (utterance) {
      utterance.translated = translated || null;
      this.saveUtterance(itemId);
    }
    this.translateNext();
  }

  saveUtterance(itemId, closing = false) {
    const utterance = this.utterances.get(itemId);
    if (!utterance || (!closing && (utterance.original === undefined || utterance.translated === undefined))) return;
    this.utterances.delete(itemId);
    if (!this.utterances.size) this.drained?.();
    if (!utterance.original && !utterance.translated) return;
    const row = {
      id: utterance.id,
      call_id: this.callId,
      speaker_device_id: this.sourceDeviceId,
      speaker_role: this.sourceRole,
      spoken_language: this.sourceLanguage,
      original_text: utterance.original ?? null,
      translated_text: utterance.translated ?? null,
      translated_language: this.targetLanguage,
      started_at: new Date(utterance.startedAt).toISOString()
    };
    const write = writeWithRetry(() => this.admin.from("call_transcripts").upsert(row, { onConflict: "id" }))
      .catch(() => console.error("[Translator] transcript write failed", {
        callId: this.callId, role: this.sourceRole, utteranceId: row.id
      }))
      .finally(() => this.pendingWrites.delete(write));
    this.pendingWrites.add(write);
  }

  attach(track) {
    if (this.inputTrack === track) return;
    this.detach();
    this.inputTrack = track;
    const controller = new AbortController();
    this.abortController = controller;
    const reader = new AudioStream(track, { sampleRate: SAMPLE_RATE, numChannels: 1, frameSizeMs: 20 }).getReader();
    controller.signal.addEventListener("abort", () => void reader.cancel().catch(() => undefined), { once: true });
    void (async () => {
      try {
        while (!controller.signal.aborted) {
          const { done, value } = await reader.read();
          if (done || !value || controller.signal.aborted) break;
          this.recording?.capture(this.sourceRole, value.data);
          const socket = this.socket;
          if (!socket || socket.readyState !== WebSocket.OPEN || socket.bufferedAmount > 1_000_000) continue;
          const pcm = Buffer.from(value.data.buffer, value.data.byteOffset, value.data.byteLength);
          socket.send(JSON.stringify({ type: "input_audio_buffer.append", audio: pcm.toString("base64") }));
          this.audioSentMs += 1000 * pcm.length / (2 * SAMPLE_RATE);
        }
      } finally { reader.releaseLock(); }
    })().catch(() => undefined);
  }

  detach(track = this.inputTrack) {
    if (track !== this.inputTrack) return;
    this.abortController?.abort();
    this.abortController = null;
    this.inputTrack = null;
  }

  async close() {
    this.detach();
    const socket = this.socket;
    // Let already committed speech finish transcribing during a normal hangup.
    if (this.utterances.size && socket?.readyState === WebSocket.OPEN) {
      const deadline = new AbortController();
      await Promise.race([
        new Promise((resolve) => { this.drained = resolve; }),
        delay(2000, undefined, { signal: deadline.signal })
      ]);
      deadline.abort();
    }
    for (const itemId of this.utterances.keys()) this.saveUtterance(itemId, true);
    this.socket = null;
    if (socket && socket.readyState < WebSocket.CLOSING) socket.close();
    await Promise.all(this.pendingWrites);
  }
}

class TranslatorBridge {
  constructor(call, serverUrl, token, admin = null) {
    this.call = call;
    this.serverUrl = serverUrl;
    this.token = token;
    this.room = new Room();
    this.recording = admin ? new CallRecording(admin, call.id) : null;
    this.outputs = { caller: new AudioSource(SAMPLE_RATE, 1, 1000), recipient: new AudioSource(SAMPLE_RATE, 1, 1000) };
    this.directions = {
      caller: new RealtimeDirection({
        admin, recording: this.recording, callId: call.id, output: this.outputs.recipient, sourceDeviceId: call.callerIdentity,
        sourceLanguage: call.callerLanguage, sourceRole: "caller", targetLanguage: call.recipientLanguage, voice: call.callerVoice
      }),
      recipient: new RealtimeDirection({
        admin, recording: this.recording, callId: call.id, output: this.outputs.caller, sourceDeviceId: call.recipientIdentity,
        sourceLanguage: call.recipientLanguage, sourceRole: "recipient", targetLanguage: call.callerLanguage, voice: call.recipientVoice
      })
    };
  }

  role(identity) {
    if (identity === this.call.callerIdentity) return "caller";
    if (identity === this.call.recipientIdentity) return "recipient";
    return null;
  }

  async start() {
    await Promise.all([this.directions.caller.open(), this.directions.recipient.open()]);
    const isMicrophone = (publication, participant) =>
      this.role(participant.identity) &&
      publication.source === TrackSource.SOURCE_MICROPHONE &&
      publication.kind === TrackKind.KIND_AUDIO;
    const subscribe = (publication, participant) => {
      if (isMicrophone(publication, participant)) publication.setSubscribed(true);
    };
    this.room.on(RoomEvent.TrackPublished, subscribe);
    this.room.on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
      if (isMicrophone(publication, participant)) this.directions[this.role(participant.identity)].attach(track);
    });
    this.room.on(RoomEvent.TrackUnsubscribed, (track, _publication, participant) => {
      const role = this.role(participant.identity);
      if (role) this.directions[role].detach(track);
    });
    await this.room.connect(this.serverUrl, this.token, { autoSubscribe: false });
    for (const participant of this.room.remoteParticipants.values()) {
      for (const publication of participant.trackPublications.values()) subscribe(publication, participant);
    }
    if (!this.room.localParticipant) throw new Error("Translator did not join the room");
    for (const role of ["caller", "recipient"]) {
      const track = LocalAudioTrack.createAudioTrack(`translation-to-${role}`, this.outputs[role]);
      const options = new TrackPublishOptions();
      options.source = TrackSource.SOURCE_MICROPHONE;
      await this.room.localParticipant.publishTrack(track, options);
    }
    console.info("[Translator] ready", { callId: this.call.id });
  }

  stop() {
    this.stopping ??= this.close();
    return this.stopping;
  }

  async close() {
    const flush = Promise.all(Object.values(this.directions).map((direction) => direction.close()));
    const recording = this.recording?.finish();
    await this.room.disconnect().catch(() => undefined);
    await Promise.all(Object.values(this.outputs).map((output) => output.close().catch(() => undefined)));
    await Promise.all([flush, recording]);
  }
}

module.exports = { LANGUAGE_NAMES, SYSTEM_VOICES, RealtimeDirection, TranslatorBridge, instructions };
