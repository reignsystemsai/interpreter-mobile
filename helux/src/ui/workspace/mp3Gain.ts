/** The iPhone turns other sound down while its microphone is open. This turns his voice up by the same kind of step (1.5 dB each) inside the
 *  MP3 itself: only the loudness number of each frame changes, so there is no re-encoding and no wait. */
export function louder(audio: Uint8Array, steps: number): Uint8Array {
  const out = audio.slice();
  let at = 0;
  if (out[0] === 0x49 && out[1] === 0x44 && out[2] === 0x33) at = 10 + ((out[6]! & 127) << 21 | (out[7]! & 127) << 14 | (out[8]! & 127) << 7 | (out[9]! & 127));
  const RATE1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], RATE2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
  while (at + 40 < out.length) {
    const b1 = out[at + 1]!, b2 = out[at + 2]!, version = b1 >> 3 & 3, rate = b2 >> 4, hz = b2 >> 2 & 3;
    if (out[at] !== 0xff || (b1 & 0xe0) !== 0xe0 || (b1 & 6) !== 2 || version === 1 || rate === 0 || rate === 15 || hz === 3) { at++; continue; }
    const one = version === 3, mono = (out[at + 3]! >> 6) === 3, channels = mono ? 1 : 2;
    const sampleRate = [44100, 48000, 32000][hz]! / (one ? 1 : version === 2 ? 2 : 4);
    const size = Math.floor((one ? 144000 : 72000) * (one ? RATE1 : RATE2)[rate]! / sampleRate) + (b2 >> 1 & 1);
    if (b1 & 1) { // no checksum to keep in step
      const first = (at + 4) * 8 + (one ? (mono ? 18 : 20) : mono ? 9 : 10);
      for (let part = 0; part < (one ? 2 : 1) * channels; part++) {
        const bit = first + part * (one ? 59 : 63) + 21, byte = bit >> 3, shift = 8 - (bit & 7);
        const pair = out[byte]! << 8 | out[byte + 1]!, gain = pair >> shift & 255;
        if (!gain) continue;
        const next = pair & ~(255 << shift) | Math.min(255, gain + steps) << shift;
        out[byte] = next >> 8 & 255; out[byte + 1] = next & 255;
      }
    }
    at += size;
  }
  return out;
}
