# HELUX orb — live, not a picture

Helux is the **same moving, living orb as the Lifestyle 6 Level 10 website**: a real-time 3D render with
- a galaxy, stars and nebula drifting behind;
- a shimmering, breathing core;
- spinning rings and orbiting sparks;
- the sunk-in H / HELUX.

It must move on every screen. **Never use a PNG/WebP/JPG of the orb.** The old `src/ui/signup/assets/orb-*.webp` images are retired: delete them and their `Image` usage.

## Files

| File | What it is |
|---|---|
| `HeluxOrb.tsx` | The component. Renders the live orb full-screen behind the screen. |
| `orbHtml.ts` | GENERATED page the component loads: three.js r128 + `helux-orb.js` + Space Grotesk 700. Works offline. |
| `helux-orb.js` | Orb source (same code as the website orb, plus `setLevel` so the rings follow the voice). |
| `playOpening.ts` | Opening swoosh + haptic shake (and the agents-report drum). |

## Install (needs a NEW EAS dev/preview build — an OTA update can't add these)

```
npx expo install react-native-webview expo-audio expo-haptics
```

## How to use on every screen

The orb is the **first child** of the screen root, full screen. Everything else is drawn on top.

```tsx
<View style={{ flex: 1, backgroundColor: '#000' }}>
  <HeluxOrb big={1.8} label="H" fontPx={560} square color={color} />
  {/* screen content on top */}
</View>
```

`color` comes from the user's setting: `#2F6BFF` for blue or `#D22630` for red. Changing it remounts the orb in the new color.

## Exact settings per screen (match the canvas)

| Screen | Props |
|---|---|
| Main / home | `big={1.8} label="H" fontPx={560} square intro` (blue). Red version: `big={1.8}`, label HELUX. |
| Helux talking | `big={1.8} label="H" fontPx={560} square talking level={voiceLevel}` |
| Calls · Texts · Email (Agents) | `orb={false}` (galaxy only) |
| Contacts | `orb={false}` |
| Sign up 1 — phone | `big={3.3} mode="top" topPx={240} label="HELUX" fontPx={205} intro` + `playOpening()` on mount |
| Sign up 2 — code | `big={3.3} mode="top" topPx={240} label="HELUX" fontPx={205}` |
| Sign up 3 — name (voice) | `big={2.1} label="HELUX" fontPx={205} talking level={voiceLevel}` |
| Incoming call | `big={2.6} mode="top" topPx={230} label="H" fontPx={560} square talking intro` |
| In call — voice | `big={2.2} mode="top" topPx={200} label="H" fontPx={560} square talking level={voiceLevel}` |
| In call — video | `orb={false}` under the video |
| Translator captions | `big={1.5} mode="top" topPx={120} label="H" fontPx={560} square talking level={voiceLevel}` |
| Recents / Keypad / Settings | `orb={false}` |

- **`level`**: the live mic level (0–1) while the user speaks, and Helux's output level while Helux speaks. Update it ~15–30×/sec. The rings then speed up and slow down with the voice rhythm.
- **`mode`**: switching `'home'` ↔ `'top'` animates the orb smoothly.

## Opening sound + feel

Call `playOpening()` once when the app opens (home screen first mount). Call it again on Sign up 1. In both places the orb must have `intro`, so Helux grows from small to big in 1.8 s together with the swoosh and the shake.

It plays even with the iPhone silent switch on. (This replaces the earlier "respect the silent switch" note in `../sounds/README.md`.)

## Check before calling it done

Test on a real iPhone, not only the simulator:
- The orb visibly moves: the core shimmers, the rings spin and the galaxy drifts.
- The swoosh plays and the phone buzzes on open.
- The rings speed up when you talk.
