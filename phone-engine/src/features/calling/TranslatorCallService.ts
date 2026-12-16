import { Platform } from 'react-native';
import { AndroidAudioTypePresets, AudioSession } from '@livekit/react-native';
import { AudioPresets, Room, RoomEvent, Track, type RemoteParticipant, type RemoteTrackPublication } from 'livekit-client';
import InCallManager from 'react-native-incall-manager';

import { authenticatedRequest } from '../../services/api';
import { getPhoneConfiguration } from '../../config/runtime';
import { phoneRpc } from '../../services/supabase';
import { recordRecentCall } from '../phone/PhoneActivityStore';
import { CALL_LANGUAGE_CODES, type CallLanguage, type CallVoice } from './CallLanguages';
import type { CallRole, CallState } from './CallService';
import { ensureCallableIdentity, getLocalCallableIdentity, normalizePhone } from './CallableIdentity';
import { isLocalMicrophoneTrack, SpeakMicrophoneAudioProcessor } from './SpeakMicrophoneAudioProcessor';

export type BackendCall = { appId: string; callerIdentity: string; callerLabel: string; createdAt: number; id: string; recipientIdentity: string; recipientLabel: string; status: 'ringing' | 'connecting' | 'active' | 'declined' | 'ended' | 'failed' };
type CallResponse = { call: BackendCall | null };
export type TranslatorToken = { call?: BackendCall; participantToken: string; serverUrl: string };
type TokenResponse = TranslatorToken;

const INITIAL: CallState = { appId: null, cameraEnabled: false, cameraFacingMode: 'user', callId: null, connectedAt: null, error: '', localVideoTrack: null, muted: false, remoteLabel: '', remotePhone: '', remoteVideoTrack: null, role: null, speakerEnabled: false, status: 'idle' };
const AUDIO = { autoGainControl: false, channelCount: 1, echoCancellation: true, noiseSuppression: true } as const;

class TranslatorCallController {
  private state = INITIAL;
  private room: Room | null = null;
  private incomingTimer: ReturnType<typeof setInterval> | null = null;
  private statusTimer: ReturnType<typeof setInterval> | null = null;
  private cleanupPromise: Promise<void> | null = null;
  private listeners = new Set<(state: CallState) => void>();
  private microphoneProcessor = new SpeakMicrophoneAudioProcessor();

  getState() { return this.state; }
  subscribe(listener: (state: CallState) => void) { this.listeners.add(listener); listener(this.state); return () => { this.listeners.delete(listener); }; }
  private set(patch: Partial<CallState>) { this.state = { ...this.state, ...patch }; this.listeners.forEach((listener) => listener(this.state)); }

  startPolling(isHandoffPending: () => boolean = () => false) {
    let active = true;
    const poll = async () => {
      if (!active || isHandoffPending() || this.state.status !== 'idle') return;
      const identity = await getLocalCallableIdentity();
      if (!identity) return;
      const result = await authenticatedRequest<CallResponse>(`/translator-calls/incoming?deviceId=${encodeURIComponent(identity.deviceId)}`).catch(() => null);
      if (result?.call && active && !isHandoffPending() && this.state.status === 'idle') this.receiveIncoming(result.call);
    };
    void poll();
    this.incomingTimer = setInterval(() => void poll(), 750);
    return () => { active = false; if (this.incomingTimer) clearInterval(this.incomingTimer); this.incomingTimer = null; };
  }

  async createCall(phone: string, remoteLabel: string, callerLanguage: CallLanguage, recipientLanguage: CallLanguage, callerVoice: CallVoice, recipientVoice: CallVoice) {
    await this.waitForCleanup();
    const identity = await ensureCallableIdentity();
    const phoneE164 = normalizePhone(phone);
    const { data: recipientId, error } = await phoneRpc('resolve_speak_device', { p_phone: phoneE164 });
    if (error || !recipientId) throw new Error('This number is unavailable in this phone app.');
    const call = await requestTranslatorCall(identity.deviceId, identity.displayName, recipientId, remoteLabel, callerLanguage, recipientLanguage, callerVoice, recipientVoice);
    this.set({ appId: call.appId, error: '', callId: call.id, remoteLabel, remotePhone: phoneE164, role: 'caller', status: 'ringing' });
    this.watchStatus(call.id);
    InCallManager.start({ media: 'audio' });
    InCallManager.startRingback('_DEFAULT_');
  }

  async connectHandoff(callId: string, role: Exclude<CallRole, null>, token: TranslatorToken, remoteLabel: string, remotePhone: string) {
    await this.waitForCleanup();
    if (this.state.status !== 'idle') throw new Error('Another Translator Call is already open.');
    this.set({ appId: getPhoneConfiguration().appId, callId, remoteLabel, remotePhone, role, status: 'connecting' });
    try {
      await this.connectRoom(callId, role, token);
      if (this.state.callId === callId) this.watchStatus(callId);
    } catch (error) {
      if (this.state.callId === callId) await this.endWithStatus('ended');
      throw error;
    }
  }

  async loadIncomingCall(callId: string, playRingtone = true) {
    await this.waitForCleanup();
    const identity = await getLocalCallableIdentity();
    if (!identity) return false;
    const result = await authenticatedRequest<CallResponse>(
      `/translator-calls/${callId}?deviceId=${encodeURIComponent(identity.deviceId)}`,
    );
    const call = result.call;
    if (!call || call.recipientIdentity !== identity.deviceId || call.status !== 'ringing'
      || call.appId !== identity.appId || Date.now() - call.createdAt > 90_000) return false;
    if (this.state.status === 'idle') this.receiveIncoming(call, playRingtone);
    return this.state.callId === callId && this.state.status === 'ringing';
  }

  private receiveIncoming(call: BackendCall, playRingtone = true) {
    if (call.appId !== getPhoneConfiguration().appId || this.state.status !== 'idle') return;
    if (playRingtone) {
      InCallManager.start({ media: 'audio' });
      InCallManager.startRingtone('_DEFAULT_', 0, '', 90);
    }
    this.set({ appId: call.appId, error: '', callId: call.id, remoteLabel: call.callerLabel, remotePhone: '', role: 'recipient', status: 'ringing' });
    this.watchStatus(call.id);
  }

  async acceptCall() {
    const callId = this.state.callId;
    const identity = await getLocalCallableIdentity();
    if (!callId || !identity) throw new Error('Calling setup is required.');
    if (this.state.callId !== callId || this.state.role !== 'recipient' || this.state.status !== 'ringing') return;
    this.set({ status: 'connecting' });
    try {
      const token = await authenticatedRequest<TokenResponse>(`/translator-calls/${callId}/answer`, { method: 'POST', body: JSON.stringify({ deviceId: identity.deviceId }) });
      await this.connectRoom(callId, 'recipient', token);
    } catch (error) {
      await this.finish();
      throw error;
    }
  }

  async declineCall() { await this.endWithStatus('declined'); }
  async endCall() { await this.endWithStatus('ended'); }

  async toggleMute() {
    const room = this.room;
    if (!room || this.state.status !== 'connected') return;
    const muted = !this.state.muted;
    if (muted) await room.localParticipant.setMicrophoneEnabled(false); else await this.startMicrophone(room);
    this.set({ muted });
  }

  async toggleSpeaker() {
    if (this.state.status !== 'connected') return;
    const speakerEnabled = !this.state.speakerEnabled;
    const output = Platform.OS === 'android' ? (speakerEnabled ? 'speaker' : 'earpiece') : (speakerEnabled ? 'force_speaker' : 'default');
    await AudioSession.selectAudioOutput(output);
    this.set({ speakerEnabled });
  }

  private watchStatus(callId: string) {
    this.stopStatusPolling();
    this.statusTimer = setInterval(() => void this.refreshStatus(callId), 750);
  }

  private async refreshStatus(callId: string) {
    if (this.state.callId !== callId) return;
    const identity = await getLocalCallableIdentity();
    if (!identity) return;
    const result = await authenticatedRequest<CallResponse>(`/translator-calls/${callId}?deviceId=${encodeURIComponent(identity.deviceId)}`).catch(() => null);
    const call = result?.call;
    if (!call || call.appId !== getPhoneConfiguration().appId || this.state.callId !== callId) return;
    if (['declined', 'ended', 'failed'].includes(call.status)) { await this.finish(); return; }
    if (call.status !== 'active' || this.state.role !== 'caller' || this.state.status !== 'ringing' || this.room) return;
    this.set({ status: 'connecting' });
    try {
      const token = await authenticatedRequest<TokenResponse>(`/translator-calls/${callId}/token`, { method: 'POST', body: JSON.stringify({ deviceId: identity.deviceId }) });
      if (this.state.callId === callId && this.getState().status === 'connecting') await this.connectRoom(callId, 'caller', token);
    } catch (error) {
      await this.endWithStatus('ended');
      this.set({ error: error instanceof Error ? error.message : 'Translator Call could not connect.' });
    }
  }

  private async connectRoom(callId: string, role: Exclude<CallRole, null>, token: TokenResponse) {
    const room = new Room({ audioCaptureDefaults: AUDIO, publishDefaults: { audioPreset: AudioPresets.music, dtx: true, red: true } });
    this.room = room;
    InCallManager.stopRingback(); InCallManager.stopRingtone(); InCallManager.stop();
    await AudioSession.configureAudio({
      android: { audioTypeOptions: AndroidAudioTypePresets.communication },
      ios: { defaultOutput: 'earpiece' },
    });
    await AudioSession.startAudioSession();
    if (Platform.OS === 'ios') await AudioSession.selectAudioOutput('default');
    const bridgeIdentity = `translator:${callId}`;
    const isTranslation = (publication: RemoteTrackPublication, participant: RemoteParticipant) =>
      participant.identity === bridgeIdentity &&
      publication.kind === Track.Kind.Audio && publication.trackName === `translation-to-${role}`;
    const subscribe = (publication: RemoteTrackPublication, participant: RemoteParticipant) =>
      publication.setSubscribed(isTranslation(publication, participant));
    room.on(RoomEvent.TrackPublished, subscribe);
    room.on(RoomEvent.TrackSubscribed, (_track, publication, participant) => {
      if (!isTranslation(publication, participant)) publication.setSubscribed(false);
    });
    room.on(RoomEvent.Reconnecting, () => this.set({ status: 'reconnecting' }));
    room.on(RoomEvent.Reconnected, () => this.set({ status: 'connected' }));
    room.on(RoomEvent.Disconnected, () => { if (this.room === room) void this.endCall(); });
    await room.connect(token.serverUrl, token.participantToken, { autoSubscribe: false });
    room.localParticipant.setTrackSubscriptionPermissions(false, [
      { participantIdentity: bridgeIdentity, allowAll: true },
    ]);
    for (const participant of room.remoteParticipants.values()) {
      for (const publication of participant.trackPublications.values()) subscribe(publication, participant);
    }
    await this.startMicrophone(room);
    await this.waitForTranslation(room, isTranslation);
    if (this.room === room) this.set({ connectedAt: Date.now(), status: 'connected' });
  }

  private async waitForTranslation(room: Room, isTranslation: (publication: RemoteTrackPublication, participant: RemoteParticipant) => boolean) {
    const present = () => [...room.remoteParticipants.values()].some((participant) =>
      [...participant.audioTrackPublications.values()].some((publication) => publication.track && isTranslation(publication, participant)));
    if (present()) return;
    await new Promise<void>((resolve, reject) => {
      const onSubscribed = (_track: unknown, publication: RemoteTrackPublication, participant: RemoteParticipant) => {
        if (!isTranslation(publication, participant)) return;
        clearTimeout(timeout); room.off(RoomEvent.TrackSubscribed, onSubscribed); resolve();
      };
      const timeout = setTimeout(() => { room.off(RoomEvent.TrackSubscribed, onSubscribed); reject(new Error('Translated audio was not received.')); }, 15_000);
      room.on(RoomEvent.TrackSubscribed, onSubscribed);
    });
  }

  private async startMicrophone(room: Room) {
    const publication = await room.localParticipant.setMicrophoneEnabled(true, AUDIO);
    if (!isLocalMicrophoneTrack(publication?.audioTrack)) throw new Error('Microphone track was not published.');
    await this.microphoneProcessor.attach(publication.audioTrack);
  }

  private async endWithStatus(status: 'declined' | 'ended') {
    const callId = this.state.callId;
    const identity = await getLocalCallableIdentity();
    if (callId && identity) await authenticatedRequest<void>(`/translator-calls/${callId}/end`, { method: 'POST', body: JSON.stringify({ deviceId: identity.deviceId, status }) }).catch(() => undefined);
    await this.finish();
  }

  private stopStatusPolling() { if (this.statusTimer) clearInterval(this.statusTimer); this.statusTimer = null; }
  private async waitForCleanup() { if (this.cleanupPromise) await this.cleanupPromise; }
  private async finish() {
    if (this.cleanupPromise) return this.cleanupPromise;
    const room = this.room;
    const completed = this.state.callId ? { callId: this.state.callId, kind: this.state.role === 'caller' ? 'outgoing' as const : this.state.status === 'ringing' ? 'missed' as const : 'incoming' as const, label: `${this.state.remoteLabel || 'Call'} · Translator`, phone: this.state.remotePhone } : null;
    this.room = null; this.stopStatusPolling(); InCallManager.stopRingback(); InCallManager.stopRingtone(); InCallManager.stop(); this.set({ status: 'ended' });
    let cleanup: Promise<void>;
    cleanup = (async () => {
      await this.microphoneProcessor.dispose();
      if (room) { room.removeAllListeners(); await room.localParticipant.setMicrophoneEnabled(false).catch(() => undefined); await room.disconnect().catch(() => undefined); }
      await AudioSession.stopAudioSession().catch(() => undefined);
      this.set(INITIAL);
      if (completed) recordRecentCall(completed);
    })().finally(() => { if (this.cleanupPromise === cleanup) this.cleanupPromise = null; });
    this.cleanupPromise = cleanup;
    return cleanup;
  }
}

export async function requestTranslatorCall(
  callerIdentity: string, callerLabel: string, recipientIdentity: string, recipientLabel: string,
  callerLanguage: CallLanguage, recipientLanguage: CallLanguage, callerVoice: CallVoice, recipientVoice: CallVoice,
  classicCallId?: string,
) {
  const result = await authenticatedRequest<CallResponse>('/translator-calls', {
    method: 'POST',
    body: JSON.stringify({
      callerIdentity, callerLabel, recipientIdentity, recipientLabel, classicCallId, handoff: Boolean(classicCallId),
      callerLanguage: CALL_LANGUAGE_CODES[callerLanguage], callerVoice,
      recipientLanguage: CALL_LANGUAGE_CODES[recipientLanguage], recipientVoice,
    }),
  });
  if (result.call?.appId !== getPhoneConfiguration().appId) throw new Error('Translator Call could not be created.');
  return result.call;
}

export const TranslatorCallService = new TranslatorCallController();
