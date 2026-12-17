import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import * as Haptics from 'expo-haptics';

/**
 * The HELUX entrance: the website's opening swoosh + a short haptic shake, timed with the orb's intro grow
 * (<HeluxOrb intro />, 1.8 s). Call it once when the app opens (and on sign-up screen 1).
 * Plays even when the iPhone's silent switch is on, so the entrance is always heard.
 */
export async function playOpening(sound = true, shake = true) {
  if (sound) try {
    await setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'mixWithOthers', allowsRecording: true });
    const player = createAudioPlayer(require('../sounds/helux-swoosh.wav'));
    player.volume = 1;
    player.play();
    setTimeout(() => player.remove(), 4000);
  } catch {}
  if (shake) try {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    setTimeout(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}), 140);
    setTimeout(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}), 300);
  } catch {}
}

/** The agents-report drum, for when Helux reports what the agents (calls / texts / email) did. */
export async function playAgentsReport() {
  try {
    await setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'mixWithOthers', allowsRecording: true });
    const player = createAudioPlayer(require('../sounds/helux-agents-report.wav'));
    player.play();
    setTimeout(() => player.remove(), 3000);
  } catch {}
}
