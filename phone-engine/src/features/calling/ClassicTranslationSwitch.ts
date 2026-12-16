import { randomUUID } from 'expo-crypto';
import { RoomEvent, type RemoteParticipant, type Room } from 'livekit-client';

import { authenticatedRequest } from '../../services/api';
import { CallService } from './CallService';
import type { CallLanguage, CallVoice } from './CallLanguages';
import { getLocalCallableIdentity } from './CallableIdentity';
import { requestTranslatorCall, TranslatorCallService, type BackendCall, type TranslatorToken } from './TranslatorCallService';

export type TranslationChoices = {
  callerLanguage: CallLanguage;
  recipientLanguage: CallLanguage;
  callerVoice: CallVoice;
  recipientVoice: CallVoice;
};

type Packet =
  | { type: 'offer' | 'accept' | 'decline' | 'cancel'; id: string }
  | { type: 'ready'; id: string; translatorId: string };
type Stage = 'idle' | 'outgoing' | 'incoming' | 'connecting';
type Binding = { callId: string; room: Room };
type Attempt = Binding & {
  deviceId: string;
  id: string;
  peer: string;
  role: 'caller' | 'recipient';
  choices?: TranslationChoices;
  translatorId?: string;
  ownsTranslatorCall?: boolean;
  timer?: ReturnType<typeof setTimeout>;
  abort: AbortController;
};

const TOPIC = 'interpreter.translation-switch.v1';
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const OFFER_WINDOW = 20_000;
const CONNECTION_WINDOW = 35_000;

function decodePacket(bytes: Uint8Array): Packet | null {
  if (!bytes.length || bytes.length > 256) return null;
  try {
    const packet = JSON.parse(String.fromCharCode(...bytes));
    if (typeof packet?.id !== 'string' || !UUID.test(packet.id)) return null;
    if (packet.type === 'ready') {
      return typeof packet.translatorId === 'string' && UUID.test(packet.translatorId) ? packet : null;
    }
    return ['offer', 'accept', 'decline', 'cancel'].includes(packet.type) ? packet : null;
  } catch {
    return null;
  }
}

class ClassicTranslationSwitchController {
  private stage: Stage = 'idle';
  private listeners = new Set<() => void>();
  private binding: Binding | null = null;
  private attempt: Attempt | null = null;
  private notice = '';

  getStage = () => this.stage;
  getNotice = () => this.notice;
  isPreparing = () => this.stage === 'connecting';
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private setStage(stage: Stage, notice = '') {
    this.stage = stage;
    this.notice = notice;
    this.listeners.forEach((listener) => listener());
  }

  bind(room: Room, callId: string) {
    const binding = { room, callId };
    this.binding = binding;
    if (!this.attempt && this.notice) this.setStage('idle');
    const receive = (bytes: Uint8Array, participant?: RemoteParticipant, _kind?: unknown, topic?: string) => {
      if (topic !== TOPIC || !participant?.identity || this.binding !== binding || !room.remoteParticipants.has(participant.identity)) return;
      const packet = decodePacket(bytes);
      if (packet) this.receive(binding, participant.identity, packet);
    };
    room.on(RoomEvent.DataReceived, receive);
    return () => {
      room.off(RoomEvent.DataReceived, receive);
      if (this.binding === binding) this.binding = null;
      if (this.attempt?.room === room && this.stage !== 'connecting') this.clear(this.attempt);
    };
  }

  async offer(choices: TranslationChoices) {
    const binding = this.binding;
    if (!binding || this.attempt || choices.callerLanguage === choices.recipientLanguage) return;
    const peers = [...binding.room.remoteParticipants.values()];
    const peer = peers[0]?.identity;
    if (peers.length !== 1 || !peer || !UUID.test(peer)) {
      this.setStage('idle', 'The other phone is unavailable for a switch.');
      return;
    }
    const attempt: Attempt = { ...binding, deviceId: binding.room.localParticipant.identity, id: randomUUID(), peer, role: 'caller', choices, abort: new AbortController() };
    this.attempt = attempt;
    this.setStage('outgoing');
    this.startTimer(attempt, OFFER_WINDOW);
    try {
      await this.send(attempt, { type: 'offer', id: attempt.id });
    } catch {
      this.fail(attempt);
    }
  }

  async accept() {
    const attempt = this.attempt;
    if (!attempt || this.stage !== 'incoming') return;
    this.setStage('connecting');
    this.startTimer(attempt, CONNECTION_WINDOW);
    try {
      await this.send(attempt, { type: 'accept', id: attempt.id });
    } catch {
      this.fail(attempt);
    }
  }

  decline() {
    const attempt = this.attempt;
    if (!attempt || this.stage !== 'incoming') return;
    void this.send(attempt, { type: 'decline', id: attempt.id }).catch(() => undefined);
    this.clear(attempt);
  }

  cancel() {
    const attempt = this.attempt;
    if (!attempt) return;
    void this.send(attempt, { type: 'cancel', id: attempt.id }).catch(() => undefined);
    this.clear(attempt);
    void this.closeTranslator(attempt);
  }

  private receive(binding: Binding, peer: string, packet: Packet) {
    const attempt = this.attempt;
    if (packet.type === 'offer') {
      if (attempt || CallService.getTranslationHandoffRoom(binding.callId) !== binding.room) {
        void this.publish(binding.room, peer, { type: 'decline', id: packet.id }).catch(() => undefined);
        return;
      }
      const offer: Attempt = { ...binding, deviceId: binding.room.localParticipant.identity, id: packet.id, peer, role: 'recipient', abort: new AbortController() };
      this.attempt = offer;
      this.setStage('incoming');
      this.startTimer(offer, OFFER_WINDOW);
      return;
    }
    if (!attempt || attempt.id !== packet.id || attempt.peer !== peer || attempt.room !== binding.room) return;
    if (packet.type === 'decline' || packet.type === 'cancel') {
      this.clear(attempt, this.stage === 'outgoing' ? 'Staying on the regular call.' : '');
      void this.closeTranslator(attempt);
    } else if (packet.type === 'accept' && this.stage === 'outgoing') {
      this.setStage('connecting');
      this.startTimer(attempt, CONNECTION_WINDOW);
      void this.prepareCaller(attempt);
    } else if (packet.type === 'ready' && this.stage === 'connecting' && attempt.role === 'recipient' && !attempt.translatorId) {
      attempt.translatorId = packet.translatorId;
      void this.prepareRecipient(attempt);
    }
  }

  private async prepareCaller(attempt: Attempt) {
    try {
      const identity = await getLocalCallableIdentity();
      const choices = attempt.choices;
      if (this.attempt !== attempt) return;
      if (!identity || identity.deviceId !== attempt.deviceId || !choices) throw new Error('Classic Call identity changed.');
      const state = CallService.getState();
      const call = await requestTranslatorCall(identity.deviceId, identity.displayName, attempt.peer, state.remoteLabel,
        choices.callerLanguage, choices.recipientLanguage, choices.callerVoice, choices.recipientVoice, attempt.callId);
      attempt.translatorId = call.id;
      attempt.ownsTranslatorCall = true;
      if (this.attempt !== attempt) { await this.closeTranslator(attempt); return; }
      await this.send(attempt, { type: 'ready', id: attempt.id, translatorId: call.id });
      const token = await this.waitForCallerToken(attempt, call.id);
      if (token) await this.connect(attempt, call.id, token, state.remoteLabel, state.remotePhone);
    } catch {
      this.fail(attempt);
    }
  }

  private async prepareRecipient(attempt: Attempt) {
    const translatorId = attempt.translatorId;
    if (!translatorId) return;
    try {
      const state = CallService.getState();
      const deviceId = attempt.deviceId;
      const current = await authenticatedRequest<{ call: BackendCall }>(
        `/translator-calls/${translatorId}?deviceId=${encodeURIComponent(deviceId)}`, { signal: attempt.abort.signal },
      );
      if (this.attempt !== attempt) return;
      if (current.call?.callerIdentity !== attempt.peer || current.call.recipientIdentity !== deviceId || current.call.status !== 'ringing') {
        throw new Error('The translated call does not match this switch.');
      }
      attempt.ownsTranslatorCall = true;
      const token = await authenticatedRequest<TranslatorToken>(`/translator-calls/${translatorId}/answer`, {
        method: 'POST', body: JSON.stringify({ deviceId }),
      });
      if (this.attempt !== attempt) { await this.closeTranslator(attempt); return; }
      await this.connect(attempt, translatorId, token, state.remoteLabel || current.call.callerLabel, state.remotePhone);
    } catch {
      this.fail(attempt);
    }
  }

  private async waitForCallerToken(attempt: Attempt, translatorId: string) {
    const deviceId = attempt.deviceId;
    while (this.attempt === attempt) {
      const { call } = await authenticatedRequest<{ call: BackendCall }>(
        `/translator-calls/${translatorId}?deviceId=${encodeURIComponent(deviceId)}`, { signal: attempt.abort.signal },
      );
      if (call.status === 'active') {
        return authenticatedRequest<TranslatorToken>(`/translator-calls/${translatorId}/token`, {
          method: 'POST', body: JSON.stringify({ deviceId }), signal: attempt.abort.signal,
        });
      }
      if (call.status === 'ended' || call.status === 'declined' || call.status === 'failed') throw new Error('Translator Call ended before switching.');
      await new Promise((resolve) => setTimeout(resolve, 750));
    }
  }

  private async connect(attempt: Attempt, translatorId: string, token: TranslatorToken, label: string, phone: string) {
    if (this.attempt !== attempt) return;
    clearTimeout(attempt.timer);
    await CallService.finishForTranslationHandoff(attempt.callId);
    if (this.attempt !== attempt) return;
    await TranslatorCallService.connectHandoff(translatorId, attempt.role, token, label, phone);
    this.clear(attempt);
  }

  private startTimer(attempt: Attempt, delay: number) {
    clearTimeout(attempt.timer);
    attempt.timer = setTimeout(() => {
      if (this.attempt !== attempt) return;
      const waiting = this.stage === 'outgoing';
      this.cancel();
      this.setStage('idle', waiting ? 'No answer. Staying on the regular call.' : '');
    }, delay);
  }

  private fail(attempt: Attempt) {
    if (this.attempt !== attempt) return;
    this.cancel();
    this.setStage('idle', 'Unable to switch to a translated call.');
  }

  private clear(attempt: Attempt, notice = '') {
    if (this.attempt !== attempt) return;
    clearTimeout(attempt.timer);
    attempt.abort.abort();
    this.attempt = null;
    this.setStage('idle', notice);
  }

  private send(attempt: Attempt, packet: Packet) {
    return this.publish(attempt.room, attempt.peer, packet);
  }

  private publish(room: Room, peer: string, packet: Packet) {
    const data = Uint8Array.from(JSON.stringify(packet), (char) => char.charCodeAt(0));
    return room.localParticipant.publishData(data, { reliable: true, topic: TOPIC, destinationIdentities: [peer] });
  }

  private async closeTranslator(attempt: Attempt) {
    if (!attempt.translatorId || !attempt.ownsTranslatorCall) return;
    await authenticatedRequest<void>(`/translator-calls/${attempt.translatorId}/end`, {
      method: 'POST', body: JSON.stringify({ deviceId: attempt.deviceId, status: 'ended' }),
    }).catch(() => undefined);
  }
}

export const ClassicTranslationSwitch = new ClassicTranslationSwitchController();
