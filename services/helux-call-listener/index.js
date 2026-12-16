// Helux call listener — AI-assisted business calls (skeleton).
// The Helux app gives it a LISTEN-ONLY pass for one call (it can't speak or publish) plus the owner's Helux
// sign-in. It hears both sides, transcribes short pieces, asks Helux's brain (helux-crm) for one coaching tip,
// calendar dates and key points every so often, and writes the call notes when the call ends.
// Nothing is stored here beyond memory; notes go back to the phone. Separate from the Interpreter translator.
import http from 'node:http';
import crypto from 'node:crypto';
import { AudioStream, Room, RoomEvent, TrackKind } from '@livekit/rtc-node';

const PORT = process.env.PORT || 10000;
const RATE = 16000;
const PIECE_SECONDS = 12;
const COACH_EVERY_MS = 40000;
const sessions = new Map(); // callId -> session

function wav(samples) {
  const data = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) data.writeInt16LE(samples[i], i * 2);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVE', 8); head.write('fmt ', 12);
  head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(RATE, 24);
  head.writeUInt32LE(RATE * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}
const loud = s => { let sum = 0; for (let i = 0; i < s.length; i += 4) sum += Math.abs(s[i]); return sum / (s.length / 4) > 180; };

async function brain(session, action, payload) {
  try {
    const r = await fetch(session.crmUrl, { method: 'POST', signal: AbortSignal.timeout(45000),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.crmToken}` },
      body: JSON.stringify({ action, ...payload }) });
    return r.ok ? await r.json() : {};
  } catch { return {}; }
}

class Session {
  constructor({ callId, livekitUrl, livekitToken, crmUrl, crmToken, me, myName, peerName }) {
    Object.assign(this, { callId, livekitUrl, livekitToken, crmUrl, crmToken, me, myName, peerName });
    this.key = crypto.randomBytes(24).toString('base64url');
    this.room = new Room();
    this.buffers = new Map(); // identity -> Int16 chunks
    this.lines = [];          // { who, text }
    this.live = { tip: '', tips: [], dates: [], points: [] };
    this.notes = null; this.ending = false; this.lastCoach = 0; this.coachedAt = 0;
    this.created = Date.now();
  }
  who(identity) { return identity === this.me ? this.myName : this.peerName; }
  transcript() { return this.lines.map(l => `${l.who}: ${l.text}`).join('\n'); }
  async start() {
    this.room.on(RoomEvent.TrackSubscribed, (track, _pub, participant) => {
      if (track.kind !== TrackKind.KIND_AUDIO) return;
      const id = participant.identity;
      this.buffers.set(id, []);
      (async () => {
        for await (const frame of new AudioStream(track, RATE, 1)) {
          if (this.ending) break;
          this.buffers.get(id)?.push(Int16Array.from(frame.data));
        }
      })().catch(() => undefined);
    });
    this.room.on(RoomEvent.ParticipantDisconnected, () => {
      if (this.room.remoteParticipants.size === 0) setTimeout(() => { if (this.room.remoteParticipants.size === 0) void this.finish(); }, 8000);
    });
    await this.room.connect(this.livekitUrl, this.livekitToken, { autoSubscribe: true });
    this.timer = setInterval(() => void this.tick(), PIECE_SECONDS * 1000);
    console.info('[listener] joined', { call: this.callId.slice(0, 8) });
  }
  async flush() {
    const jobs = [];
    for (const [id, chunks] of this.buffers) {
      if (!chunks.length) continue;
      const total = chunks.reduce((n, c) => n + c.length, 0);
      const samples = new Int16Array(total); let o = 0;
      for (const c of chunks) { samples.set(c, o); o += c.length; }
      this.buffers.set(id, []);
      if (!loud(samples)) continue;
      jobs.push(brain(this, 'call_transcribe', { audio: wav(samples).toString('base64') })
        .then(r => ({ who: this.who(id), text: String(r.text || '').trim(), at: Date.now() })));
    }
    const heard = (await Promise.all(jobs)).filter(l => l.text);
    heard.sort((a, b) => a.at - b.at);
    this.lines.push(...heard.map(({ who, text }) => ({ who, text })));
    return heard.length;
  }
  async tick() {
    if (this.ending) return;
    const added = await this.flush();
    if (added && Date.now() - this.coachedAt > COACH_EVERY_MS) {
      this.coachedAt = Date.now();
      const r = await brain(this, 'call_live', { transcript: this.transcript(), names: `${this.myName} and ${this.peerName}` });
      if (r.tip) { this.live.tip = r.tip; this.live.tips = [...this.live.tips, r.tip].slice(-12); }
      if (Array.isArray(r.dates)) for (const d of r.dates) if (!this.live.dates.some(x => x.title === d.title && x.when === d.when)) this.live.dates.push(d);
      if (Array.isArray(r.points)) this.live.points = r.points.slice(0, 5);
    }
    if (Date.now() - this.created > 3 * 3600 * 1000) void this.finish();
  }
  async finish() {
    if (this.ending) return this.notes;
    this.ending = true; clearInterval(this.timer);
    await this.room.disconnect().catch(() => undefined);
    this.ending = false; await this.flush(); this.ending = true;
    const transcript = this.transcript();
    const notes = transcript ? await brain(this, 'call_summary', { transcript, names: `${this.myName} and ${this.peerName}` }) : {};
    this.notes = { ...notes, transcript, tips: this.live.tips, dates: [...(notes.dates ?? []), ...this.live.dates.filter(d => !(notes.dates ?? []).some(x => x.title === d.title))] };
    setTimeout(() => sessions.delete(this.callId), 3600 * 1000);
    console.info('[listener] done', { call: this.callId.slice(0, 8), lines: this.lines.length });
    return this.notes;
  }
}

const send = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
const read = req => new Promise(resolve => { let b = ''; req.on('data', c => { b += c; if (b.length > 1e5) req.destroy(); }); req.on('end', () => { try { resolve(JSON.parse(b || '{}')); } catch { resolve({}); } }); });
const owned = (s, key) => s && key && crypto.timingSafeEqual(Buffer.from(s.key), Buffer.from(String(key).padEnd(s.key.length).slice(0, s.key.length)));

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true });
    if (req.method !== 'POST') return send(res, 404, {});
    const body = await read(req);
    const callId = String(body.callId || '');
    if (url.pathname === '/start') {
      if (!/^[0-9a-f-]{36}$/.test(callId) || !body.livekitToken || !body.crmToken || !/^https:\/\/[a-z0-9]+\.supabase\.co\/functions\/v1\/helux-crm$/.test(String(body.crmUrl))) return send(res, 400, { error: 'bad request' });
      if (sessions.has(callId)) return send(res, 409, { error: 'already listening' });
      const s = new Session({ callId, livekitUrl: String(body.livekitUrl), livekitToken: String(body.livekitToken), crmUrl: String(body.crmUrl),
        crmToken: String(body.crmToken), me: String(body.me || ''), myName: String(body.myName || 'Me').slice(0, 40), peerName: String(body.peerName || 'Them').slice(0, 40) });
      sessions.set(callId, s);
      try { await s.start(); } catch (e) { sessions.delete(callId); return send(res, 502, { error: 'could not join the call' }); }
      return send(res, 200, { key: s.key });
    }
    const s = sessions.get(callId);
    if (!owned(s, body.key)) return send(res, 404, { error: 'not found' });
    if (body.crmToken) s.crmToken = String(body.crmToken); // the phone refreshes its sign-in as it polls
    if (url.pathname === '/live') return send(res, 200, { tip: s.live.tip, dates: s.live.dates, points: s.live.points, lines: s.lines.length, notes: s.notes });
    if (url.pathname === '/stop') return send(res, 200, { notes: await s.finish() });
    return send(res, 404, {});
  } catch { return send(res, 500, { error: 'listener error' }); }
}).listen(PORT, () => console.info('[listener] up', PORT));
