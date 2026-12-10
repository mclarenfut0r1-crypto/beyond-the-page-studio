type Point = { x: number; y: number };
export type PortraitSource = {
  image: CanvasImageSource;
  width: number;
  height: number;
  mirror: boolean;
};
export type PortraitOptions = {
  palette: string;
  density: number;
  motion: boolean;
  time: number;
  clarity?: number;
};
type BufferCanvas = HTMLCanvasElement | OffscreenCanvas;
type BufferContext =
  | CanvasRenderingContext2D
  | OffscreenCanvasRenderingContext2D;
type Buffers = {
  sample: BufferCanvas;
  sampleCtx: BufferContext;
  mask: BufferCanvas;
  maskCtx: BufferContext;
  pixels?: Uint8ClampedArray;
  luma: Float32Array;
  histogram: Uint32Array;
  raster?: ImageData;
  sampleKey: string;
  image?: CanvasImageSource;
  maskKey: string;
  low: number;
  range: number;
};
const buffers = new WeakMap<CanvasRenderingContext2D, Buffers>();
const clamp = (n: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n));
const finite = (n: number | undefined, fallback: number) =>
  Number.isFinite(n) ? n! : fallback;
const rgb = (r: number, g: number, b: number) =>
  `rgb(${Math.round(clamp(r, 0, 255))},${Math.round(clamp(g, 0, 255))},${Math.round(clamp(b, 0, 255))})`;
const hash = (x: number, y: number) =>
  (Math.imul(x + 1, 73856093) ^ Math.imul(y + 1, 19349663)) >>> 0;

function makeCanvas(): BufferCanvas {
  return typeof OffscreenCanvas !== "undefined"
    ? new OffscreenCanvas(1, 1)
    : document.createElement("canvas");
}
function getBuffers(ctx: CanvasRenderingContext2D): Buffers | undefined {
  let b = buffers.get(ctx);
  if (b) return b;
  const sample = makeCanvas(),
    mask = makeCanvas();
  const sampleCtx = sample.getContext("2d", {
    willReadFrequently: true,
  }) as BufferContext | null;
  const maskCtx = mask.getContext("2d") as BufferContext | null;
  if (!sampleCtx || !maskCtx) return;
  b = {
    sample,
    sampleCtx,
    mask,
    maskCtx,
    luma: new Float32Array(0),
    histogram: new Uint32Array(256),
    sampleKey: "",
    maskKey: "",
    low: 0,
    range: 1,
  };
  buffers.set(ctx, b);
  return b;
}

/** Cover-centered drawing in display coordinates, including the caller's mirror. */
function drawSource(
  ctx: BufferContext,
  w: number,
  h: number,
  source: PortraitSource
) {
  const scale = Math.max(w / source.width, h / source.height);
  const dw = source.width * scale,
    dh = source.height * scale;
  ctx.save();
  try {
    if (source.mirror) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(source.image, (w - dw) / 2, (h - dh) / 2, dw, dh);
  } finally {
    ctx.restore();
  }
}

// Image/bitmap sources are immutable between loads; videos are keyed by frame
// time, while canvases and VideoFrames are sampled on every call. No DOM work
// occurs on import and no asynchronous work is started by this module.
function frameKey(image: CanvasImageSource): string | undefined {
  const item = image as unknown as {
    currentTime?: number;
    videoWidth?: number;
    tagName?: string;
    currentSrc?: string;
    src?: string;
    complete?: boolean;
    close?: unknown;
    timestamp?: number;
  };
  if (typeof item.videoWidth === "number") return `video:${item.currentTime}`;
  if (item.tagName?.toLowerCase() === "img")
    return `image:${item.currentSrc || item.src}:${item.complete}`;
  if (typeof ImageBitmap !== "undefined" && image instanceof ImageBitmap)
    return "bitmap";
  return undefined;
}

function sampleSource(
  b: Buffers,
  source: PortraitSource,
  w: number,
  h: number,
  sw: number,
  sh: number
): boolean {
  const frame = frameKey(source.image);
  const key = `${w}:${h}:${sw}:${sh}:${source.width}:${source.height}:${source.mirror}:${frame}`;
  if (
    frame !== undefined &&
    b.image === source.image &&
    b.sampleKey === key &&
    b.pixels
  )
    return true;
  if (b.sample.width !== sw || b.sample.height !== sh) {
    b.sample.width = sw;
    b.sample.height = sh;
    b.luma = new Float32Array(sw * sh);
  }
  const ctx = b.sampleCtx;
  ctx.save();
  try {
    ctx.clearRect(0, 0, sw, sh);
    ctx.scale(sw / w, sh / h);
    drawSource(ctx, w, h, source);
  } finally {
    ctx.restore();
  }
  try {
    b.pixels = ctx.getImageData(0, 0, sw, sh).data;
  } catch {
    b.sampleKey = "";
    b.pixels = undefined;
    return false;
  } // CORS-tainted/unready source: keep original.
  const histogram = b.histogram;
  histogram.fill(0);
  for (let i = 0; i < sw * sh; i++) {
    const p = i * 4,
      data = b.pixels;
    const value =
      (data[p] * 0.2126 + data[p + 1] * 0.7152 + data[p + 2] * 0.0722) / 255;
    b.luma[i] = value;
    histogram[Math.round(value * 255)]++;
  }
  // Restrained percentile stretch, not per-cell auto-exposure (which erases faces).
  const quantile = (fraction: number) => {
    let count = 0;
    for (let i = 0; i < 256; i++) {
      count += histogram[i];
      if (count >= sw * sh * fraction) return i / 255;
    }
    return 1;
  };
  b.low = quantile(0.025) * 0.72;
  b.range = Math.max(0.36, quantile(0.975) - b.low);
  b.image = source.image;
  b.sampleKey = frame === undefined ? "" : key;
  b.maskKey = "";
  return true;
}

/** Synchronous filter overlay. The caller draws the unfiltered full source first.
 * All dimensions and polygon points use display CSS pixels; incoming DPR is kept.
 * clarity=0 is pure artwork; clarity=1 leaves the original untouched.
 */
export function renderPortraitWindow(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  source: PortraitSource,
  polygon: Point[],
  opts: PortraitOptions
): void {
  if (
    !Number.isFinite(w) ||
    !Number.isFinite(h) ||
    w <= 0 ||
    h <= 0 ||
    !Number.isFinite(source.width) ||
    !Number.isFinite(source.height) ||
    source.width <= 0 ||
    source.height <= 0 ||
    polygon.length < 3 ||
    polygon.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y))
  )
    return;
  const clarity = clamp(finite(opts.clarity, 0.17));
  if (clarity === 1) return;
  const density = clamp(finite(opts.density, 48), 20, 100);
  const palette = ["noel", "dots", "ripple", "bricks", "blue"].includes(
    opts.palette
  )
    ? opts.palette
    : "noel";
  const time = opts.motion ? finite(opts.time, 0) : 0;
  const size = Math.min(w, h);
  // Density means cells across the shorter side, maintaining face detail on wide cameras.
  const cell = Math.max(
    3,
    size / (density * (palette === "noel" ? 1.15 : 1.3))
  );
  const sampleScale =
    palette === "ripple"
      ? Math.min(1.5, 560 / Math.max(w, h))
      : Math.min(1, 3 / cell, 480 / Math.max(w, h));
  const sw = Math.max(2, Math.round(w * sampleScale)),
    sh = Math.max(2, Math.round(h * sampleScale));
  const b = getBuffers(ctx);
  if (!b || !sampleSource(b, source, w, h, sw, sh)) return;
  const sx = sw / w,
    sy = sh / h;
  const index = (x: number, y: number) =>
    Math.floor(clamp(y * sy, 0, sh - 1)) * sw +
    Math.floor(clamp(x * sx, 0, sw - 1));
  const lumaAt = (x: number, y: number) => b.luma[index(x, y)];
  const detailAt = (x: number, y: number, radius: number) => {
    const center = lumaAt(x, y);
    const mean =
      (lumaAt(x - radius, y) +
        lumaAt(x + radius, y) +
        lumaAt(x, y - radius) +
        lumaAt(x, y + radius)) /
      4;
    return {
      raw: center,
      value: clamp((center + (center - mean) * 0.65 - b.low) / b.range),
      edge: Math.abs(center - mean),
    };
  };
  ctx.save();
  try {
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.beginPath();
    polygon.forEach((p, i) =>
      i ? ctx.lineTo(p.x * w, p.y * h) : ctx.moveTo(p.x * w, p.y * h)
    );
    ctx.closePath();
    ctx.clip();
    if (palette === "ripple") {
      const key = `${b.sampleKey}:${density}:${time}`;
      if (!b.raster || b.mask.width !== sw || b.mask.height !== sh) {
        b.mask.width = sw;
        b.mask.height = sh;
        b.raster = b.maskCtx.createImageData(sw, sh);
        b.maskKey = "";
      }
      if (!b.sampleKey || b.maskKey !== key) {
        const pixels = b.raster.data;
        const spacing = Math.max(4, size / (density * 0.72));
        const cx = w * 0.5 + Math.sin(time * 0.18) * w * 0.022;
        const cy = h * 0.47 + Math.cos(time * 0.16) * h * 0.015;
        const rx = Math.max(1, Math.round((size / 90) * sx)),
          ry = Math.max(1, Math.round((size / 90) * sy));
        for (let y = 0; y < sh; y++) {
          const py = (y + 0.5) / sy;
          const top = Math.max(0, y - ry) * sw,
            bottom = Math.min(sh - 1, y + ry) * sw;
          const rowWarp =
            Math.sin((py / size) * 7 + time * 0.35) * spacing * 0.22;
          for (let x = 0; x < sw; x++) {
            const px = (x + 0.5) / sx,
              i = y * sw + x;
            const center = b.luma[i];
            const mean =
              (b.luma[y * sw + Math.max(0, x - rx)] +
                b.luma[y * sw + Math.min(sw - 1, x + rx)] +
                b.luma[top + x] +
                b.luma[bottom + x]) /
              4;
            const tone = clamp(
              (center + (center - mean) * 0.65 - b.low) / b.range
            );
            // Continuous radial field: no disconnected circle stamps. Source
            // luma both warps the rings and changes their duty cycle; static
            // rings still encode eyes, nose, mouth and silhouette.
            const warp = (tone - 0.5) * spacing * 0.85 + rowWarp;
            const phase =
              (Math.hypot(px - cx, py - cy) + warp) / spacing - time * 0.24;
            const ringDistance = Math.abs(phase - Math.floor(phase) - 0.5);
            const width = 0.035 + Math.pow(tone, 0.9) * 0.435;
            const coverage = clamp(
              (width - ringDistance) * spacing * Math.min(sx, sy) + 0.5
            );
            const p = (y * sw + x) * 4;
            pixels[p] = Math.round(255 * coverage);
            pixels[p + 1] = Math.round(216 * coverage);
            pixels[p + 2] = 0;
            pixels[p + 3] = 255;
          }
        }
        b.maskCtx.putImageData(b.raster, 0, 0);
        b.maskKey = key;
      }
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(b.mask, 0, 0, w, h);
    } else {
      ctx.fillStyle =
        palette === "noel"
          ? "#03130b"
          : palette === "dots"
            ? "#030b19"
            : palette === "bricks"
              ? "#07101b"
              : "#020b28";
      ctx.fillRect(0, 0, w, h);
      const minX = clamp(Math.min(...polygon.map(p => p.x)) * w, 0, w);
      const maxX = clamp(Math.max(...polygon.map(p => p.x)) * w, 0, w);
      const minY = clamp(Math.min(...polygon.map(p => p.y)) * h, 0, h);
      const maxY = clamp(Math.max(...polygon.map(p => p.y)) * h, 0, h);
      const cellH = palette === "noel" ? cell * 1.25 : cell;
      const startCol = Math.floor(minX / cell),
        endCol = Math.ceil(maxX / cell);
      const startRow = Math.floor(minY / cellH),
        endRow = Math.ceil(maxY / cellH);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (let row = startRow; row < endRow; row++) {
        for (let col = startCol; col < endCol; col++) {
          const x = col * cell,
            y = row * cellH;
          const cx = x + cell / 2,
            cy = y + cellH / 2;
          const detail = detailAt(cx, cy, cell * 0.7),
            tone = detail.value;
          const p = index(cx, cy) * 4,
            data = b.pixels!;
          const contrast = 0.82 + tone * 0.36;
          const r = data[p] * contrast,
            g = data[p + 1] * contrast,
            blue = data[p + 2] * contrast;
          if (palette === "dots") {
            // Smaller circles on dark tones expose cool blue-black negative space.
            const radius = cell * (0.13 + Math.sqrt(tone) * 0.33);
            ctx.fillStyle = rgb(r * 0.99, g, blue + (1 - tone) * 10);
            ctx.beginPath();
            ctx.arc(cx, cy, radius, 0, Math.PI * 2);
            ctx.fill();
            // Edge-adaptive quarter dots retain small eyes and mouth detail.
            if (detail.edge > 0.065 && cell > 5) {
              for (const dx of [-0.25, 0.25])
                for (const dy of [-0.25, 0.25]) {
                  const q = index(cx + cell * dx, cy + cell * dy) * 4;
                  ctx.fillStyle = rgb(data[q], data[q + 1], data[q + 2] + 4);
                  ctx.beginPath();
                  ctx.arc(
                    cx + cell * dx,
                    cy + cell * dy,
                    cell * 0.16,
                    0,
                    Math.PI * 2
                  );
                  ctx.fill();
                }
            }
          } else if (palette === "blue") {
            const level = Math.pow(tone, 1.18);
            ctx.fillStyle = rgb(
              2 + level * 14,
              18 + level * 215,
              75 + level * 180
            );
            const gap = Math.max(0.45, cell * 0.065);
            ctx.fillRect(x + gap / 2, y + gap / 2, cell - gap, cell - gap);
          } else if (palette === "bricks") {
            const gap = Math.max(0.6, cell * 0.075),
              tile = cell - gap;
            ctx.fillStyle = rgb(r * 0.9, g * 0.9, blue * 0.93);
            ctx.fillRect(x + gap / 2, y + gap / 2, tile, tile);
            const rim = Math.max(0.6, cell * 0.065);
            ctx.fillStyle = rgb(r * 0.67, g * 0.68, blue * 0.72);
            ctx.fillRect(x + gap / 2, y + cell - gap / 2 - rim, tile, rim);
            ctx.fillRect(x + cell - gap / 2 - rim, y + gap / 2, rim, tile);
            ctx.fillStyle = rgb(r * 1.07 + 5, g * 1.07 + 7, blue * 1.07 + 11);
            ctx.fillRect(x + gap / 2, y + gap / 2, tile, rim);
            const radius = cell * 0.265;
            ctx.fillStyle = rgb(r * 0.54, g * 0.56, blue * 0.6);
            ctx.beginPath();
            ctx.arc(
              cx + cell * 0.025,
              cy + cell * 0.05,
              radius,
              0,
              Math.PI * 2
            );
            ctx.fill();
            ctx.fillStyle = rgb(r * 0.99, g * 1.01, blue * 1.04);
            ctx.beginPath();
            ctx.arc(cx, cy - cell * 0.018, radius * 0.94, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = rgb(
              r * 1.13 + 8,
              g * 1.13 + 10,
              blue * 1.13 + 15
            );
            ctx.lineWidth = Math.max(0.5, cell * 0.055);
            ctx.beginPath();
            ctx.arc(
              cx,
              cy - cell * 0.018,
              radius * 0.74,
              Math.PI * 1.04,
              Math.PI * 1.74
            );
            ctx.stroke();
          } else {
            const id = hash(col, row),
              phase = Math.floor(time * 1.7);
            ctx.fillStyle =
              id % 19 === 0
                ? rgb(120 + tone * 135, 82 + tone * 120, 24 + tone * 58)
                : id % 23 === 0
                  ? rgb(105 + tone * 141, 22 + tone * 47, 34 + tone * 42)
                  : rgb(27 + tone * 136, 67 + tone * 175, 38 + tone * 116);
            ctx.font = `${cellH * 0.82}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
            if (id % 19 === 0 && tone > 0.2) {
              const radius = cell * (0.2 + tone * 0.23);
              ctx.beginPath();
              for (let j = 0; j < 10; j++) {
                const a = (j * Math.PI) / 5 - Math.PI / 2,
                  rr = j % 2 ? radius * 0.42 : radius;
                const px = cx + Math.cos(a) * rr,
                  py = cy + Math.sin(a) * rr;
                if (j === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
              }
              ctx.closePath();
              ctx.fill();
            } else {
              const symbols = [
                ".",
                ":",
                ";",
                "+",
                "=",
                "x",
                "01",
                "[]",
                "fn",
                "#",
                "{}",
                "@",
              ];
              let glyph =
                symbols[
                  Math.min(
                    symbols.length - 1,
                    Math.floor(tone * symbols.length)
                  )
                ];
              if (id % 23 === 0) glyph = (phase + id) % 2 ? "{" : "}";
              else if (id % 7 === 0 && tone > 0.32)
                glyph = ["0x", "/>", "!=", "[]", "::"][(id + phase) % 5];
              ctx.fillText(glyph, cx, cy, cell * 0.97);
            }
          }
        }
      }
    }
    if (clarity > 0) {
      ctx.globalAlpha = clarity;
      drawSource(ctx, w, h, source);
    }
  } finally {
    ctx.restore();
  }
}
