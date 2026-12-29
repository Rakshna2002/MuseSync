import { contrastRatio, hexToRgb, hslToRgb, mixRgb, rgbToHsl, toHex, type Rgb } from "../shared/color";
import { DEFAULT_LINE_ACCENT, type LineColorMode } from "../shared/types";

/** Reference dark overlay colour used for the line's contrast check. */
export const LINE_BACKGROUND: Rgb = { r: 8, g: 8, b: 13 };
export { DEFAULT_LINE_ACCENT };
export const LINE_MIN_CONTRAST = 4.5;

export interface LinePalette {
  /** Opaque core line colour after the contrast adjustment. */
  core: Rgb;
  /** Halo colour, mixed lightly with the complementary hue. */
  glow: Rgb;
  /** Secondary complementary colour for outer bloom. */
  complement: Rgb;
  /** Effective core colour as a hex string. */
  hex: string;
  /** Source colour before contrast adjustment. */
  rawHex: string;
  contrast: number;
  adjusted: boolean;
  source: LineColorMode;
}

const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** Normalise a CSS hex colour. Returns null for invalid values. */
export function normalizeHex(input: string | null | undefined): string | null {
  if (!input) return null;
  const m = HEX_RE.exec(input.trim());
  if (!m) return null;
  let h = m[1].toLowerCase();
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  return `#${h}`;
}

/**
 * Raise the lightness of a colour until it reaches the requested WCAG contrast
 * against the background, keeping hue and saturation. A colour that already
 * passes is returned unchanged. This is used for both automatic album colours
 * and manual picks, because the overlay sits over arbitrary desktop content
 * and a dark reference is the minimum legibility target.
 */
export function ensureContrast(
  color: Rgb,
  background: Rgb = LINE_BACKGROUND,
  minRatio: number = LINE_MIN_CONTRAST,
): { color: Rgb; ratio: number; adjusted: boolean } {
  const initial = contrastRatio(color, background);
  if (initial >= minRatio) {
    return { color: quantize(color), ratio: contrastRatio(quantize(color), background), adjusted: false };
  }
  const hsl = rgbToHsl(color);
  let best: Rgb | null = null;
  let bestRatio = initial;
  // Walk lightness upward in small steps, keeping hue and saturation.
  for (let l = hsl.l + 0.005; l <= 1.0001; l += 0.005) {
    const candidate = quantize(hslToRgb(hsl.h, hsl.s, Math.min(1, l)));
    const ratio = contrastRatio(candidate, background);
    if (ratio >= minRatio) {
      best = candidate;
      bestRatio = ratio;
      break;
    }
  }
  if (!best) {
    // Extremely rare: fall back to white, which always passes on the dark target.
    best = { r: 255, g: 255, b: 255 };
    bestRatio = contrastRatio(best, background);
  }
  return { color: best, ratio: bestRatio, adjusted: true };
}

function quantize(c: Rgb): Rgb {
  return {
    r: Math.max(0, Math.min(255, Math.round(c.r))),
    g: Math.max(0, Math.min(255, Math.round(c.g))),
    b: Math.max(0, Math.min(255, Math.round(c.b))),
  };
}

/**
 * Resolve the effective line palette from the album-art accent or the manual
 * colour. Auto falls back to the brand violet when the artwork accent is
 * missing or invalid. Both modes pass through the contrast adjustment.
 */
export function resolveLinePalette(
  albumAccent: string | null | undefined,
  mode: LineColorMode,
  customColor: string,
  background: Rgb = LINE_BACKGROUND,
): LinePalette {
  const source: LineColorMode = mode === "custom" ? "custom" : "auto";
  const auto = normalizeHex(albumAccent) ?? DEFAULT_LINE_ACCENT;
  const custom = normalizeHex(customColor) ?? DEFAULT_LINE_ACCENT;
  const rawHex = source === "custom" ? custom : auto;
  const raw = hexToRgb(rawHex);
  const ensured = ensureContrast(raw, background, LINE_MIN_CONTRAST);
  const hsl = rgbToHsl(ensured.color);
  // Complement keeps the same saturation and a readable lightness for a soft
  // secondary bloom. It never replaces the core album hue.
  const complement = quantize(hslToRgb(hsl.h + 180, Math.max(hsl.s, 0.34), Math.max(0.5, Math.min(0.72, hsl.l))));
  const glow = mixRgb(ensured.color, complement, 0.28);
  return {
    core: ensured.color,
    glow,
    complement,
    hex: toHex(ensured.color),
    rawHex,
    contrast: ensured.ratio,
    adjusted: ensured.adjusted,
    source,
  };
}

/** Whether a manual colour is dark enough to be adjusted for the dark overlay. */
export function contrastHint(palette: LinePalette): string {
  const ratio = `${palette.contrast.toFixed(1)}:1`;
  if (palette.adjusted) return `Brightened for visibility · contrast ${ratio}`;
  return `Meets ${LINE_MIN_CONTRAST}:1 contrast target · ${ratio}`;
}
