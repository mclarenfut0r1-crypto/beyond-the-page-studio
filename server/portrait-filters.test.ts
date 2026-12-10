import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  renderPortraitWindow,
  type PortraitOptions,
  type PortraitSource,
} from "../client/src/studio/filters";

function context() {
  const stack: Record<string, unknown>[] = [];
  const stateKeys = [
    "globalAlpha",
    "globalCompositeOperation",
    "fillStyle",
    "strokeStyle",
    "lineWidth",
    "font",
    "textAlign",
    "textBaseline",
    "imageSmoothingEnabled",
  ];
  const ctx: any = {
    globalAlpha: 0.73,
    globalCompositeOperation: "multiply",
    fillStyle: "#abc",
    imageSmoothingEnabled: false,
  };
  for (const name of [
    "translate",
    "scale",
    "setTransform",
    "drawImage",
    "clearRect",
    "beginPath",
    "moveTo",
    "lineTo",
    "closePath",
    "clip",
    "fillRect",
    "fillText",
    "arc",
    "fill",
    "stroke",
    "putImageData",
  ])
    ctx[name] = vi.fn();
  ctx.save = vi.fn(() =>
    stack.push(Object.fromEntries(stateKeys.map(key => [key, ctx[key]])))
  );
  ctx.restore = vi.fn(() => Object.assign(ctx, stack.pop()));
  ctx.colors = [] as string[];
  ctx.fillRect.mockImplementation(() => ctx.colors.push(ctx.fillStyle));
  ctx.fill.mockImplementation(() => ctx.colors.push(ctx.fillStyle));
  return ctx;
}
let canvases: any[];
let source: PortraitSource;
const polygon = [
  { x: 0.2, y: 0.1 },
  { x: 0.8, y: 0.1 },
  { x: 0.8, y: 0.9 },
  { x: 0.2, y: 0.9 },
];
const options = (palette: string, clarity = 0): PortraitOptions => ({
  palette,
  density: 20,
  motion: false,
  time: 0,
  clarity,
});
beforeEach(() => {
  canvases = [];
  source = {
    image: {
      tagName: "IMG",
      currentSrc: "portrait.jpg",
      complete: true,
    } as unknown as CanvasImageSource,
    width: 320,
    height: 160,
    mirror: false,
  };
  vi.stubGlobal("OffscreenCanvas", undefined);
  vi.stubGlobal("document", {
    createElement: () => {
      const ctx = context();
      const canvas = { width: 1, height: 1, getContext: () => ctx, ctx };
      ctx.getImageData = vi.fn(
        (_x: number, _y: number, w: number, h: number) => {
          const data = new Uint8ClampedArray(w * h * 4);
          for (let y = 0; y < h; y++)
            for (let x = 0; x < w; x++) {
              const p = (y * w + x) * 4;
              // Strong luma variation and unequal RGB channels identify source colors.
              const value = x < w / 2 ? 30 : 225;
              data[p] = value;
              data[p + 1] = value * 0.85;
              data[p + 2] = value * 0.65;
              data[p + 3] = 255;
            }
          return { data };
        }
      );
      ctx.createImageData = vi.fn((w: number, h: number) => ({
        data: new Uint8ClampedArray(w * h * 4),
        width: w,
        height: h,
      }));
      canvases.push(canvas);
      return canvas;
    },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("shared portrait filter renderer", () => {
  it("clips normalized display points and preserves caller state and DPR transform", () => {
    const ctx = context();
    renderPortraitWindow(ctx, 160, 120, source, polygon, options("blue"));
    expect(ctx.moveTo).toHaveBeenCalledWith(32, 12);
    expect(ctx.lineTo).toHaveBeenCalledWith(128, 108);
    expect(ctx.clip).toHaveBeenCalledOnce();
    expect(ctx.save.mock.calls.length).toBe(ctx.restore.mock.calls.length);
    expect(ctx.setTransform).not.toHaveBeenCalled();
    expect(ctx.globalAlpha).toBe(0.73);
    expect(ctx.globalCompositeOperation).toBe("multiply");
    expect(ctx.fillStyle).toBe("#abc");
  });

  it("binds sampling and clarity to the identical mirrored cover-centered source", () => {
    const ctx = context();
    source.mirror = true;
    renderPortraitWindow(ctx, 160, 120, source, polygon, options("dots", 0.4));
    const sample = canvases[0].ctx;
    expect(sample.scale).toHaveBeenCalledWith(-1, 1);
    expect(sample.translate).toHaveBeenCalledWith(160, 0);
    expect(sample.drawImage).toHaveBeenCalledWith(
      source.image,
      -40,
      0,
      240,
      120
    );
    expect(ctx.drawImage).toHaveBeenCalledWith(source.image, -40, 0, 240, 120);
    expect(ctx.scale).toHaveBeenCalledWith(-1, 1);
    expect(ctx.clip.mock.invocationCallOrder[0]).toBeLessThan(
      ctx.drawImage.mock.invocationCallOrder[0]
    );
  });

  it("supports pure filter, default clarity, full original, and clamped clarity", () => {
    const pure = context();
    renderPortraitWindow(pure, 160, 120, source, polygon, options("blue"));
    expect(pure.drawImage).not.toHaveBeenCalled();
    const original = context();
    renderPortraitWindow(
      original,
      160,
      120,
      source,
      polygon,
      options("blue", 1)
    );
    expect(original.save).not.toHaveBeenCalled();
    const defaults = context();
    let alpha = 0;
    defaults.drawImage.mockImplementation(() => {
      alpha = defaults.globalAlpha;
    });
    renderPortraitWindow(defaults, 160, 120, source, polygon, {
      ...options("blue"),
      clarity: undefined,
    });
    expect(alpha).toBe(0.17);
    const clamped = context();
    renderPortraitWindow(
      clamped,
      160,
      120,
      source,
      polygon,
      options("blue", 5)
    );
    expect(clamped.clip).not.toHaveBeenCalled();
  });

  it("makes five structurally distinct effects and keeps festive symbols exclusive to noel", () => {
    const outputs = new Map<string, any>();
    for (const palette of ["noel", "dots", "ripple", "bricks", "blue"]) {
      const ctx = context();
      renderPortraitWindow(ctx, 160, 120, source, polygon, options(palette));
      outputs.set(palette, ctx);
      if (palette !== "noel") expect(ctx.fillText).not.toHaveBeenCalled();
    }
    expect(outputs.get("noel").fillText).toHaveBeenCalled();
    expect(outputs.get("dots").arc).toHaveBeenCalled();
    expect(outputs.get("dots").stroke).not.toHaveBeenCalled();
    expect(outputs.get("bricks").arc).toHaveBeenCalled();
    expect(outputs.get("bricks").stroke).toHaveBeenCalled();
    expect(outputs.get("blue").arc).not.toHaveBeenCalled();
    expect(outputs.get("blue").fillRect.mock.calls.length).toBeGreaterThan(100);
    expect(outputs.get("ripple").drawImage).toHaveBeenCalledOnce();
    expect(outputs.get("ripple").fillText).not.toHaveBeenCalled();
    expect(outputs.get("ripple").arc).not.toHaveBeenCalled();
    const blueColors = outputs
      .get("blue")
      .colors.filter((s: string) => s.startsWith("rgb"));
    expect(new Set(blueColors).size).toBeGreaterThan(1);
    for (const color of blueColors) {
      const [r, g, b] = color.match(/\d+/g)!.map(Number);
      expect(b).toBeGreaterThan(g);
      expect(g).toBeGreaterThan(r);
    }
  });

  it("rasterizes continuous source-driven yellow/black rings that retain static luma contrast", () => {
    const ctx = context();
    renderPortraitWindow(ctx, 160, 120, source, polygon, options("ripple"));
    const image = canvases[1].ctx.putImageData.mock.calls[0][0];
    let left = 0,
      right = 0;
    for (let y = 0; y < image.height; y++)
      for (let x = 0; x < image.width; x++) {
        const p = (y * image.width + x) * 4;
        expect(image.data[p + 2]).toBe(0);
        expect(image.data[p + 3]).toBe(255);
        expect(
          Math.abs(image.data[p + 1] - (image.data[p] * 216) / 255)
        ).toBeLessThan(1);
        if (x < image.width / 2) left += image.data[p];
        else right += image.data[p];
      }
    expect(right).toBeGreaterThan(left * 2);
  });

  it("reuses still-image samples and masks, resamples changed sources and video frames", () => {
    const ctx = context();
    renderPortraitWindow(ctx, 160, 120, source, polygon, options("ripple"));
    const sample = canvases[0].ctx,
      mask = canvases[1].ctx;
    renderPortraitWindow(ctx, 160, 120, source, polygon, {
      ...options("ripple"),
      time: 999,
    });
    expect(canvases).toHaveLength(2);
    expect(sample.getImageData).toHaveBeenCalledOnce();
    expect(mask.createImageData).toHaveBeenCalledOnce();
    expect(mask.putImageData).toHaveBeenCalledOnce();
    renderPortraitWindow(ctx, 160, 120, source, polygon, {
      ...options("ripple"),
      motion: true,
      time: 1,
    });
    expect(sample.getImageData).toHaveBeenCalledOnce();
    expect(mask.putImageData).toHaveBeenCalledTimes(2);
    source.image = {
      videoWidth: 320,
      currentTime: 0,
    } as unknown as CanvasImageSource;
    renderPortraitWindow(ctx, 160, 120, source, polygon, options("ripple"));
    (source.image as unknown as { currentTime: number }).currentTime = 0.1;
    renderPortraitWindow(ctx, 160, 120, source, polygon, options("ripple"));
    expect(sample.getImageData).toHaveBeenCalledTimes(3);
  });

  it("leaves invalid windows or unreadable sources unfiltered and restores state on draw errors", () => {
    const invalid = context();
    renderPortraitWindow(invalid, 160, 120, source, [], options("blue"));
    expect(canvases).toHaveLength(0);
    const ctx = context();
    renderPortraitWindow(ctx, 160, 120, source, polygon, options("blue"));
    canvases[0].ctx.getImageData.mockImplementation(() => {
      throw new Error("tainted");
    });
    source.mirror = true;
    ctx.clip.mockClear();
    renderPortraitWindow(ctx, 160, 120, source, polygon, options("blue"));
    expect(ctx.clip).not.toHaveBeenCalled();
    const failing = context();
    failing.fillRect.mockImplementation(() => {
      throw new Error("draw failed");
    });
    expect(() =>
      renderPortraitWindow(failing, 160, 120, source, polygon, options("blue"))
    ).toThrow("draw failed");
    expect(failing.save.mock.calls.length).toBe(
      failing.restore.mock.calls.length
    );
    expect(failing.globalCompositeOperation).toBe("multiply");
  });
});
