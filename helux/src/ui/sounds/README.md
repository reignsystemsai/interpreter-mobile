# Helux sounds

These are the sound effects from Doug's Lifestyle 6 / Level 10 site. On the site they are generated live with Web Audio. Here they are rendered to WAV files so the app can play them with the same sound.

| File | What it is | When Helux plays it |
|---|---|---|
| `helux-swoosh.wav` | 2.6-second galactic swoosh: a falling filtered rush with a deep tone and an echo tail | **When the app opens**, as Helux appears on Screen 1. Play it once per cold launch, not on every screen change. |
| `helux-agents-report.wav` | Three quick, bright hits (about 0.4 s) | When Doug says "agents report" (or opens the Calls / Texts / Email screen by voice), just before Helux answers. |

## How to play it

Use `expo-audio` (or `expo-av` on older SDKs). Load the sound once and play it when the screen mounts:

```tsx
import { useAudioPlayer } from 'expo-audio';
const swoosh = useAudioPlayer(require('./sounds/helux-swoosh.wav'));
useEffect(() => { swoosh.play(); }, []);
```

- Respect the phone's silent switch. Don't force playback through silent mode.
- Keep the volume as is. The files are normalized, so don't boost them.
- Don't loop either sound.
