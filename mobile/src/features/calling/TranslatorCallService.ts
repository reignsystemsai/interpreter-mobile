import { AndroidAudioTypePresets, AudioSession } from '@livekit/react-native';
import { AudioPresets, Room, RoomEvent, Track, type RemoteParticipant, type RemoteTrackPublication } from 'livekit-client';
import { Alert, Platform } from 'react-native';
import InCallManager from 'react-native-incall-manager';

import {
  cancelIncomingCallNotification, prepareActiveCallMicrophone, releaseIncomingCallLockScreen,
  shouldHandleIncomingCallInApp, startActiveCall, stopActiveCall,
} from './IncomingCallNative';
import { authenticatedRequest } from '../../services/api';
import { supabase } from '../../services/supabase';
import { recordRecentCall, requestPhoneOpen } from '../phone/PhoneActivityStore';
import { CALL_LANGUAGE_CODES, type CallLanguage, type CallVoice } from './CallLanguageSelection';
import type { CallRole, CallState } from './CallService';
import { ensureCallableIdentity, getLocalCallableIdentity, normalizePhone } from './CallableIdentity';
import { isLocalMicrophoneTrack, SpeakMicrophoneAudioProcessor } from './SpeakMicrophoneAudioProcessor';

export type BackendCall = { callerIdentity: string; callerLabel: string; createdAt: number; id: string; recipientIdentity: string; recipientLabel: string; status: 'ringing' | 'connecting' | 'active' | 'declined' | 'ended' | 'failed' };
type CallResponse = { call: BackendCall | null };
export type TranslatorToken = { call?: BackendCall; participantToken: string; serverUrl: string };
type TokenResponse = TranslatorToken;

const INITIAL: CallState = { cameraEnabled: false, cameraFacingMode: 'user', callId: null, connectedAt: null, error: '', localVideoTrack: null, muted: false, remoteLabel: '', remotePhone: '', remoteVideoTrack: null, role: null, speakerEnabled: false, status: 'idle' };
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
      if (!active || isHandoffPending() || this.state.status !== 'idle' || !shouldHandleIncomingCallInApp()) return;
      const identity = await getLocalCallableIdentity();
      if (!identity) return;
      const result = await authenticatedRequest<CallResponse>(`/api/translator-calls/incoming?deviceId=${encodeURIComponent(identity.deviceId)}`).catch(() => null);
      if (result?.call && active && shouldHandleIncomingCallInApp() && !isHandoffPending() && this.state.status === 'idle') this.receiveIncoming(result.call);
    };
    void poll();
    this.incomingTimer = setInterval(() => void poll(), 750);
    return () => { active = false; if (this.incomingTimer) clearInterval(this.incomingTimer); this.incomingTimer = null; };
  }

  async createCall(phone: string, remoteLabel: string, callerLanguage: CallLanguage, recipientLanguage: CallLanguage, callerVoice: CallVoice, recipientVoice: CallVoice) {
    await this.waitForCleanup();
    const identity = await ensureCallableIdentity();
    const phoneE164 = normalizePhone(phone);
    const { data: recipientId, error } = await supabase.rpc('resolve_speak_device', { phone: phoneE164 });
    if (error || !recipientId) throw new Error('This person does not have Interpreter yet.');
    const call = await requestTranslatorCall(identity.deviceId, identity.displayName, recipientId, remoteLabel, callerLanguage, recipientLanguage, callerVoice, recipientVoice);
    this.set({ callId: call.id, remoteLabel, remotePhone: phoneE164, role: 'caller', status: 'ringing' });
    this.watchStatus(call.id);
    InCallManager.start({ media: 'audio' });
    InCallManager.startRingback('_DEFAULT_');
  }

  async connectHandoff(callId: string, role: Exclude<CallRole, null>, token: TranslatorToken, remoteLabel: string, remotePhone: string) {
    await this.waitForCleanup();
    if (this.state.status !== 'idle') throw new Error('Another Translator Call is already open.');
    this.set({ callId, remoteLabel, remotePhone, role, status: 'connecting' });
    try {
      await this.connectRoom(callId, role, token);
      if (this.state.callId === callId) this.watchStatus(callId);
    } catch (error) {
      if (this.state.callId === callId) await this.endWithStatus('ended');
      throw error;
    }
  }

  async handleIncomingNotification(callId: string, action: 'answer' | 'decline') {
    const identity = await getLocalCallableIdentity();
    if (!identity) return false;
    const result = await authenticatedRequest<CallResponse>(`/api/translator-calls/${callId}?deviceId=${encodeURIComponent(identity.deviceId)}`).catch(() => null);
    const call = result?.call;
    if (!call || call.status !== 'ringing' || call.recipientIdentity !== identity.deviceId) return false;
    if (this.state.status === 'idle') this.receiveIncoming(call, false);
    if (this.state.callId !== callId || this.state.role !== 'recipient' || this.state.status !== 'ringing') return false;
    if (action === 'decline') { await this.declineCall(); return false; }
    await this.acceptCall();
    return this.state.callId === callId;
  }

  private receiveIncoming(call: BackendCall, playRingtone = true) {
    cancelIncomingCallNotification(call.id);
    if (playRingtone) {
      InCallManager.start({ media: 'audio' });
      InCallManager.startRingtone('_DEFAULT_');
    }
    this.set({ callId: call.id, remoteLabel: call.callerLabel, remotePhone: '', role: 'recipient', status: 'ringing' });
    this.watchStatus(call.id);
  }

  async acceptCall() {
    const callId = this.state.callId;
    const identity = await getLocalCallableIdentity();
    if (!callId || !identity) throw new Error('Calling setup is required.');
    if (this.state.callId !== callId || this.state.status !== 'ringing') return;
    this.set({ status: 'connecting' });
    try {
      const token = await authenticatedRequest<TokenResponse>(`/api/translator-calls/${callId}/answer`, { method: 'POST', body: JSON.stringify({ deviceId: identity.deviceId }) });
      await this.connectRoom(callId, 'recipient', token);
    } catch (error) {
      if (!this.isCurrentCall(callId)) return;
      await this.endWithStatus('ended');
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
    const result = await authenticatedRequest<CallResponse>(`/api/translator-calls/${callId}?deviceId=${encodeURIComponent(identity.deviceId)}`).catch(() => null);
    const call = result?.call;
    if (!call || this.state.callId !== callId) return;
    if (['declined', 'ended', 'failed'].includes(call.status)) { await this.finish(); return; }
    if (call.status !== 'active' || this.state.role !== 'caller' || this.state.status !== 'ringing' || this.room) return;
    this.set({ status: 'connecting' });
    try {
      const token = await authenticatedRequest<TokenResponse>(`/api/translator-calls/${callId}/token`, { method: 'POST', body: JSON.stringify({ deviceId: identity.deviceId }) });
      if (this.state.callId === callId && this.getState().status === 'connecting') await this.connectRoom(callId, 'caller', token);
    } catch (error) {
      await this.endWithStatus('ended');
      Alert.alert('Unable to connect', error instanceof Error ? error.message : 'Translator Call could not connect.');
    }
  }

  private isCurrentCall(callId: string) {
    return this.state.callId === callId && this.state.status !== 'ended';
  }

  private async connectRoom(callId: string, role: Exclude<CallRole, null>, token: TokenResponse) {
    if (this.state.callId !== callId || this.state.status !== 'connecting') return;
    const room = new Room({ audioCaptureDefaults: AUDIO, publishDefaults: { audioPreset: AudioPresets.music, dtx: true, red: true } });
    this.room = room;
    InCallManager.stopRingback(); InCallManager.stopRingtone(); InCallManager.stop();
    await AudioSession.configureAudio({
      android: { audioTypeOptions: AndroidAudioTypePresets.communication },
      ios: { defaultOutput: 'earpiece' },
    });
    await AudioSession.startAudioSession();
    if (Platform.OS === 'ios') await AudioSession.selectAudioOutput('default');
    const isTranslation = (publication: RemoteTrackPublication, participant: RemoteParticipant) =>
      participant.identity === `translator:${callId}` &&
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
    await prepareActiveCallMicrophone();
    if (this.room !== room) return;
    await startActiveCall(callId);
    if (this.room !== room) return;
    await room.connect(token.serverUrl, token.participantToken, { autoSubscribe: false });
    room.localParticipant.setTrackSubscriptionPermissions(false, [
      { participantIdentity: `translator:${callId}`, allowAll: true },
    ]);
    for (const participant of room.remoteParticipants.values()) {
      for (const publication of participant.trackPublications.values()) subscribe(publication, participant);
    }
    await this.startMicrophone(room);
    await this.waitForTranslation(room, isTranslation);
    if (this.room === room) this.set({ connectedAt: Date.now(), status: 'connected' });
  }

  private async waitForTranslation(room: Room, isTranslation: (publication: RemoteTrackPublication, participant: RemoteParticipant) => boolean) {
    const present = () => [...room.remoteParticipants.values()].some((participant) => [...participant.audioTrackPublications.values()].some((publication) => publication.track && isTranslation(publication, participant)));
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
    if (callId && identity) await authenticatedRequest<void>(`/api/translator-calls/${callId}/end`, { method: 'POST', body: JSON.stringify({ deviceId: identity.deviceId, status }) }).catch(() => undefined);
    await this.finish();
  }

  private stopStatusPolling() { if (this.statusTimer) clearInterval(this.statusTimer); this.statusTimer = null; }
  private async waitForCleanup() { if (this.cleanupPromise) await this.cleanupPromise; }
  private async finish() {
    if (this.cleanupPromise) return this.cleanupPromise;
    const room = this.room;
    if (this.state.callId) stopActiveCall(this.state.callId);
    const completed = this.state.callId ? { callId: this.state.callId, kind: this.state.role === 'caller' ? 'outgoing' as const : this.state.status === 'ringing' ? 'missed' as const : 'incoming' as const, label: `${this.state.remoteLabel || 'Call'} · Translator`, phone: this.state.remotePhone } : null;
    if (this.state.callId && this.state.role === 'recipient') cancelIncomingCallNotification(this.state.callId);
    releaseIncomingCallLockScreen();
    this.room = null; this.stopStatusPolling(); InCallManager.stopRingback(); InCallManager.stopRingtone(); InCallManager.stop(); this.set({ status: 'ended' });
    let cleanup: Promise<void>;
    cleanup = (async () => {
      await this.microphoneProcessor.dispose();
      if (room) { room.removeAllListeners(); await room.localParticipant.setMicrophoneEnabled(false).catch(() => undefined); await room.disconnect().catch(() => undefined); }
      await AudioSession.stopAudioSession().catch(() => undefined);
      this.set(INITIAL);
      if (completed) { recordRecentCall(completed); requestPhoneOpen('recents'); }
    })().finally(() => { if (this.cleanupPromise === cleanup) this.cleanupPromise = null; });
    this.cleanupPromise = cleanup;
    return cleanup;
  }
}

export async function requestTranslatorCall(
  callerIdentity: string, callerLabel: string, recipientIdentity: string, recipientLabel: string,
  callerLanguage: CallLanguage, recipientLanguage: CallLanguage, callerVoice: CallVoice, recipientVoice: CallVoice,
  handoff = false,
) {
  const result = await authenticatedRequest<CallResponse>('/api/translator-calls', {
    method: 'POST',
    body: JSON.stringify({
      callerIdentity, callerLabel, recipientIdentity, recipientLabel, handoff,
      callerLanguage: CALL_LANGUAGE_CODES[callerLanguage], callerVoice,
      recipientLanguage: CALL_LANGUAGE_CODES[recipientLanguage], recipientVoice,
    }),
  });
  if (!result.call) throw new Error('Translator Call could not be created.');
  return result.call;
}

export const TranslatorCallService = new TranslatorCallController();
