import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { randomUUID } from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import { useEffect, useRef, useState } from 'react';
import { louder } from './mp3Gain';
import { earsClosed, freshSound, hearingThrough, hearsThrough } from '../voice/WakeName';
import { debugLog } from '../voice/debugLog';
import { fetchHeluxVoice } from './helixCore';

/** 1.5 dB each. */
const LIFT = 4;

/** A phone call, Siri or another app can hold the iPhone's sound for a moment. Wait for it instead of failing. */
async function loudspeaker(wanted: () => boolean) {
  for (let attempt = 0; ; attempt++) {
    await earsClosed();
    try { await setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'mixWithOthers', allowsRecording: false, shouldRouteThroughEarpiece: false }); return; }
    catch (problem) { if (attempt >= 7 || !wanted()) throw problem; await new Promise(resolve => setTimeout(resolve, 700)); }
  }
}

export function useHeluxVoiceOutput() {
  const [level, setLevel] = useState(0);
  const [speaking, setSpeaking] = useState(false);
  const [preparing, setPreparing] = useState(false); // his next line is on its way
  const current = useRef<{ player: AudioPlayer; file: File }>(undefined);
  const sequence = useRef(0);
  const finished = useRef<() => void>(undefined);

  function dispose() {
    const done = finished.current;
    finished.current = undefined;
    done?.();
    const previous = current.current;
    current.current = undefined;
    if (previous) {
      // remove() alone lets the sentence already playing run on to its end. Silence it first, this instant.
      try { previous.player.volume = 0; previous.player.pause(); } catch { /* already finished */ }
      previous.player.remove();
      if (previous.file.exists) previous.file.delete();
    }
  }
  useEffect(() => () => {
    sequence.current++;
    dispose();
  }, []);

  /** Plays one piece of his voice to the end. */
  async function playClip(ticket: number, audio: Uint8Array, last: () => boolean): Promise<void> {
    if (ticket !== sequence.current || !audio.length) return;
    const file = new File(Paths.cache, `helux-voice-${randomUUID()}.mp3`);
    file.create();
    // With the microphone open the iPhone plays him softer, so that piece is made louder to match.
    const through = hearingThrough();
    file.write(through ? louder(audio, LIFT) : audio);
    const player = createAudioPlayer(file.uri, { keepAudioSessionActive: true }); // closing the sound after a piece, or after a stop, would close the microphone too
    current.current = { player, file };
    let lastSample = 0;
    if (player.isAudioSamplingSupported) {
      try { player.setAudioSamplingEnabled(true); } catch { /* only moves the rings */ }
      player.addListener('audioSampleUpdate', ({ channels }) => {
        if (ticket !== sequence.current || Date.now() - lastSample < 40) return;
        lastSample = Date.now();
        const samples = channels[0]?.frames ?? [];
        const mean = samples.length ? samples.reduce((sum, value) => sum + value * value, 0) / samples.length : 0;
        setLevel(Math.min(1, Math.sqrt(mean) * 3));
      });
    }
    player.addListener('playbackStatusUpdate', status => {
      // "Finished" comes while the last of the sound is still leaving the speaker. Let it out before closing the clip.
      if (status.didJustFinish && ticket === sequence.current) setTimeout(() => { if (ticket === sequence.current && current.current?.player === player) dispose(); }, last() ? 220 : 0);
    });
    const done = new Promise<void>(resolve => { finished.current = resolve; });
    player.volume = 1;
    try { player.play(); }
    catch (problem) {
      // His voice used to die here in the middle of an answer. Clear the jam and carry on with the same words.
      debugLog('voice.jam', { message: String(problem).slice(0, 120) });
      await freshSound();
      if (ticket !== sequence.current) return;
      try { player.play(); } catch { dispose(); return; }
    }
    await done;
  }

  /** Opens his mouth: pieces are queued as they arrive and play back to back. Anything newer silences it. */
  function talk() {
    const ticket = ++sequence.current;
    dispose();
    setPreparing(false);
    setSpeaking(false);
    setLevel(0);
    let queue: Promise<void> | undefined, waiting = 0;
    return {
      add(audio: Uint8Array) {
        waiting++;
        queue = (queue ?? (async () => {
          if (ticket !== sequence.current) return;
          // You can talk over him when the microphone opened before his first word. It already uses the loudspeaker: leave the sound alone.
          setSpeaking(true);
          await new Promise(resolve => setTimeout(resolve, 30));
          if (await hearsThrough()) return;
          if (ticket !== sequence.current) return;
          // Recording mode sends sound to the iPhone's earpiece. Playback mode uses the loudspeaker at full media volume.
          await loudspeaker(() => ticket === sequence.current);
        })()).then(() => { waiting--; return playClip(ticket, audio, () => waiting === 0); });
      },
      async end() {
        try { await queue; } finally { if (ticket === sequence.current) { setSpeaking(false); setLevel(0); } }
      },
    };
  }

  /** Speaks a finished line in Helux's one voice (Cedar). Resolves when he has finished it (or was interrupted). */
  async function speak(text: string): Promise<void> {
    const mouth = talk();
    const ticket = sequence.current;
    setPreparing(true);
    try {
      const response = await fetchHeluxVoice(text);
      const audio = new Uint8Array(await response.arrayBuffer());
      if (ticket !== sequence.current) return;
      mouth.add(audio);
    } finally { if (ticket === sequence.current) setPreparing(false); }
    await mouth.end();
  }
  function stop() {
    sequence.current++;
    dispose();
    setPreparing(false);
    setSpeaking(false);
    setLevel(0);
  }
  return { speak, talk, stop, speaking, preparing, level };
}
