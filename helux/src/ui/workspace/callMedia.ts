import { CallService, TranslatorCallService, type CallState } from '@reign/phone-engine';
import { Room, RoomEvent } from 'livekit-client';
import { useEffect, useState } from 'react';
import type { Caption } from '../folder2/CallScreens';

function callRoom(state: CallState, translated: boolean) {
  if (!state.callId || state.status !== 'connected') return null;
  if (!translated) return CallService.getTranslationHandoffRoom(state.callId);
  // The bundled controller doesn't export its current room. Observe it without
  // changing track subscriptions, publishing audio, or mutating the controller.
  const room: unknown = Reflect.get(TranslatorCallService, 'room');
  return room instanceof Room && TranslatorCallService.getState().callId === state.callId ? room : null;
}

export function useCallMedia(state: CallState, translated: boolean) {
  const [level, setLevel] = useState(0);
  const [captions, setCaptions] = useState<Caption[]>([]);
  useEffect(() => {
    setLevel(0);
    setCaptions([]);
  }, [state.callId]);
  useEffect(() => {
    const room = callRoom(state, translated);
    if (!room) { setLevel(0); return; }
    const updateLevel = () => {
      const local = state.muted ? 0 : room.localParticipant.audioLevel;
      const remote = room.activeSpeakers.reduce((max, participant) =>
        participant === room.localParticipant ? max : Math.max(max, participant.audioLevel), 0);
      setLevel(Math.min(1, Math.max(local, remote) * 2));
    };
    // LiveKit supplies the native call levels. Do not open a second microphone recorder.
    const timer = setInterval(updateLevel, 50);
    const onTranscript: Parameters<typeof room.on<'transcriptionReceived'>>[1] = (segments, participant) => {
      if (!participant || !translated) return;
      const mine = participant.identity === room.localParticipant.identity;
      setCaptions(previous => {
        const next = new Map(previous.map(caption => [caption.id, caption]));
        segments.forEach(segment => {
          const id = `${participant.identity}:${segment.id}`;
          const original = next.get(id)?.original || '';
          next.set(id, { id, mine, original, translation: segment.text });
        });
        return [...next.values()].slice(-80);
      });
    };
    if (translated) room.on(RoomEvent.TranscriptionReceived, onTranscript);
    return () => {
      clearInterval(timer);
      if (translated) room.off(RoomEvent.TranscriptionReceived, onTranscript);
    };
  }, [state.callId, state.status, state.muted, translated]);
  return { level, captions };
}
