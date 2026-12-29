import { hexToRgb, hslToRgb, mixRgb, rgbToHsl, rgba, toHex, type Rgb } from "../shared/color";
import type { LineSettings, StageKind } from "../shared/types";
import { DEFAULT_LINE_ACCENT } from "../shared/types";
import { normalizeHex } from "./color";

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Accent for the fullscreen stage Line. When real cover art exists the cover
 * accent always wins, even if the desktop Line uses a custom colour. Without
 * art, the configured desktop Line colour is used instead of an invented one.
 */
export function stageAccentFor(
  artworkAvailable: boolean,
  coverAccent: string | null | undefined,
  line: Pick<LineSettings, "colorMode" | "customColor">,
  fallback: string = DEFAULT_LINE_ACCENT,
): string {
  const accent = normalizeHex(coverAccent) ?? fallback;
  if (artworkAvailable) return accent;
  if (line.colorMode === "custom") return normalizeHex(line.customColor) ?? fallback;
  return accent;
}

/** Fallback swatches derived from the configured Line colour, not from a cover. */
export function fallbackStageSwatches(accentHex: string): [string, string] {
  const base = normalizeHex(accentHex) ?? DEFAULT_LINE_ACCENT;
  const hsl = rgbToHsl(hexToRgb(base));
  if (hsl.s < 0.14) {
    const l = hsl.l;
    const a = toHex(hslToRgb(0, 0, clamp(0.32 + l * 0.28, 0.38, 0.58)));
    const b = toHex(hslToRgb(0, 0, clamp(0.26 + l * 0.22, 0.3, 0.48)));
    return [a, b];
  }
  const a = toHex(hslToRgb(hsl.h, clamp(hsl.s, 0.45, 0.92), clamp(hsl.l + 0.08, 0.42, 0.72)));
  const b = toHex(hslToRgb(hsl.h + 32, clamp(hsl.s * 0.84, 0.35, 0.85), clamp(hsl.l * 0.86 + 0.04, 0.3, 0.62)));
  return [a, b];
}

/**
 * The two source swatches for the stage: real cover swatches when available,
 * otherwise an honest fallback derived from the configured Line colour.
 */
export function stageSwatchesFor(
  artworkAvailable: boolean,
  coverSwatches: string[] | null | undefined,
  fallbackAccent: string,
): { swatches: [string, string]; fromCover: boolean } {
  const valid = (coverSwatches ?? []).map((c) => normalizeHex(c)).filter((c): c is string => !!c);
  if (artworkAvailable && valid.length >= 2) {
    return { swatches: [valid[0], valid[1]], fromCover: true };
  }
  return { swatches: fallbackStageSwatches(fallbackAccent), fromCover: false };
}

/**
 * Turn one cover swatch into a deep, saturated field colour. White text stays
 * readable on the result, while the source hue or neutral character is kept.
 */
export function normalizeStageSwatch(hex: string, role: "primary" | "secondary" = "primary"): Rgb {
  const rgb = hexToRgb(normalizeHex(hex) ?? "#7c5cff");
  const hsl = rgbToHsl(rgb);
  if (hsl.s < 0.14) {
    // Monochrome cover: a visible grey field, never a brand colour.
    const base = clamp(0.14 + hsl.l * 0.28, 0.24, 0.38);
    const light = role === "primary" ? base : base * 0.78;
    return hslToRgb(0, 0, light);
  }
  // Deep enough that white text keeps at least a 4.5:1 contrast ratio.
  const light = clamp(0.08 + hsl.l * 0.36, 0.17, 0.29);
  const sat = clamp(0.1 + hsl.s * 0.9, 0.48, 0.86);
  if (role === "primary") return hslToRgb(hsl.h, sat, light);
  return hslToRgb(hsl.h, sat * 0.94, light * 0.82);
}

const backgroundCache = new Map<string, string>();

/**
 * Build the cached Colour Stage background. The cache key uses the stage kind,
 * viewport size and source swatches, so gradients are only rebuilt when the
 * cover, settings or display size change.
 */
export function buildStageBackgroundCss(
  kind: StageKind,
  artworkAvailable: boolean,
  coverSwatches: string[] | null | undefined,
  fallbackAccent: string,
  width: number,
  height: number,
): string {
  if (kind === "black") return "#000000";
  const { swatches } = stageSwatchesFor(artworkAvailable, coverSwatches, fallbackAccent);
  const key = `colour|${Math.round(width)}x${Math.round(height)}|${swatches[0]}|${swatches[1]}`;
  const cached = backgroundCache.get(key);
  if (cached) return cached;

  const primary = normalizeStageSwatch(swatches[0], "primary");
  const secondary = normalizeStageSwatch(swatches[1], "secondary");
  const deep = mixRgb(primary, { r: 0, g: 0, b: 0 }, 0.42);
  const deepest = mixRgb(secondary, { r: 0, g: 0, b: 0 }, 0.52);
  const p = toHex(primary);
  const s = toHex(secondary);
  const css = [
    `radial-gradient(ellipse 78% 74% at 15% 17%, ${rgba(primary, 0.98)} 0%, ${rgba(primary, 0.6)} 34%, ${rgba(primary, 0)} 68%)`,
    `radial-gradient(ellipse 72% 76% at 86% 80%, ${rgba(secondary, 0.96)} 0%, ${rgba(secondary, 0.55)} 38%, ${rgba(secondary, 0)} 70%)`,
    `linear-gradient(132deg, ${toHex(deep)} 0%, ${p} 44%, ${s} 76%, ${toHex(deepest)} 100%)`,
  ].join(", ");
  backgroundCache.set(key, css);
  return css;
}

/** Artwork card size: up to 55% of height, 600 px, and 39% of width. */
export function stageArtSize(width: number, height: number): number {
  const available = Math.max(140, height - 190);
  return Math.round(Math.max(96, Math.min(height * 0.55, 600, width * 0.39, available)));
}

export interface StageLayout {
  artSize: number;
  edgeInset: number;
  metaWidth: number;
}

/** Layout values keeping metadata clear of the edge ribbon and centred artwork. */
export function stageLayout(width: number, height: number, line: Pick<LineSettings, "thickness" | "glowRadius">): StageLayout {
  const artSize = stageArtSize(width, height);
  const edgeInset = Math.round(Math.max(54, 30 + line.thickness * 5 + Math.min(line.glowRadius, 48) * 0.7));
  const sideSpace = (width - artSize) / 2 - edgeInset - 16;
  const metaWidth = Math.round(Math.max(120, Math.min(480, sideSpace)));
  return { artSize, edgeInset, metaWidth };
}

/** Exposed for tests. */
export function clearStageBackgroundCache(): void {
  backgroundCache.clear();
}
