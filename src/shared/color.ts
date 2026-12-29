export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export function hexToRgb(hex: string): Rgb {
  let h = (hex || "#ffffff").trim().replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h.slice(0, 6), 16);
  if (Number.isNaN(n)) return { r: 255, g: 255, b: 255 };
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function rgba(c: Rgb, a: number): string {
  const alpha = Math.max(0, Math.min(1, a));
  return `rgba(${c.r | 0}, ${c.g | 0}, ${c.b | 0}, ${alpha.toFixed(3)})`;
}

export function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = Math.max(0, Math.min(1, t));
  return { r: a.r + (b.r - a.r) * k, g: a.g + (b.g - a.g) * k, b: a.b + (b.b - a.b) * k };
}

export function toHex(c: Rgb): string {
  const h = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

/** Sample a palette (1..3 colours) at position t in 0..1. */
export function samplePalette(palette: Rgb[], t: number): Rgb {
  if (palette.length === 0) return { r: 255, g: 255, b: 255 };
  if (palette.length === 1) return palette[0];
  const k = Math.max(0, Math.min(1, t)) * (palette.length - 1);
  const i = Math.min(palette.length - 2, Math.floor(k));
  return mixRgb(palette[i], palette[i + 1], k - i);
}

/** Convert HSL (hue 0..360, saturation/lightness 0..1) to RGB. */
export function hslToRgb(h: number, s: number, l: number): Rgb {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(1, s));
  const light = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = light - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
}

/** Convert RGB to HSL (hue 0..360, saturation/lightness 0..1). */
export function rgbToHsl(c: Rgb): { h: number; s: number; l: number } {
  const r = Math.max(0, Math.min(255, c.r)) / 255;
  const g = Math.max(0, Math.min(255, c.g)) / 255;
  const b = Math.max(0, Math.min(255, c.b)) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  let h = 0;
  if (d > 1e-6) {
    if (max === r) h = 60 * (((g - b) / d) % 6);
    else if (max === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
  }
  if (h < 0) h += 360;
  const s = d <= 1e-6 ? 0 : d / (1 - Math.abs(2 * l - 1));
  return { h, s: Math.max(0, Math.min(1, s)), l };
}

/**
 * Blend two palettes at matching positions in HSL, so mixing a red cover with
 * a blue audio tone gives a vivid colour instead of muddy grey. influence
 * 0 = second palette (audio/semantic), influence 1 = first palette (artwork).
 */
export function blendPalettes(primary: Rgb[], secondary: Rgb[], influence: number): Rgb[] {
  const w = Math.max(0, Math.min(1, influence));
  if (w >= 1) return [0, 0.5, 1].map((t) => samplePalette(primary, t));
  if (w <= 0) return [0, 0.5, 1].map((t) => samplePalette(secondary, t));
  // Ease the hue so the upper half of the slider feels mostly like the cover
  // with audio colour variation, while the lower half follows the audio.
  const hueWeight = Math.pow(w, 0.55);
  return [0, 0.5, 1].map((t) => {
    const a = rgbToHsl(samplePalette(primary, t));
    const b = rgbToHsl(samplePalette(secondary, t));
    // Interpolate along the shortest path around the hue circle.
    const delta = ((((b.h - a.h) % 360) + 540) % 360) - 180;
    return hslToRgb(a.h + delta * (1 - hueWeight), a.s + (b.s - a.s) * (1 - w), a.l + (b.l - a.l) * (1 - w));
  });
}

function channelLuminance(v: number): number {
  const c = Math.max(0, Math.min(255, v)) / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** WCAG relative luminance of an RGB colour. */
export function relativeLuminance(c: Rgb): number {
  return 0.2126 * channelLuminance(c.r) + 0.7152 * channelLuminance(c.g) + 0.0722 * channelLuminance(c.b);
}

/** WCAG contrast ratio between two opaque RGB colours (1..21). */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}
