import { renderPortraitWindow } from "./filters";
export type Point = { x: number; y: number };
export function drawPortraitDemo(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  image: HTMLImageElement,
  opts: {
    palette: string;
    density: number;
    motion: boolean;
    time: number;
    clarity: number;
    frame: Point;
    dragging: boolean;
  }
) {
  const iw = image.naturalWidth,
    ih = image.naturalHeight;
  if (!iw || !ih) return;
  const scale = Math.max(w / iw, h / ih),
    dw = iw * scale,
    dh = ih * scale;
  ctx.drawImage(image, (w - dw) / 2, (h - dh) / 2, dw, dh);
  const halfW = Math.min(0.31, (h * 0.48) / w),
    halfH = 0.29,
    x = opts.frame.x,
    y = opts.frame.y;
  const polygon = [
    { x: x - halfW, y: y - halfH },
    { x: x + halfW, y: y - halfH },
    { x: x + halfW, y: y + halfH },
    { x: x - halfW, y: y + halfH },
  ];
  renderPortraitWindow(
    ctx,
    w,
    h,
    { image, width: iw, height: ih, mirror: false },
    polygon,
    opts
  );
  const x0 = (x - halfW) * w,
    y0 = (y - halfH) * h,
    ww = halfW * w * 2,
    hh = halfH * h * 2;
  ctx.save();
  ctx.strokeStyle = "rgba(255,255,255,.52)";
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 5]);
  ctx.strokeRect(x0, y0, ww, hh);
  ctx.setLineDash([]);
  ctx.strokeStyle = "#fff6d5";
  ctx.lineWidth = 2;
  for (const [px, py, sx, sy] of [
    [x0, y0, 1, 1],
    [x0 + ww, y0, -1, 1],
    [x0, y0 + hh, 1, -1],
    [x0 + ww, y0 + hh, -1, -1],
  ]) {
    ctx.beginPath();
    ctx.moveTo(px + sx * 10, py);
    ctx.lineTo(px, py);
    ctx.lineTo(px, py + sy * 10);
    ctx.stroke();
  }
  ctx.restore();
}
