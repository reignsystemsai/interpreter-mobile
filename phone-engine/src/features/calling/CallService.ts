import { AudioSession } from '@livekit/react-native';
import { AudioPresets, Room, RoomEvent, Track, type VideoTrack } from 'livekit-client';
import { PermissionsAndroid, Platform } from 'react-native';
import InCallManager from 'react-native-incall-manager';

import { getPhoneConfiguration } from '../../config/runtime';
import { getSupabase, phoneRpc, scopedCalls } from '../../services/supabase';
import { recordRecentCall } from '../phone/PhoneActivityStore';
import { ensureCallableIdentity, getLocalCallableIdentity, normalizePhone } from './CallableIdentity';
import { isLocalMicrophoneTrack, SpeakMicrophoneAudioProcessor } from './SpeakMicrophoneAudioProcessor';

export type CallStatus = 'idle' | 'ringing' | 'connecting' | 'connected' | 'reconnecting' | 'ended';
export type CallRole = 'caller' | 'recipient' | null;
export type CallState = { appId: string | null; cameraEnabled: boolean; cameraFacingMode: 'environment' | 'user'; callId: string | null; connectedAt: number | null; error: string; localVideoTrack: VideoTrack | null; muted: boolean; remoteLabel: string; remotePhone: string; remoteVideoTrack: VideoTrack | null; mediaKind?: 'audio' | 'video'; role: CallRole; speakerEnabled: boolean; status: CallStatus };
export type CallMessage = { body: string; createdAt: string; id: string; mine: boolean };
type AppCall = { app_id: string; media_kind?: 'audio' | 'video'; id: string; caller_device_id: string; recipient_device_id: string; status: 'ringing' | 'active' | 'declined' | 'ended' };
type CreatedCall = { call_id: string; recipient_device_id: string };

const INITIAL: CallState = { appId: null, cameraEnabled: false, cameraFacingMode: 'user', callId: null, connectedAt: null, error: '', localVideoTrack: null, muted: false, remoteLabel: '', remotePhone: '', remoteVideoTrack: null, role: null, speakerEnabled: false, status: 'idle' };
const AUDIO = { autoGainControl: false, channelCount: 1, echoCancellation: true, noiseSuppression: true } as const;

class SpeakCallService {
  private state = INITIAL;
  private isOtherCallActive = () => false;
  private room: Room | null = null;
  private incomingChannel: ReturnType<ReturnType<typeof getSupabase>['channel']> | null = null;
  private callChannel: ReturnType<ReturnType<typeof getSupabase>['channel']> | null = null;
  private callStatusPoll: ReturnType<typeof setInterval> | null = null;
  private cleanupPromise: Promise<void> | null = null;
  private identityRetry: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<(state: CallState) => void>();
  private microphoneProcessor = new SpeakMicrophoneAudioProcessor();

  getState() { return this.state; }
  getTranslationHandoffRoom(callId: string | null) {
    return this.state.callId === callId && this.state.status === 'connected' ? this.room : null;
  }

  async finishForTranslationHandoff(callId: string) {
    if (this.state.callId === callId && this.state.status !== 'ended') {
      await this.endCall();
      return;
    }
    if (this.state.callId && this.state.callId !== callId) throw new Error('The regular call has changed.');
    await this.waitForCleanup();
  }

  subscribe(listener: (state: CallState) => void) { this.listeners.add(listener); listener(this.state); return () => { this.listeners.delete(listener); }; }
  private set(patch: Partial<CallState>) { this.state = { ...this.state, ...patch }; this.listeners.forEach((listener) => listener(this.state)); }

  async createCall(phone: string, remoteLabel: string, mediaKind: 'audio' | 'video' = 'audio') {
    await this.waitForCleanup();
    const identity = await ensureCallableIdentity();
    const phoneE164 = normalizePhone(phone);
    const { data, error } = await phoneRpc('create_direct_app_call', {
      p_caller_device_id: identity.deviceId,
      p_recipient_phone_e164: phoneE164,
      p_media_kind: mediaKind,
    });
    const call = data as CreatedCall | null;
    if (error || !call?.call_id) {
      throw new Error(`CALL CREATE\n${error?.message || 'The call could not be started.'}`);
    }
    this.set({ appId: identity.appId, error: '', callId: call.call_id, mediaKind, remoteLabel, remotePhone: phoneE164, role: 'caller', status: 'ringing' });
    this.watchCallStatus(call.call_id);
    InCallManager.start({ media: 'audio' });
    InCallManager.startRingback('_DEFAULT_');
  }

  startPolling(isOtherCallActive: () => boolean = () => false) {
    this.isOtherCallActive = isOtherCallActive;
    let active = true;
    const start = async () => {
      const watching = await this.watchIncoming();
      if (!active) {
        this.stopIncomingChannel();
        return;
      }
      if (!watching) this.identityRetry = setTimeout(() => void start().catch(() => undefined), 1_000);
    };
    void start().catch(() => undefined);
    return () => {
      active = false;
      if (this.identityRetry) clearTimeout(this.identityRetry);
      this.identityRetry = null;
      this.stopIncomingChannel();
    };
  }

  private async watchIncoming() {
    const identity = await getLocalCallableIdentity();
    if (!identity) return false;
    const recentCallCutoff = new Date(Date.now() - 90_000).toISOString();
    const { data: existingCalls } = await scopedCalls().eq('recipient_device_id', identity.deviceId).eq('status', 'ringing').gte('created_at', recentCallCutoff).order('created_at', { ascending: false }).limit(1);
    const existing = existingCalls?.[0] as AppCall | undefined;
    if (existing) await this.receiveIncoming(existing);
    this.incomingChannel = getSupabase().channel(`incoming-calls-${identity.appId}-${identity.deviceId}`).on('postgres_changes', { event: 'INSERT', filter: `recipient_device_id=eq.${identity.deviceId}`, schema: 'public', table: 'app_calls' }, (payload) => void this.receiveIncoming(payload.new as AppCall)).subscribe();
    return true;
  }

  async loadIncomingCall(callId: string, playRingtone = true) {
    await this.waitForCleanup();
    const identity = await getLocalCallableIdentity();
    if (!identity) return false;
    const { data, error } = await scopedCalls().eq('id', callId)
      .eq('recipient_device_id', identity.deviceId).eq('status', 'ringing')
      .gte('created_at', new Date(Date.now() - 90_000).toISOString()).maybeSingle();
    if (error || !data) return false;
    if (this.state.callId !== callId) await this.receiveIncoming(data as AppCall, playRingtone);
    return this.state.callId === callId && this.state.status === 'ringing';
  }

  private async receiveIncoming(call: AppCall, playRingtone = true) {
    await this.waitForCleanup();
    if (call.app_id !== getPhoneConfiguration().appId || this.state.status !== 'idle' || this.isOtherCallActive() || call.status !== 'ringing') return;
    if (playRingtone) {
      InCallManager.start({ media: 'audio' });
      InCallManager.startRingtone('_DEFAULT_', 0, '', 90);
    }
    this.set({ appId: call.app_id, error: '', callId: call.id, mediaKind: call.media_kind ?? 'audio', remoteLabel: '', remotePhone: '', role: 'recipient', status: 'ringing' });
    this.watchCallStatus(call.id);
    void this.loadRemoteProfile(call.id);
  }

  private async loadRemoteProfile(callId: string) {
    const identity = await getLocalCallableIdentity();
    if (!identity) return;
    const { data } = await phoneRpc('get_direct_call_remote_profile', {
      p_call_id: callId,
      p_device_id: identity.deviceId,
    });
    if (this.state.callId !== callId || !data) return;
    this.set({
      remoteLabel: data.display_name || data.phone_e164 || 'Unknown caller',
      remotePhone: data.phone_e164 || '',
    });
  }

  async acceptCall() {
    const callId = this.state.callId;
    if (!callId) return;
    const identity = await getLocalCallableIdentity();
    if (!identity) throw new Error('CALL PROFILE\nCalling setup is required.');
    if (this.state.callId !== callId || this.state.role !== 'recipient' || this.state.status !== 'ringing') return;
    this.set({ status: 'connecting' });
    const { data, error } = await phoneRpc('answer_direct_app_call', {
      p_call_id: callId,
      p_recipient_device_id: identity.deviceId,
    });
    if (error || data !== 'active') {
      await this.finish();
      throw new Error(`CALL ANSWER\n${error?.message || 'The call could not be activated.'}`);
    }
    try {
      await this.connectSpeakRoom(callId, 'recipient', this.state.remoteLabel);
    } catch (connectError) {
      await this.closeFailedCall(callId);
      throw connectError;
    }
  }

  async declineCall() {
    const callId = this.state.callId;
    const identity = await getLocalCallableIdentity();
    const cleanup = this.finish();
    if (callId && identity) {
      const { error } = await phoneRpc('finish_direct_app_call', { p_call_id: callId, p_device_id: identity.deviceId, p_final_status: 'declined' });
      if (error) throw new Error(`CALL DECLINE\n${error.message}`);
    }
    await cleanup;
  }

  async endCall() {
    const callId = this.state.callId;
    const identity = await getLocalCallableIdentity();
    const cleanup = this.finish();
    if (callId && identity) {
      const { error } = await phoneRpc('finish_direct_app_call', { p_call_id: callId, p_device_id: identity.deviceId, p_final_status: 'ended' });
      if (error) throw new Error(`CALL END\n${error.message}`);
    }
    await cleanup;
  }

  async connectSpeakRoom(callId: string, role: Exclude<CallRole, null>, remoteLabel: string) {
    const identity = await getLocalCallableIdentity();
    if (!identity) throw new Error('CALL PROFILE\nCalling setup is required.');
    this.set({ appId: identity.appId, callId, remoteLabel, role, status: 'connecting' });
    const { data, error } = await phoneRpc('issue_livekit_call_token', {
      p_call_id: callId,
      p_device_id: identity.deviceId,
    });
    if (error || !data?.server_url || !data?.participant_token) throw new Error(`CALL TOKEN\n${error?.message || 'LiveKit token could not be issued.'}`);
    const room = new Room({ audioCaptureDefaults: AUDIO, publishDefaults: { audioPreset: AudioPresets.music, dtx: true, red: true } });
    this.room = room;
    InCallManager.stopRingback();
    InCallManager.stopRingtone();
    InCallManager.stop();
    await AudioSession.configureAudio({ ios: { defaultOutput: 'earpiece' } });
    await AudioSession.startAudioSession();
    await AudioSession.selectAudioOutput('default');
    room.on(RoomEvent.TrackSubscribed, (track) => { if (track.kind === Track.Kind.Video) this.set({ remoteVideoTrack: track as VideoTrack }); });
    room.on(RoomEvent.TrackUnsubscribed, (track) => { if (track.kind === Track.Kind.Video) this.set({ remoteVideoTrack: null }); });
    room.on(RoomEvent.Reconnecting, () => this.set({ status: 'reconnecting' }));
    room.on(RoomEvent.Reconnected, () => this.set({ status: 'connected' }));
    room.on(RoomEvent.Disconnected, () => void this.endCall());
    try {
      await room.connect(data.server_url, data.participant_token);
    } catch (roomError) {
      throw new Error(`CALL ROOM\n${roomError instanceof Error ? roomError.message : 'Unable to join the call room.'}`);
    }
    try {
      await this.startMicrophone(room);
      await this.waitForRemoteAudio(room);
    } catch (audioError) {
      throw new Error(`CALL AUDIO\n${audioError instanceof Error ? audioError.message : 'Unable to start call audio.'}`);
    }
    InCallManager.stopRingback();
    InCallManager.stopRingtone();
    this.set({ connectedAt: Date.now(), status: 'connected' });
    if (this.state.mediaKind === 'video') await this.toggleCamera().catch((error: unknown) => {
      this.set({ error: error instanceof Error ? error.message : 'Camera unavailable.' });
    });
  }

  async toggleMute() {
    const room = this.room;
    if (!room || this.state.status !== 'connected') return;
    const muted = !this.state.muted;
    if (muted) await room.localParticipant.setMicrophoneEnabled(false);
    else await this.startMicrophone(room);
    this.set({ muted });
  }
  async toggleSpeaker() {
    if (this.state.status !== 'connected') return;
    const speakerEnabled = !this.state.speakerEnabled;
    await AudioSession.selectAudioOutput(speakerEnabled ? 'force_speaker' : 'default');
    this.set({ speakerEnabled });
  }
  async toggleCamera() {
    if (!this.room) throw new Error('Call video is not connected.');
    const enabled = !this.state.cameraEnabled;
    if (enabled && Platform.OS === 'android' && await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA) !== PermissionsAndroid.RESULTS.GRANTED) throw new Error('Camera permission denied.');
    const publication = await this.room.localParticipant.setCameraEnabled(
      enabled,
      enabled ? { facingMode: this.state.cameraFacingMode } : undefined,
    );
    this.set({ cameraEnabled: enabled, localVideoTrack: enabled ? publication?.videoTrack ?? null : null });
  }
  async flipCamera() {
    if (!this.room || !this.state.cameraEnabled) throw new Error('Turn on video before switching cameras.');
    const publication = [...this.room.localParticipant.videoTrackPublications.values()]
      .find((candidate) => candidate.source === Track.Source.Camera);
    const track = publication?.videoTrack;
    if (!track) throw new Error('Camera track is unavailable.');
    const cameraFacingMode = this.state.cameraFacingMode === 'user' ? 'environment' : 'user';
    await track.restartTrack({ facingMode: cameraFacingMode });
    this.set({ cameraFacingMode, localVideoTrack: track });
  }
  async listMessages(): Promise<CallMessage[]> {
    const callId = this.state.callId;
    if (!callId) return [];
    return this.listMessagesForCall(callId);
  }
  async listMessagesForCall(callId: string): Promise<CallMessage[]> {
    const identity = await getLocalCallableIdentity();
    if (!identity) return [];
    const { data, error } = await phoneRpc('list_direct_call_messages', {
      p_call_id: callId,
      p_device_id: identity.deviceId,
    });
    if (error) throw new Error(error.message);
    return (data ?? []).map((message: { body: string; created_at: string; id: string; sender_device_id: string }) => ({
      body: message.body,
      createdAt: message.created_at,
      id: message.id,
      mine: message.sender_device_id === identity.deviceId,
    }));
  }
  async sendMessage(body: string) {
    const callId = this.state.callId;
    if (!callId) throw new Error('Call messaging is unavailable.');
    await this.sendMessageForCall(callId, body);
  }
  async sendMessageForCall(callId: string, body: string) {
    const identity = await getLocalCallableIdentity();
    if (!identity) throw new Error('Call messaging is unavailable.');
    const { error } = await phoneRpc('send_direct_call_message', {
      p_body: body,
      p_call_id: callId,
      p_sender_device_id: identity.deviceId,
    });
    if (error) throw new Error(error.message);
  }
  private watchCallStatus(callId: string) {
    this.stopCallChannel();
    const refreshStatus = () => {
      if (this.state.callId !== callId || this.state.status !== 'ringing') return;
      void scopedCalls()
        .eq('id', callId)
        .maybeSingle()
        .then(({ data }) => { if (data) this.handleCallStatus(callId, data as AppCall); });
    };
    this.callChannel = getSupabase()
      .channel(`call-status-${getPhoneConfiguration().appId}-${callId}`)
      .on('postgres_changes', { event: 'UPDATE', filter: `id=eq.${callId}`, schema: 'public', table: 'app_calls' }, (payload) => {
        this.handleCallStatus(callId, payload.new as AppCall);
      })
      .subscribe((status) => {
        if (status !== 'SUBSCRIBED') return;
        refreshStatus();
      });
    this.callStatusPoll = setInterval(refreshStatus, 750);
  }

  private handleCallStatus(callId: string, call: AppCall) {
    if (call.app_id !== getPhoneConfiguration().appId || this.state.callId !== callId) return;
    if (call.status === 'declined' || call.status === 'ended') {
      void this.finish();
      return;
    }
    if (call.status !== 'active' || this.state.role !== 'caller' || this.state.status !== 'ringing') return;
    const remoteLabel = this.state.remoteLabel;
    InCallManager.stopRingback();
    this.set({ status: 'connecting' });
    void this.connectSpeakRoom(callId, 'caller', remoteLabel).catch(async (error) => {
      await this.closeFailedCall(callId);
      this.set({ error: error instanceof Error ? error.message : 'The LiveKit room could not be joined.' });
    });
  }

  private async closeFailedCall(callId: string) {
    const identity = await getLocalCallableIdentity();
    const cleanup = this.finish();
    if (identity) await phoneRpc('finish_direct_app_call', { p_call_id: callId, p_device_id: identity.deviceId, p_final_status: 'ended' });
    await cleanup;
  }

  private stopIncomingChannel() { if (!this.incomingChannel) return; void getSupabase().removeChannel(this.incomingChannel); this.incomingChannel = null; }
  private async startMicrophone(room: Room) {
    const publication = await room.localParticipant.setMicrophoneEnabled(true, AUDIO);
    const microphoneTrack = publication?.audioTrack;
    if (!isLocalMicrophoneTrack(microphoneTrack)) throw new Error('Microphone track was not published.');
    await this.microphoneProcessor.attach(microphoneTrack);
  }
  private async waitForRemoteAudio(room: Room) {
    const existingAudio = [...room.remoteParticipants.values()].some((participant) =>
      [...participant.audioTrackPublications.values()].some((publication) => publication.track?.kind === Track.Kind.Audio),
    );
    if (existingAudio) return;
    await new Promise<void>((resolve, reject) => {
      const onSubscribed = (track: { kind: Track.Kind }) => {
        if (track.kind !== Track.Kind.Audio) return;
        clearTimeout(timeout);
        room.off(RoomEvent.TrackSubscribed, onSubscribed);
        resolve();
      };
      const timeout = setTimeout(() => {
        room.off(RoomEvent.TrackSubscribed, onSubscribed);
        reject(new Error('Remote audio was not received within 15 seconds.'));
      }, 15_000);
      room.on(RoomEvent.TrackSubscribed, onSubscribed);
    });
  }
  private async waitForCleanup() { if (this.cleanupPromise) await this.cleanupPromise; }
  private stopCallChannel() {
    if (this.callStatusPoll) clearInterval(this.callStatusPoll);
    this.callStatusPoll = null;
    if (!this.callChannel) return;
    void getSupabase().removeChannel(this.callChannel);
    this.callChannel = null;
  }
  private async finish() {
    if (this.cleanupPromise) return this.cleanupPromise;
    const room = this.room;
    const completedCall = this.state.callId ? {
      callId: this.state.callId,
      kind: this.state.role === 'caller' ? 'outgoing' as const : this.state.status === 'ringing' ? 'missed' as const : 'incoming' as const,
      label: this.state.remoteLabel || this.state.remotePhone || 'Call',
      phone: this.state.remotePhone,
    } : null;
    this.room = null;
    this.stopCallChannel();
    InCallManager.stopRingback();
    InCallManager.stopRingtone();
    InCallManager.stop();
    this.set({ status: 'ended' });
    let cleanup: Promise<void>;
    cleanup = (async () => {
      await this.microphoneProcessor.dispose();
      if (room) {
        room.removeAllListeners();
        await room.localParticipant.setCameraEnabled(false).catch(() => undefined);
        await room.localParticipant.setMicrophoneEnabled(false).catch(() => undefined);
        await room.disconnect().catch(() => undefined);
      }
      await AudioSession.stopAudioSession().catch(() => undefined);
      this.set(INITIAL);
      if (completedCall) {
        recordRecentCall(completedCall);
      }
    })().finally(() => { if (this.cleanupPromise === cleanup) this.cleanupPromise = null; });
    this.cleanupPromise = cleanup;
    return cleanup;
  }
}

export const CallService = new SpeakCallService();
