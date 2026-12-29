import { hslToRgb, type Rgb } from "../../shared/color";

/**
 * Palette derived only from the audio signal, used when album art is missing or
 * when the Art Influence slider is low. Loudness and spectral brightness move
 * the hues slowly; nothing here depends on a fixed "kick = colour" mapping.
 */
export function audioDerivedPalette(timeMs: number, centroid: number, energy: number): Rgb[] {
  const seconds = timeMs / 1000;
  const c = Math.max(0, Math.min(1, centroid));
  const e = Math.max(0, Math.min(1, energy));
  const drift = seconds * 2.4;
  const hue1 = 205 - c * 150 + drift;
  const hue2 = hue1 + 68 + e * 28;
  const hue3 = hue1 - 78;
  return [
    hslToRgb(hue1, 0.66 + 0.16 * e, 0.56 + 0.06 * e),
    hslToRgb(hue2, 0.68, 0.6),
    hslToRgb(hue3, 0.6 + 0.12 * c, 0.56),
  ];
}
