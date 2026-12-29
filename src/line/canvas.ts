/**
 * Size a line canvas for crisp strokes while capping the backing resolution.
 * Returns the scale factors needed to draw in CSS pixels.
 */
export function resizeLineCanvas(
  canvas: HTMLCanvasElement,
  cssW: number,
  cssH: number,
  maxWidth = 1920,
): { scaleX: number; scaleY: number } {
  const w = Math.max(1, cssW);
  const h = Math.max(1, cssH);
  const dpr = typeof window !== "undefined" && window.devicePixelRatio ? window.devicePixelRatio : 1;
  const scale = Math.min(dpr, maxWidth / w);
  const nw = Math.max(2, Math.round(w * scale));
  const nh = Math.max(2, Math.round(h * scale));
  if (canvas.width !== nw) canvas.width = nw;
  if (canvas.height !== nh) canvas.height = nh;
  return { scaleX: nw / w, scaleY: nh / h };
}
