/**
 * Cross-WebKit Canvas & ResizeObserver helpers so older macOS Catalina WKWebView
 * builds (Safari 13.0-15.6) render scrubbers, spectrum bars, and carousels cleanly.
 */

export function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
): void {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  const maybeRoundRect = (
    ctx as CanvasRenderingContext2D & {
      roundRect?: (x: number, y: number, w: number, h: number, r: number) => void;
    }
  ).roundRect;
  if (typeof maybeRoundRect === "function") {
    maybeRoundRect.call(ctx, x, y, w, h, r);
    return;
  }

  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function observeElementResize(
  el: Element,
  onResize: (width: number, height: number) => void
): () => void {
  if (typeof ResizeObserver !== "undefined") {
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        onResize(entry.contentRect.width, entry.contentRect.height);
      } else {
        onResize(el.clientWidth, el.clientHeight);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }

  const onWinResize = () => onResize(el.clientWidth, el.clientHeight);
  window.addEventListener("resize", onWinResize, { passive: true });
  return () => window.removeEventListener("resize", onWinResize);
}
