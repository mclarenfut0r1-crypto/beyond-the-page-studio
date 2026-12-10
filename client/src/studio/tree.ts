export type TreeOptions = {
  palette: string;
  density: number;
  motion: boolean;
  time: number;
  frame: { x: number; y: number };
  dragging: boolean;
};

type Palette = {
  greens: string[];
  muted: string[];
  gold: string;
  berry: string;
  pale: string;
};
const palettes: Record<string, Palette> = {
  noel: {
    greens: ["#307653", "#439464", "#64b27a", "#8bc998", "#b8dcaa"],
    muted: ["#274733", "#325840", "#406a4c", "#577c5d", "#799875"],
    gold: "#ebc875",
    berry: "#d76c70",
    pale: "#b9cdbb",
  },
  frost: {
    greens: ["#45728c", "#6294ad", "#8ab9cc", "#a6d3e1", "#dfedf0"],
    muted: ["#243945", "#344f60", "#496979", "#638493", "#8c9ea6"],
    gold: "#dfedf0",
    berry: "#86b9d1",
    pale: "#bfdae6",
  },
  amber: {
    greens: ["#905c36", "#a77443", "#c3975c", "#d5aa6a", "#efd6a3"],
    muted: ["#503a2e", "#634835", "#795d41", "#927454", "#b2976d"],
    gold: "#edbd66",
    berry: "#d9785a",
    pale: "#d2d0b0",
  },
};
const words = [
  "const",
  "let",
  "=>",
  "{ }",
  "[]",
  "++",
  "if",
  "01",
  "joy",
  "&&",
  "leaf",
  "true",
  "snow",
  "/* */",
  "()",
  "return",
  "spark",
  "star",
  ";",
  "0x",
  "...",
];
const clamp = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, v));
const random = (n: number) => {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};
const mono = '"SFMono-Regular", Consolas, "Liberation Mono", monospace';
type Layers = {
  key: string;
  quiet: HTMLCanvasElement;
  vivid: HTMLCanvasElement;
};
let cached: Layers | undefined;

// A union of overlapping branch tiers, rather than a single triangular silhouette.
function branchWidth(t: number, width: number): number {
  let extent = 0;
  for (let tier = 0; tier < 9; tier++) {
    const apex = tier * 0.094;
    const bottom = apex + 0.225;
    if (t < apex || t > bottom) continue;
    const phase = (t - apex) / (bottom - apex);
    const radius = width * (0.095 + tier * 0.051);
    // The steep return at each tier creates distinct, downward-reaching boughs.
    extent = Math.max(extent, radius * Math.pow(phase, 0.82));
  }
  return extent;
}

function star(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(0, -size);
  ctx.lineTo(size * 0.18, -size * 0.18);
  ctx.lineTo(size * 0.7, 0);
  ctx.lineTo(size * 0.18, size * 0.18);
  ctx.lineTo(0, size);
  ctx.lineTo(-size * 0.18, size * 0.18);
  ctx.lineTo(-size * 0.7, 0);
  ctx.lineTo(-size * 0.18, -size * 0.18);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 0.45;
  ctx.beginPath();
  ctx.moveTo(-size * 1.2, 0);
  ctx.lineTo(size * 1.2, 0);
  ctx.moveTo(0, -size * 1.35);
  ctx.lineTo(0, size * 1.35);
  ctx.stroke();
  ctx.restore();
}

function paintTree(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  density: number,
  p: Palette,
  vivid: boolean
) {
  const cx = w * 0.5;
  const top = h * 0.135;
  const height = h * 0.71;
  const width = Math.min(w * 0.7, h * 1.08);
  const fontSize = clamp(w * 0.025, 7, 9.5);
  const charWidth = fontSize * 0.602;
  const rowStep = fontSize * (1.62 - ((density - 20) / 60) * 0.66);
  const colors = vivid ? p.greens : p.muted;
  ctx.textBaseline = "middle";
  ctx.font = `${fontSize}px ${mono}`;
  let row = 0;
  for (let y = top + rowStep; y < top + height * 0.985; y += rowStep, row++) {
    const t = (y - top) / height;
    const extent = branchWidth(t, width);
    const edge = extent * (0.96 + random(row + 6) * 0.04);
    let x = cx - edge;
    let col = 0;
    while (x < cx + edge - charWidth) {
      const seed = row * 149 + col * 23 + 47;
      let text = words[Math.floor(random(seed) * words.length)];
      const available = Math.floor((cx + edge - x) / charWidth);
      if (available < 1) break;
      if (text.length > available) text = text.slice(0, available);
      const ornament = random(seed + 12);
      const bright = Math.floor(random(seed + 2) * colors.length);
      ctx.fillStyle = colors[bright];
      ctx.globalAlpha = 0.78 + random(seed + 3) * 0.22;
      if (ornament > 0.955) {
        ctx.fillStyle = vivid ? p.berry : "#85605a";
        text = random(seed + 5) > 0.5 ? "{" : "}";
      } else if (ornament < 0.043) {
        ctx.fillStyle = vivid ? p.gold : "#9d925f";
        text = random(seed + 7) > 0.5 ? "*" : ":";
      }
      // A central seam keeps the conifer balanced without mechanical mirroring.
      if (
        Math.abs(x - cx) < charWidth * 1.8 &&
        ornament > 0.1 &&
        ornament < 0.9
      ) {
        ctx.fillStyle = colors[3];
      }
      ctx.fillText(text, x, y);
      x += (text.length + (density < 37 ? 1.0 : 0.55)) * charWidth;
      col++;
    }
  }
  ctx.globalAlpha = vivid ? 0.78 : 0.65;
  ctx.fillStyle = vivid ? p.gold : "#8c8057";
  ctx.textAlign = "center";
  for (let i = 0; i < 4; i++) {
    ctx.fillText(
      i === 3 ? "[___]" : "||",
      cx,
      top + height + fontSize * (i + 0.1)
    );
  }
  ctx.globalAlpha = 0.6;
  ctx.font = `${Math.max(6, fontSize - 1)}px ${mono}`;
  ctx.fillStyle = vivid ? p.greens[2] : p.muted[2];
  ctx.fillText("·  ·  ───  ·  ·", cx, top + height + fontSize * 4.6);
  ctx.globalAlpha = 1;
  ctx.textAlign = "left";
  star(
    ctx,
    cx,
    top - fontSize * 1.35,
    fontSize * 1.25,
    vivid ? p.gold : "#c2ad72"
  );
}

function layers(
  w: number,
  h: number,
  density: number,
  p: Palette,
  name: string,
  dpr: number
): Layers | undefined {
  if (typeof document === "undefined") return undefined;
  const key = `${w}:${h}:${density}:${name}:${dpr}`;
  if (cached?.key === key) return cached;
  const create = (vivid: boolean) => {
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(w * dpr);
    canvas.height = Math.ceil(h * dpr);
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.scale(dpr, dpr);
      paintTree(ctx, w, h, density, p, vivid);
    }
    return canvas;
  };
  cached = { key, quiet: create(false), vivid: create(true) };
  return cached;
}

/** All geometry is in CSS pixels; the caller owns resizing and the DPR transform. */
export function drawTree(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TreeOptions
): void {
  if (w <= 0 || h <= 0) return;
  const density = clamp(
    Number.isFinite(opts.density) ? opts.density : 52,
    20,
    80
  );
  const name = Object.prototype.hasOwnProperty.call(palettes, opts.palette)
    ? opts.palette
    : "noel";
  const p = palettes[name];
  // A stopped preview is deterministic even if its owner's clock keeps running.
  const time = opts.motion && Number.isFinite(opts.time) ? opts.time : 0;
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = "#101b15";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#789482";
  ctx.globalAlpha = 0.12;
  const grid = 18;
  for (let y = 10; y < h; y += grid) {
    for (let x = 10; x < w; x += grid) ctx.fillRect(x, y, 0.7, 0.7);
  }
  // Sparse static points keep the backdrop atmospheric, not glittery.
  for (let i = 0; i < 38; i++) {
    const x = random(i + 808) * w;
    const y = random(i + 1412) * h;
    ctx.globalAlpha = 0.15 + random(i + 51) * 0.21;
    ctx.fillStyle = i % 7 === 0 ? p.gold : p.pale;
    if (i % 11 === 0) star(ctx, x, y, 2.1, p.pale);
    else ctx.fillRect(x, y, 1, 1);
  }
  ctx.globalAlpha = 1;
  const transform = ctx.getTransform();
  const dpr = clamp(Math.hypot(transform.a, transform.b) || 1, 1, 3);
  const art = layers(w, h, density, p, name, dpr);
  if (art) ctx.drawImage(art.quiet, 0, 0, w, h);
  else paintTree(ctx, w, h, density, p, false);

  const fw = w * 0.63,
    fh = h * 0.66;
  const fx =
    (Number.isFinite(opts.frame.x) ? clamp(opts.frame.x, 0, 1) : 0.5) * w -
    fw / 2;
  const fy =
    (Number.isFinite(opts.frame.y) ? clamp(opts.frame.y, 0, 1) : 0.53) * h -
    fh / 2;
  ctx.save();
  ctx.beginPath();
  ctx.rect(fx, fy, fw, fh);
  ctx.clip();
  // Cached color detail is revealed only inside the movable inspection window.
  if (art) {
    ctx.drawImage(art.vivid, 0, 0, w, h);
  } else paintTree(ctx, w, h, density, p, true);
  if (opts.motion) {
    const cycle = Math.floor(time * 2.2),
      tokens = ["{}", "&&", ";;", "01", "++", "**", "=>", "[]"];
    const size = clamp(w * 0.025, 7, 9.5),
      rh = size * (1.62 - ((density - 20) / 60) * 0.66);
    ctx.font = `${size}px ${mono}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    for (let n = 0; n < 21; n++) {
      const row =
          2 + Math.floor(random(n + 413) * Math.max(1, (h * 0.66) / rh - 3)),
        y = h * 0.135 + row * rh;
      const span = branchWidth(
        (row * rh) / (h * 0.71),
        Math.min(w * 0.7, h * 1.08)
      );
      const x = w * 0.5 + (random(n + 918) - 0.5) * span * 1.64;
      if (span < 3 * size) continue;
      ctx.fillStyle = "#101b15";
      ctx.fillRect(x, y - size * 0.51, size * 1.23, size * 1.02);
      ctx.fillStyle =
        n % 6 === 0 ? p.berry : n % 4 === 0 ? p.gold : p.greens[2 + (n % 3)];
      ctx.fillText(
        tokens[
          (Math.floor(random(n + 67) * 8) + Math.floor((cycle + (n % 5)) / 4)) %
            8
        ],
        x,
        y
      );
    }
  }
  ctx.restore();

  if (opts.motion) {
    ctx.fillStyle = "#d6e2d6";
    for (let i = 0; i < 26; i++) {
      const speed = 6 + random(i + 992) * 10;
      const y =
        ((((random(i + 322) * (h + 24) + time * speed) % (h + 24)) + h + 24) %
          (h + 24)) -
        12;
      const x = random(i + 81) * w + Math.sin(time * 0.35 + i) * 7;
      ctx.globalAlpha = 0.12 + random(i + 445) * 0.24;
      ctx.beginPath();
      ctx.arc(x, y, 0.6 + random(i + 624) * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = opts.dragging ? 0.64 : 0.35;
  ctx.strokeStyle = p.pale;
  ctx.lineWidth = 0.65;
  ctx.setLineDash([1, 5]);
  ctx.strokeRect(fx, fy, fw, fh);
  ctx.setLineDash([]);
  ctx.globalAlpha = opts.dragging ? 0.94 : 0.78;
  ctx.lineWidth = 1;
  const corner = clamp(w * 0.022, 8, 14);
  ctx.beginPath();
  for (const [x, y, sx, sy] of [
    [fx, fy, 1, 1],
    [fx + fw, fy, -1, 1],
    [fx, fy + fh, 1, -1],
    [fx + fw, fy + fh, -1, -1],
  ]) {
    ctx.moveTo(x + sx * corner, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + sy * corner);
  }
  ctx.stroke();
  ctx.font = `8px ${mono}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = p.pale;
  ctx.globalAlpha = 0.65;
  ctx.fillText("[ XMAS_01 ]", fx + 10, fy + 9);
  ctx.restore();
}
