import { AudioSession } from '@livekit/react-native';
import { AudioPresets, ConnectionError, Room, RoomEvent, Track } from 'livekit-client';
import { AppState, PermissionsAndroid, Platform } from 'react-native';
import InCallManager from 'react-native-incall-manager';

import { API_BASE_URL } from '../../config/runtime';
import { getDeviceId } from '../../services/deviceRegistration';

export type CallStatus = 'idle' | 'ringing' | 'connecting' | 'connected' | 'ended';
export type CallRole = 'caller' | 'recipient' | null;
export type CallState = {
  callId: string | null;
  error: string;
  remoteLabel: string;
  role: CallRole;
  status: CallStatus;
};

type JoinDetails = { livekitUrl?: string; roomName?: string; token?: string };
type ApiErrorPayload = { code?: string; error?: string };

export class CallError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = 'CallError';
  }
}

export function callErrorMessage(error: unknown) {
  const failure = error instanceof CallError ? error : new CallError('CALL_FAILED', 'Unable to connect.');
  return failure.message + '\nCode: ' + failure.code;
}

const INITIAL_STATE: CallState = { callId: null, error: '', remoteLabel: '', role: null, status: 'idle' };
const AUDIO_CAPTURE = { autoGainControl: true, channelCount: 1, echoCancellation: true, noiseSuppression: true } as const;
const POLL_INTERVAL_MS = 2_000;
const RING_TIMEOUT_MS = 60_000;

function stopRinging() {
  InCallManager.stopRingback();
  InCallManager.stopRingtone();
  InCallManager.stop();
}

function getJoinDetails(details: JoinDetails) {
  const url = typeof details.livekitUrl === 'string' ? details.livekitUrl.trim().replace(/^https:/i, 'wss:') : '';
  if (!url || !/^wss:\/\/[^\s/@?#]+(?:\/[^\s?#]*)?$/i.test(url)) {
    throw new CallError('CALL_ROOM_URL', 'The call server returned an invalid room address.');
  }
  const token = typeof details.token === 'string' ? details.token.trim() : '';
  const roomName = details.roomName;
  if (!roomName || !token || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) {
    throw new CallError('CALL_TOKEN_INVALID', 'The call server returned an invalid room token.');
  }
  if (typeof globalThis.atob === 'function') {
    let claims: { exp?: number; video?: { room?: string } };
    try {
      const payload = token.split('.')[1]!;
      const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
      claims = JSON.parse(globalThis.atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')));
    } catch {
      throw new CallError('CALL_TOKEN_INVALID', 'The call server returned an unreadable room token.');
    }
    if (claims?.video?.room !== roomName || !Number.isFinite(claims.exp)) {
      throw new CallError('CALL_TOKEN_INVALID', 'The call token does not match the room.');
    }
    if (claims.exp! <= Date.now() / 1000) {
      throw new CallError('CALL_TOKEN_EXPIRED', 'The call token expired. Place the call again.');
    }
  }
  return { url, token };
}

class BasicCallService {
  private state: CallState = INITIAL_STATE;
  private listeners = new Set<(state: CallState) => void>();
  private outgoingJoin: JoinDetails | null = null;
  private room: Room | null = null;
  private cleanup: Promise<void> | null = null;
  private lastIncomingCallId: string | null = null;
  private ringTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  getState() {
    return this.state;
  }

  subscribe(listener: (state: CallState) => void) {
    this.listeners.add(listener);
    listener(this.state);
    return () => { this.listeners.delete(listener); };
  }

  private setState(next: CallState) {
    this.state = next;
    for (const listener of [...this.listeners]) listener(next);
  }

  private update(patch: Partial<CallState>) {
    this.setState({ ...this.state, ...patch });
  }

  private async request<T>(path: string, body: Record<string, unknown>, stage: string): Promise<T> {
    let response: Response;
    try {
      response = await fetch(API_BASE_URL + path, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch {
      throw new CallError(stage + '_NETWORK', 'Could not reach the call server.');
    }
    const payload = (await response.json().catch(() => ({}))) as T & ApiErrorPayload;
    if (!response.ok) {
      const code = payload.code && /^[a-z0-9_]{1,60}$/i.test(payload.code) ? payload.code : 'HTTP_' + response.status;
      throw new CallError(stage + '_' + code, payload.error || 'The call server rejected the request.');
    }
    return payload;
  }

  async createCall(recipientPhoneNumber: string, remoteLabel: string) {
    if (this.state.status !== 'idle' || this.cleanup) throw new CallError('CALL_ACTIVE', 'A call is already active on this device.');
    const pending: CallState = { ...INITIAL_STATE, remoteLabel, role: 'caller', status: 'ringing' };
    this.setState(pending);
    let createdCallId: string | undefined;
    try {
      const callerDeviceId = await getDeviceId();
      if (this.state !== pending) return;
      const response = await this.request<JoinDetails & { id?: string }>('/api/v1/calls', {
        callerDeviceId,
        recipientPhoneNumber,
      }, 'CALL_START');
      if (!response.id) throw new CallError('CALL_START_ID', 'The call server did not return a call ID.');
      if (this.state !== pending) {
        await this.request('/api/v1/calls/' + encodeURIComponent(response.id) + '/end', { deviceId: callerDeviceId }, 'CALL_END').catch(() => undefined);
        return;
      }
      createdCallId = response.id;
      this.outgoingJoin = response;
      this.update({ callId: response.id });
      InCallManager.start({ media: 'audio' });
      InCallManager.startRingback('_DEFAULT_');
      this.ringTimer = setTimeout(() => {
        if (this.state.callId === response.id && this.state.status === 'ringing') {
          void this.hangup({ notifyBackend: true, error: callErrorMessage(new CallError('CALL_NO_ANSWER', 'The other phone did not answer.')) });
        }
      }, RING_TIMEOUT_MS);
    } catch (error) {
      if (this.state !== pending && (!createdCallId || this.state.callId !== createdCallId)) return;
      await this.hangup({ notifyBackend: Boolean(this.state.callId) });
      throw error;
    }
  }

  private presentIncoming(callId: string, callerPhoneNumber: string) {
    if (this.state.status !== 'idle' || this.cleanup || this.lastIncomingCallId === callId) return;
    this.lastIncomingCallId = callId;
    this.setState({ callId, error: '', remoteLabel: callerPhoneNumber, role: 'recipient', status: 'ringing' });
    InCallManager.start({ media: 'audio' });
    InCallManager.startRingtone('_DEFAULT_', 0, 'default', -1);
  }

  async acceptCall() {
    const { callId, status, role } = this.state;
    if (status !== 'ringing' || role !== 'recipient' || !callId) return;
    this.update({ status: 'connecting' });
    try {
      stopRinging();
      const recipientDeviceId = await getDeviceId();
      if (this.state.callId !== callId) return;
      const response = await this.request<JoinDetails>('/api/v1/calls/' + encodeURIComponent(callId) + '/accept', {
        deviceId: recipientDeviceId,
      }, 'CALL_ACCEPT');
      if (this.state.callId === callId) await this.connect(callId, response);
    } catch (error) {
      if (this.state.callId === callId) await this.hangup({ notifyBackend: true, error: callErrorMessage(error) });
    }
  }

  async declineCall() {
    if (this.state.status === 'ringing' && this.state.role === 'recipient') {
      await this.hangup({ notifyBackend: true, endpoint: 'decline' });
    }
  }

  async endCall() {
    if (this.state.status === 'ended') {
      this.setState(INITIAL_STATE);
    } else if (this.state.status !== 'idle') {
      await this.hangup({ notifyBackend: true });
    }
  }

  private hangup({ endpoint = 'end', notifyBackend, error = '' }: { endpoint?: 'decline' | 'end'; notifyBackend: boolean; error?: string }) {
    if (this.cleanup) return this.cleanup;
    const { callId, role, remoteLabel } = this.state;
    const room = this.room;
    this.room = null;
    this.outgoingJoin = null;
    if (this.ringTimer) clearTimeout(this.ringTimer);
    this.ringTimer = null;
    this.setState(error ? { callId: null, role, remoteLabel, status: 'ended', error } : INITIAL_STATE);

    this.cleanup = (async () => {
      try { stopRinging(); } catch { /* A native ringtone failure must not prevent hang-up. */ }
      if (room) {
        room.removeAllListeners();
        await room.disconnect().catch(() => undefined);
      }
      await AudioSession.stopAudioSession().catch(() => undefined);
      if (notifyBackend && callId) {
        const deviceId = await getDeviceId().catch(() => '');
        if (deviceId) await this.request('/api/v1/calls/' + encodeURIComponent(callId) + '/' + endpoint, { deviceId }, 'CALL_END').catch(() => undefined);
      }
    })().finally(() => { this.cleanup = null; });
    return this.cleanup;
  }

  private async connect(callId: string, details: JoinDetails) {
    const { url, token } = getJoinDetails(details);
    try {
      if (Platform.OS === 'android') {
        const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
        if (result !== PermissionsAndroid.RESULTS.GRANTED) throw new Error();
      }
    } catch {
      throw new CallError('CALL_MIC_PERMISSION', 'Allow microphone access to make calls.');
    }
    if (this.state.callId !== callId) return;

    try {
      stopRinging();
      await AudioSession.configureAudio({ ios: { defaultOutput: 'earpiece' } });
      await AudioSession.startAudioSession();
      if (Platform.OS === 'ios') await AudioSession.selectAudioOutput('default');
    } catch {
      throw new CallError('CALL_AUDIO_SESSION', 'Unable to start call audio.');
    }
    if (this.state.callId !== callId) return;

    const room = new Room({ audioCaptureDefaults: AUDIO_CAPTURE, publishDefaults: { audioPreset: AudioPresets.speech, dtx: true } });
    this.room = room;
    let mediaReady = false;
    const markConnected = () => {
      if (mediaReady && this.room === room) this.update({ status: 'connected' });
    };
    room.on(RoomEvent.ParticipantConnected, markConnected);
    room.on(RoomEvent.TrackSubscribed, (track) => {
      if (track.kind === Track.Kind.Audio) markConnected();
    });
    room.on(RoomEvent.ParticipantDisconnected, () => {
      if (mediaReady && this.room === room) void this.hangup({ notifyBackend: true });
    });
    room.on(RoomEvent.Disconnected, () => {
      if (mediaReady && this.room === room) {
        void this.hangup({ notifyBackend: true, error: callErrorMessage(new CallError('CALL_ROOM_DISCONNECTED', 'The call connection was lost.')) });
      }
    });

    try {
      await room.connect(url, token);
    } catch (error) {
      const status = error instanceof ConnectionError ? error.status : undefined;
      const reason = error instanceof ConnectionError ? error.reasonName.toUpperCase() : 'FAILED';
      const suffix = typeof status === 'number' ? String(status) : reason;
      throw new CallError('CALL_ROOM_' + suffix, 'Unable to join the call room.');
    }
    if (this.room !== room || this.state.callId !== callId) return;
    try {
      const publication = await room.localParticipant.setMicrophoneEnabled(true, AUDIO_CAPTURE);
      if (!publication) throw new Error();
    } catch {
      throw new CallError('CALL_MIC_START', 'Unable to start the microphone.');
    }
    if (this.room !== room || this.state.callId !== callId) return;
    mediaReady = true;
    if (room.remoteParticipants.size > 0) markConnected();
  }

  private async pollIncoming() {
    if (AppState.currentState !== 'active' || this.state.status !== 'idle') return;
    const deviceId = await getDeviceId();
    const response = await fetch(API_BASE_URL + '/api/v1/calls/incoming?deviceId=' + encodeURIComponent(deviceId), { cache: 'no-store' });
    if (!response.ok) return;
    const payload = (await response.json()) as { callId?: string; callerPhoneNumber?: string; incoming?: boolean };
    if (payload.incoming && payload.callId) this.presentIncoming(payload.callId, payload.callerPhoneNumber || 'Unknown caller');
  }

  private async pollStatus() {
    const { callId, status } = this.state;
    if (!callId || (status !== 'ringing' && status !== 'connecting')) return;
    const deviceId = await getDeviceId().catch(() => '');
    if (!deviceId) return;
    const response = await fetch(API_BASE_URL + '/api/v1/calls/' + encodeURIComponent(callId) + '?deviceId=' + encodeURIComponent(deviceId), { cache: 'no-store' }).catch(() => null);
    if (!response?.ok) return;
    const payload = (await response.json().catch(() => ({}))) as { call?: { status?: string } };
    if (this.state.callId !== callId) return;
    if (payload.call?.status === 'ended') {
      await this.hangup({ notifyBackend: false });
      return;
    }
    // Match the working call flow: a caller starts media only after the recipient accepts.
    if (payload.call?.status === 'connected' && this.state.role === 'caller' && this.state.status === 'ringing' && this.outgoingJoin) {
      const details = this.outgoingJoin;
      this.update({ status: 'connecting' });
      try {
        await this.connect(callId, details);
      } catch (error) {
        if (this.state.callId === callId) await this.hangup({ notifyBackend: true, error: callErrorMessage(error) });
      }
    }
  }

  startPolling() {
    this.stopPolling();
    const poll = () => {
      void this.pollIncoming().catch(() => undefined);
      void this.pollStatus().catch(() => undefined);
    };
    const appState = AppState.addEventListener('change', (state) => { if (state === 'active') poll(); });
    poll();
    this.pollTimer = setInterval(poll, POLL_INTERVAL_MS);
    return () => {
      appState.remove();
      this.stopPolling();
    };
  }

  private stopPolling() {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
  }
}

export const CallService = new BasicCallService();
