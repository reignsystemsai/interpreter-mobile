const { createWriteStream, openAsBlob } = require("node:fs");
const { open, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { randomUUID } = require("node:crypto");
const { finished } = require("node:stream/promises");
const { writeWithRetry } = require("./CallCapture");

const BUCKET = "call-recordings";
const RATE = 12_000;
const FRAME_MS = 20;
const SAMPLES = RATE * FRAME_MS / 1000;
const MAX_FRAMES = 30 * 60_000 / FRAME_MS;
const MIX_BUFFER_FRAMES = 6;
const MAX_DISK_QUEUE = 1024 * 1024;
const RETENTION_MS = 7 * 24 * 60 * 60_000;
const CHUNK_SIZE = RATE * 2;

function wavHeader(bytes) {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(bytes + 36, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(bytes, 40);
  return header;
}

class CallRecording {
  constructor(admin, callId) {
    this.admin = admin;
    this.callId = callId;
    this.stream = null;
    this.frames = new Map();
    this.nextByRole = {};
    this.nextFrame = 0;
    this.lastFrame = -1;
    this.startedAt = null;
    this.chunk = Buffer.allocUnsafe(CHUNK_SIZE);
    this.chunkBytes = 0;
    this.failed = false;
  }

  capture(role, samples, now = performance.now()) {
    if (this.complete || this.failed || samples.length !== SAMPLES * 2) return;
    try {
      this.startedAt ??= now;
      const frame = Math.max(this.nextFrame, this.nextByRole[role] ?? 0,
        Math.round((now - this.startedAt) / FRAME_MS));
      if (frame >= MAX_FRAMES) return;
      this.nextByRole[role] = frame + 1;
      this.lastFrame = Math.max(frame, this.lastFrame);
      let mix = this.frames.get(frame);
      if (!mix) {
        mix = new Int32Array(SAMPLES);
        this.frames.set(frame, mix);
      }
      // Convert 24 kHz microphone frames to 12 kHz PCM using a two-sample average.
      for (let i = 0; i < SAMPLES; i += 1) mix[i] += (samples[i * 2] + samples[i * 2 + 1]) >> 1;
      this.flush(frame - MIX_BUFFER_FRAMES);
    } catch {
      this.fail();
    }
  }

  fail() {
    if (!this.failed) console.error("[Translator] local recording failed", { callId: this.callId });
    this.failed = true;
    this.stream?.destroy();
  }

  flush(throughFrame) {
    if (this.failed || throughFrame < this.nextFrame) return;
    if (!this.stream) {
      this.path = join(tmpdir(), "interpreter-" + randomUUID() + ".wav");
      this.stream = createWriteStream(this.path, { flags: "wx", mode: 0o600 });
      this.stream.on("error", () => this.fail());
      this.stream.write(wavHeader(0));
    }
    while (!this.failed && this.nextFrame <= throughFrame) {
      const mix = this.frames.get(this.nextFrame);
      this.frames.delete(this.nextFrame);
      this.nextFrame += 1;
      for (let i = 0; i < SAMPLES; i += 1) {
        const sample = mix?.[i] ?? 0;
        this.chunk.writeInt16LE(Math.max(-32768, Math.min(32767, sample)), this.chunkBytes);
        this.chunkBytes += 2;
      }
      if (this.chunkBytes === CHUNK_SIZE) {
        if (this.stream.writableLength >= MAX_DISK_QUEUE) {
          this.fail();
          return;
        }
        this.stream.write(this.chunk);
        this.chunk = Buffer.allocUnsafe(CHUNK_SIZE);
        this.chunkBytes = 0;
      }
    }
  }

  finish() {
    this.complete ??= this.upload().catch(() => {
      console.error("[Translator] recording upload failed", { callId: this.callId });
    });
    return this.complete;
  }

  async upload() {
    const filename = this.callId + ".wav";
    try {
      if (this.lastFrame < 0 || this.failed) return;
      this.flush(this.lastFrame);
      if (this.failed) return;
      this.stream.end(this.chunk.subarray(0, this.chunkBytes));
      await finished(this.stream);
      const file = await open(this.path, "r+");
      try {
        await file.write(wavHeader(this.nextFrame * SAMPLES * 2), 0, 44, 0);
      } finally {
        await file.close();
      }
      const audio = await openAsBlob(this.path, { type: "audio/wav" });
      await writeWithRetry(() => this.admin.storage.from(BUCKET).upload(filename, audio, {
        contentType: "audio/wav",
        cacheControl: "0",
        upsert: true
      }));
      await writeWithRetry(() => this.admin.from("call_recordings").upsert({
        call_id: this.callId,
        storage_path: BUCKET + "/" + filename,
        duration_s: this.nextFrame * FRAME_MS / 1000
      }, { onConflict: "call_id", ignoreDuplicates: true }));
      console.info("[Translator] recording stored", { callId: this.callId });
    } finally {
      if (this.path) {
        this.stream.destroy();
        await finished(this.stream).catch(() => undefined);
        await rm(this.path, { force: true });
      }
    }
  }
}

async function purgeExpiredRecordings(admin, now = Date.now()) {
  const cutoff = new Date(now - RETENTION_MS).toISOString();
  const { data: records, error } = await admin.rpc("expired_translator_recordings", { p_before: cutoff });
  if (error) throw error;
  for (let offset = 0; offset < records.length; offset += 100) {
    const names = records.slice(offset, offset + 100).map(({ object_name }) => object_name);
    await writeWithRetry(() => admin.storage.from(BUCKET).remove(names));
    await writeWithRetry(() => admin.from("call_recordings").delete()
      .in("storage_path", names.map((name) => BUCKET + "/" + name)).lt("created_at", cutoff));
  }
}

function startRecordingRetention(admin) {
  if (!admin) return;
  let running = false;
  const sweep = async () => {
    if (running) return;
    running = true;
    try {
      await purgeExpiredRecordings(admin);
    } catch {
      console.error("[Translator] expired recording cleanup failed");
    } finally {
      running = false;
    }
  };
  void sweep();
  setInterval(sweep, 10 * 60_000).unref();
}

module.exports = { CallRecording, purgeExpiredRecordings, startRecordingRetention };
