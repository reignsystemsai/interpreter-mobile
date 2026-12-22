import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { randomUUID } from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import { useEffect, useRef, useState } from 'react';
import { fetchHeluxVoice } from './helixCore';

export function useHeluxVoiceOutput() {
  const [level, setLevel] = useState(0);
  const [speaking, setSpeaking] = useState(false);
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
      previous.player.remove();
      if (previous.file.exists) previous.file.delete();
    }
  }
  useEffect(() => () => {
    sequence.current++;
    dispose();
  }, []);

  /** Speaks in Helux's one voice (Cedar). Resolves when he has finished the sentence (or was interrupted). */
  async function speak(text: string): Promise<void> {
    const ticket = ++sequence.current;
    dispose();
    setSpeaking(false);
    setLevel(0);
    const response = await fetchHeluxVoice(text);
    const audio = await response.arrayBuffer();
    if (ticket !== sequence.current) return;
    const file = new File(Paths.cache, `helux-voice-${randomUUID()}.mp3`);
    file.create();
    file.write(new Uint8Array(audio));
    let player: AudioPlayer;
    try {
      // Recording mode sends sound to the iPhone's earpiece. Playback mode uses the loudspeaker at full media volume.
      await setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'mixWithOthers', allowsRecording: false, shouldRouteThroughEarpiece: false });
      if (ticket !== sequence.current) { file.delete(); return; }
      player = createAudioPlayer(file.uri);
    } catch (error) {
      if (file.exists) file.delete();
      throw error;
    }
    current.current = { player, file };
    let lastSample = 0;
    if (player.isAudioSamplingSupported) {
      player.setAudioSamplingEnabled(true);
      player.addListener('audioSampleUpdate', ({ channels }) => {
        if (ticket !== sequence.current || Date.now() - lastSample < 40) return;
        lastSample = Date.now();
        const samples = channels[0]?.frames ?? [];
        const mean = samples.length ? samples.reduce((sum, value) => sum + value * value, 0) / samples.length : 0;
        setLevel(Math.min(1, Math.sqrt(mean) * 3));
      });
    }
    player.addListener('playbackStatusUpdate', status => {
      if (!status.didJustFinish || ticket !== sequence.current) return;
      setSpeaking(false);
      setLevel(0);
      dispose();
    });
    setSpeaking(true);
    const done = new Promise<void>(resolve => { finished.current = resolve; });
    player.volume = 1;
    player.play();
    await done;
  }
  function stop() {
    sequence.current++;
    dispose();
    setSpeaking(false);
    setLevel(0);
  }
  return { speak, stop, speaking, level };
}
