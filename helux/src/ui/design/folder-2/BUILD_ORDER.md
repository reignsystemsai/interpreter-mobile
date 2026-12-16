# HELUX UI — Folder 2 (7 screens)

Design references for the second set of Helux screens. Folder 1 (the first 11 screens) is already built. Build these 7 to match.

## What's in this folder

| File | Screen |
|---|---|
| `Incoming.dc.html` | Incoming call |
| `InCall.dc.html` | In call — voice |
| `InCallVideo.dc.html` | In call — video |
| `Translator.dc.html` | Translator live captions |
| `Recents.dc.html` | Recents |
| `Keypad.dc.html` | Keypad |
| `Settings.dc.html` | Settings |
| `assets/helux-orb-v3.js` | The galactic H orb (three.js r128). `HelixOrb.mount(canvas, opts)` → `{ setMode('home'|'top'), setTalking(bool), destroy() }`. Opts used here: `orb, big, topPx, label, fontPx, square, color, talking, intro`. |
| `assets/blue-orb-tile.png` | The blue galaxy texture used on every round button tile (rotates slowly, brightness breathes). |

The `.dc.html` files are design mockups (390×844). Read them for exact layout, sizes, colors, spacing and copy. `/_blob/...` paths in them point to the files in `assets/` (`87a98d…` = `blue-orb-tile.png`, `780e55…` = `helux-orb-v3.js`, `f6dc4f…` = three.js r128). Rebuild them as React Native screens; don't ship the HTML.

## Rules

- Work on a new branch → PR → merge into `helux/app-review`.
- Approval cards in English. Don't request approvals Reign would have to deny, and don't re-ask anything he already denied.
- Never print secrets.
- Don't touch the engine tarball or any other app.

## Shared look (same as Folder 1)

- Black background with the galactic star field.
- Blue `#2F6BFF` is the main color; red `#D22630` only for end and decline.
- Space Grotesk for titles, Inter for body. Glass cards with no borders.
- Main buttons: floating round tiles with the blue galaxy texture. End and decline: red glowing circles.
- White floating "+" with no circle, bottom center, on Recents.
- Live voice bar (blue waveform, no border) at the top of Recents, Keypad and Settings.
- Engine hooks: `usePhoneCalls`, `CallService`, `TranslatorCallService`, `useKeypad`, `useContacts`. No incoming-push or Android lock-screen buttons anywhere (that belongs to a different app).

## Screens

1. **Incoming call**
   - Blue H orb at the top, with talking rings.
   - "INCOMING CALL" label, the caller's name large, their number and an "Encrypted" pill.
   - Glass pills for "Message" and "Remind me".
   - Red Decline on the left; blue galaxy Answer with a pulsing ring on the right.
   - Voice: "answer" or "decline".
2. **In call (voice)**
   - Smaller H orb at the top, with rings reacting to the voice.
   - Name, live timer and "Encrypted" pill.
   - 3×2 grid of floating galaxy buttons: Mute, Speaker, Video, Text, Add call, Translate.
   - Red End button bottom center, in place of the "+".
3. **In call (video)**
   - The caller's video fills the screen; your camera shows in a small rounded window top right.
   - Top left: glass tag with name, timer and "Encrypted".
   - Bottom glass bar: Flip, Mute, red End (center), Camera off, Translate.
4. **Translator live captions**
   - Small H orb at the top.
   - The contact's name with the timer, and a tappable glass pill "English ⇄ Español" to swap languages.
   - Caption bubbles: theirs on the left (glass), yours on the right (blue tint).
   - Each bubble: translation large and white, original small, gray and italic underneath.
   - Three dots while translating.
   - Bottom: Mute, red End, Speaker.
5. **Recents**
   - Voice bar, then a "RECENTS" label.
   - Filter pills: All · Missed · Encrypted · Translator.
   - Each row:
     - name (red if missed);
     - in/out/missed arrow;
     - call type and length · time;
     - optional one-line Helux summary in blue;
     - galaxy phone tile on the right to call back.
6. **Keypad**
   - Voice bar, then the number large with "Add to contacts" underneath.
   - 12 round borderless glass keys showing digit + letters.
   - Large blue galaxy call button, with delete to its right.
7. **Settings**
   - Voice bar, then a "SETTINGS" label.
   - Profile card: galaxy avatar, preferred name and number, and "Helux calls you '[preferred name]'".
   - **Look & feel:** color swap (blue/red swatches), Opening sound switch, Haptics switch.
   - **Helux:** Voice (Cedar), What Helux remembers, Voice commands tutorial.
   - **Calls:** Encrypted by default, Translator language, Notifications.
   - Red Sign out button.

## Done when

- All 7 screens are reachable in the app and wired to the engine hooks above.
- The color swap in Settings changes all 18 screens (Folder 1 + Folder 2).
- The PR is merged into `helux/app-review`.
