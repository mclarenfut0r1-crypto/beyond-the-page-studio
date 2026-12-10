import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import { startCamera } from "../client/src/studio/camera";
import { GestureCalibration, measureHand } from "../client/src/studio/gesture";
const vision = vi.hoisted(() => ({
  create: vi.fn(),
  detect: vi.fn(),
  close: vi.fn(),
}));
const renderer = vi.hoisted(() => vi.fn());
vi.mock("../client/src/studio/filters", () => ({
  renderPortraitWindow: renderer,
}));
vi.mock("@mediapipe/tasks-vision", () => ({
  FilesetResolver: { isSimdSupported: async () => true },
  HandLandmarker: { createFromOptions: vision.create },
}));
function context() {
  return Object.fromEntries(
    [
      "save",
      "restore",
      "translate",
      "scale",
      "drawImage",
      "beginPath",
      "arc",
      "fill",
      "stroke",
      "fillText",
      "clip",
    ].map(k => [k, vi.fn()])
  );
}
function hand(flip = false, dx = 0): NormalizedLandmark[] {
  const p = Array.from({ length: 21 }, () => ({ x: 0.18, y: 0.65, z: 0 }));
  p[9] = { x: 0.22, y: 0.5, z: 0 };
  p[5] = { x: 0.2, y: 0.5, z: 0 };
  p[17] = { x: 0.15, y: 0.5, z: 0 };
  p[3] = { x: 0.22, y: 0.67, z: 0 };
  p[4] = { x: 0.35, y: 0.6, z: 0 };
  p[6] = { x: 0.24, y: 0.5, z: 0 };
  p[8] = { x: 0.3, y: 0.25, z: 0 };
  p[12] = { x: 0.23, y: 0.28, z: 0 };
  p[16] = { x: 0.19, y: 0.3, z: 0 };
  p[20] = { x: 0.15, y: 0.38, z: 0 };
  return p.map(q => ({ ...q, visibility: 1, x: (flip ? 1 - q.x : q.x) + dx }));
}
const opts = { palette: "noel", density: 48, motion: false, time: 0 };
let video: any, track: any, ctx: any, getMedia: any;
async function flush() {
  await vi.dynamicImportSettled();
  for (let i = 0; i < 12; i++) await Promise.resolve();
}
function frame(
  session: Awaited<ReturnType<typeof startCamera>>,
  ms = 40,
  options = opts,
  w = 960,
  h = 540
) {
  vi.advanceTimersByTime(ms);
  video.currentTime += ms / 1000;
  session.draw(ctx, w, h, options);
}
async function tracking() {
  vision.detect.mockReturnValue({ landmarks: [hand(), hand(true)] });
  const status = vi.fn();
  const calibration = vi.fn();
  const session = await startCamera(
    new AbortController().signal,
    status,
    calibration
  );
  await flush();
  for (let i = 0; i < 4; i++) frame(session);
  expect(status).toHaveBeenLastCalledWith("tracking");
  return { session, status, calibration };
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(10000);
  vi.stubGlobal("performance", { now: () => Date.now() });
  vision.create.mockReset();
  vision.detect.mockReset();
  vision.close.mockReset();
  renderer.mockReset();
  ctx = context();
  track = Object.assign(new EventTarget(), { stop: vi.fn() });
  video = Object.assign(new EventTarget(), {
    readyState: 2,
    videoWidth: 1280,
    videoHeight: 720,
    currentTime: 0,
    play: vi.fn(async () => {}),
    pause: vi.fn(),
    srcObject: null,
  });
  getMedia = vi.fn(async () => ({ getTracks: () => [track] }));
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: getMedia } });
  vi.stubGlobal("document", {
    createElement: (tag: string) => {
      if (tag !== "video") throw new Error("Camera should not sample pixels");
      return video;
    },
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      arrayBuffer: async () => new ArrayBuffer(4),
    }))
  );
  vision.create.mockResolvedValue({
    detectForVideo: vision.detect,
    close: vision.close,
  });
  vision.detect.mockReturnValue({ landmarks: [] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
describe("camera subsystem", () => {
  it("rejects an already aborted request without asking for permission", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(startCamera(controller.signal, vi.fn())).rejects.toMatchObject(
      { name: "AbortError" }
    );
    expect(getMedia).not.toHaveBeenCalled();
  });
  it("stops a stream granted after abort while permission is pending", async () => {
    let grant: any;
    getMedia.mockReturnValue(
      new Promise(resolve => {
        grant = resolve;
      })
    );
    const controller = new AbortController();
    const promise = startCamera(controller.signal, vi.fn());
    controller.abort();
    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
    grant({ getTracks: () => [track] });
    await flush();
    expect(track.stop).toHaveBeenCalledOnce();
  });
  it("keeps a mirrored raw feed without hands and stops idempotently", async () => {
    const status = vi.fn();
    const controller = new AbortController();
    const session = await startCamera(controller.signal, status);
    await flush();
    expect(getMedia.mock.calls[0][0].audio).toBe(false);
    frame(session);
    expect(status).toHaveBeenLastCalledWith("seeking");
    expect(ctx.drawImage).toHaveBeenCalled();
    expect(ctx.scale).toHaveBeenCalledWith(-1, 1);
    expect(renderer).not.toHaveBeenCalled();
    expect(ctx.arc).not.toHaveBeenCalled();
    controller.abort();
    session.stop();
    expect(track.stop).toHaveBeenCalledOnce();
    expect(vision.close).toHaveBeenCalledOnce();
  });
  it("delegates a draggable manual rectangle to the portrait renderer on model failure", async () => {
    vision.create.mockRejectedValueOnce(new Error("model failed"));
    const status = vi.fn();
    const session = await startCamera(new AbortController().signal, status);
    await flush();
    expect(status).toHaveBeenLastCalledWith("manual");
    session.draw(ctx, 1000, 600, {
      ...opts,
      manual: { x: 0.6, y: 0.5 },
      clarity: 2,
    });
    expect(renderer).toHaveBeenCalledWith(
      ctx,
      1000,
      600,
      { image: video, width: 1280, height: 720, mirror: true },
      [
        { x: 0.37, y: 0.26 },
        { x: 0.83, y: 0.26 },
        { x: 0.83, y: 0.74 },
        { x: 0.37, y: 0.74 },
      ],
      { ...opts, clarity: 1 }
    );
    expect(ctx.clip).not.toHaveBeenCalled();
    expect(ctx.restore.mock.calls.length).toBe(ctx.save.mock.calls.length);
    session.stop();
  });
  it("falls back to manual after three detection exceptions", async () => {
    vision.detect.mockImplementation(() => {
      throw new Error("inference failed");
    });
    const status = vi.fn();
    const session = await startCamera(new AbortController().signal, status);
    await flush();
    for (let i = 0; i < 3; i++) frame(session);
    expect(status).toHaveBeenLastCalledWith("manual");
    expect(vision.close).toHaveBeenCalledOnce();
    session.stop();
  });
  it("requires sustained two-hand spread and clears immediately with no hands", async () => {
    vision.detect.mockReturnValue({ landmarks: [hand(), hand(true)] });
    const status = vi.fn();
    const session = await startCamera(new AbortController().signal, status);
    await flush();
    frame(session);
    expect(renderer).not.toHaveBeenCalled();
    expect(ctx.arc).toHaveBeenCalledTimes(10);
    for (let i = 0; i < 3; i++) frame(session);
    expect(status).toHaveBeenLastCalledWith("tracking");
    expect(renderer).toHaveBeenCalled();
    renderer.mockClear();
    ctx.arc.mockClear();
    vision.detect.mockReturnValue({ landmarks: [] });
    frame(session);
    expect(status).toHaveBeenLastCalledWith("seeking");
    expect(renderer).not.toHaveBeenCalled();
    expect(ctx.arc).not.toHaveBeenCalled();
    session.stop();
  });
  it("shows all detected tips without an activated polygon and can hide feedback", async () => {
    vision.detect.mockReturnValue({ landmarks: [hand()] });
    const session = await startCamera(new AbortController().signal, vi.fn());
    await flush();
    frame(session);
    expect(ctx.arc).toHaveBeenCalledTimes(5);
    expect(ctx.fillText).toHaveBeenCalledWith(
      "A",
      expect.any(Number),
      expect.any(Number)
    );
    expect(ctx.arc.mock.calls.map((call: number[]) => call[2])).toEqual([
      5.5, 5.5, 3, 3, 3,
    ]);
    expect(renderer).not.toHaveBeenCalled();
    ctx.arc.mockClear();
    ctx.fillText.mockClear();
    session.draw(ctx, 960, 540, { ...opts, showTips: false });
    expect(ctx.arc).not.toHaveBeenCalled();
    expect(ctx.fillText).not.toHaveBeenCalled();
    session.stop();
  });
  it("draws native feed first, portrait second and feedback last without camera clipping", async () => {
    const { session } = await tracking();
    ctx.drawImage.mockClear();
    renderer.mockClear();
    ctx.arc.mockClear();
    frame(session);
    expect(ctx.drawImage.mock.invocationCallOrder[0]).toBeLessThan(
      renderer.mock.invocationCallOrder[0]
    );
    expect(renderer.mock.invocationCallOrder[0]).toBeLessThan(
      ctx.arc.mock.invocationCallOrder[0]
    );
    expect(ctx.clip).not.toHaveBeenCalled();
    session.stop();
  });
  it("keeps stable palm labels when detector hand order changes", async () => {
    const { session } = await tracking();
    ctx.fillText.mockClear();
    frame(session);
    const labels = ctx.fillText.mock.calls.map((c: unknown[]) => [...c]);
    ctx.fillText.mockClear();
    vision.detect.mockReturnValue({ landmarks: [hand(true), hand()] });
    frame(session);
    expect(ctx.fillText.mock.calls).toEqual(labels);
    session.stop();
  });
  it("recovers from a one-hand dropout but never retains a ghost indefinitely", async () => {
    const { session, status } = await tracking();
    vision.detect.mockReturnValue({ landmarks: [hand()] });
    renderer.mockClear();
    frame(session, 40);
    expect(renderer).toHaveBeenCalled();
    vision.detect.mockReturnValue({ landmarks: [hand(), hand(true)] });
    frame(session, 40);
    expect(status).toHaveBeenLastCalledWith("tracking");
    vision.detect.mockReturnValue({ landmarks: [hand()] });
    renderer.mockClear();
    frame(session, 221);
    expect(renderer).not.toHaveBeenCalled();
    expect(status).toHaveBeenLastCalledWith("seeking");
    session.stop();
  });
  it("expires tracking and dots when video stops producing frames", async () => {
    const { session, status } = await tracking();
    const count = vision.detect.mock.calls.length;
    renderer.mockClear();
    ctx.arc.mockClear();
    vi.advanceTimersByTime(221);
    session.draw(ctx, 960, 540, opts);
    expect(vision.detect).toHaveBeenCalledTimes(count);
    expect(renderer).not.toHaveBeenCalled();
    expect(ctx.arc).not.toHaveBeenCalled();
    expect(status).toHaveBeenLastCalledWith("seeking");
    session.stop();
  });
  it("attempts near 30 Hz only on new frames", async () => {
    const session = await startCamera(new AbortController().signal, vi.fn());
    await flush();
    frame(session, 34);
    const count = vision.detect.mock.calls.length;
    vi.advanceTimersByTime(34);
    session.draw(ctx, 960, 540, opts);
    expect(vision.detect).toHaveBeenCalledTimes(count);
    frame(session, 1);
    expect(vision.detect).toHaveBeenCalledTimes(count + 1);
    frame(session, 10);
    expect(vision.detect).toHaveBeenCalledTimes(count + 1);
    frame(session, 24);
    expect(vision.detect).toHaveBeenCalledTimes(count + 2);
    session.stop();
  });
  it("accepts fingertips near source edges and uses cover-cropped display coordinates", async () => {
    const left = hand();
    const right = hand(true);
    left[8].x = 0.005;
    right[8].x = 0.995;
    left[4].x = 0.16;
    right[4].x = 0.84;
    left[3] = { ...left[3], x: 0.18, y: 0.64 };
    right[3] = { ...right[3], x: 0.82, y: 0.64 };
    vision.detect.mockReturnValue({ landmarks: [left, right] });
    const status = vi.fn();
    const session = await startCamera(new AbortController().signal, status);
    await flush();
    for (let i = 0; i < 4; i++) frame(session, 40, opts, 540, 960);
    expect(status).toHaveBeenLastCalledWith("tracking");
    const polygon = renderer.mock.calls.at(-1)![4] as {
      x: number;
      y: number;
    }[];
    expect(polygon.some(p => p.x < 0)).toBe(true);
    expect(polygon.some(p => p.x > 1)).toBe(true);
    expect(polygon.some(p => p.y === 0.25)).toBe(true);
    session.stop();
  });
  it("fits calibration only from genuine stable two-hand frames and supports recalibration", async () => {
    const { session, calibration } = await tracking();
    expect(calibration).toHaveBeenCalledWith("idle");
    session.calibrate();
    expect(calibration).toHaveBeenLastCalledWith("collecting");
    for (let i = 0; i < 17; i++) frame(session);
    expect(calibration).toHaveBeenLastCalledWith("collecting");
    frame(session);
    expect(calibration).toHaveBeenLastCalledWith("ready");
    vi.advanceTimersByTime(8000);
    expect(calibration).toHaveBeenLastCalledWith("ready");
    session.calibrate();
    expect(calibration).toHaveBeenLastCalledWith("collecting");
    for (let i = 0; i < 18; i++) frame(session);
    expect(calibration).toHaveBeenLastCalledWith("ready");
    session.stop();
  });
  it.each([
    { name: "no hands", landmarks: [] },
    { name: "one hand", landmarks: [hand()] },
  ])("rejects calibration with $name", async ({ landmarks }) => {
    vision.detect.mockReturnValue({ landmarks });
    const calibration = vi.fn();
    const session = await startCamera(
      new AbortController().signal,
      vi.fn(),
      calibration
    );
    await flush();
    session.calibrate();
    for (let i = 0; i < 30; i++) frame(session);
    expect(calibration).toHaveBeenLastCalledWith("collecting");
    vi.advanceTimersByTime(8000);
    expect(calibration).toHaveBeenLastCalledWith("retry");
    session.stop();
  });
  it("times out without draw calls and succeeds after retry", async () => {
    const { session, calibration } = await tracking();
    session.calibrate();
    vi.advanceTimersByTime(8000);
    expect(calibration).toHaveBeenLastCalledWith("retry");
    session.calibrate();
    for (let i = 0; i < 18; i++) frame(session);
    expect(calibration).toHaveBeenLastCalledWith("ready");
    session.stop();
  });
  it("does not count duplicate video frames toward calibration and cancels callbacks on stop", async () => {
    const { session, calibration } = await tracking();
    session.calibrate();
    for (let i = 0; i < 25; i++) {
      vi.advanceTimersByTime(40);
      session.draw(ctx, 960, 540, opts);
    }
    expect(calibration).toHaveBeenLastCalledWith("collecting");
    session.stop();
    const count = calibration.mock.calls.length;
    session.calibrate();
    vi.advanceTimersByTime(9000);
    expect(calibration).toHaveBeenCalledTimes(count);
  });
  it("only fetches the local model and never uploads camera frames", async () => {
    const { session } = await tracking();
    session.calibrate();
    for (let i = 0; i < 18; i++) frame(session);
    expect(fetch).toHaveBeenCalledOnce();
    const [url, request] = vi.mocked(fetch).mock.calls[0];
    expect(String(url)).toContain("hand_landmarker.task");
    expect(request).toEqual({ signal: expect.any(AbortSignal) });
    expect(vision.detect).toHaveBeenCalledWith(video, expect.any(Number));
    session.stop();
  });
  it("closes a detector which finishes initializing after abort", async () => {
    let finish: any;
    vision.create.mockReturnValue(
      new Promise(resolve => {
        finish = resolve;
      })
    );
    const controller = new AbortController();
    const status = vi.fn();
    const session = await startCamera(controller.signal, status);
    await flush();
    controller.abort();
    finish({ detectForVideo: vision.detect, close: vision.close });
    await flush();
    expect(vision.close).toHaveBeenCalledOnce();
    expect(track.stop).toHaveBeenCalledOnce();
    expect(status).toHaveBeenLastCalledWith("loading");
    session.stop();
  });
  it("makes manual mode usable after model timeout and closes a late detector", async () => {
    let finish: any;
    vision.create.mockReturnValue(
      new Promise(resolve => {
        finish = resolve;
      })
    );
    const status = vi.fn();
    const session = await startCamera(new AbortController().signal, status);
    await flush();
    vi.advanceTimersByTime(25001);
    expect(status).toHaveBeenLastCalledWith("manual");
    frame(session);
    expect(renderer).toHaveBeenCalled();
    finish({ detectForVideo: vision.detect, close: vision.close });
    await flush();
    expect(vision.close).toHaveBeenCalledOnce();
    expect(status).toHaveBeenLastCalledWith("manual");
    session.stop();
  });
  it.each(["ended", "error"])(
    "stops and notifies once on terminal video %s",
    async event => {
      const interrupted = vi.fn();
      const calibration = vi.fn();
      const session = await startCamera(
        new AbortController().signal,
        vi.fn(),
        calibration,
        interrupted
      );
      await flush();
      session.calibrate();
      video.dispatchEvent(new Event(event));
      expect(interrupted).toHaveBeenCalledOnce();
      expect(track.stop).toHaveBeenCalledOnce();
      expect(vision.close).toHaveBeenCalledOnce();
      expect(video.srcObject).toBeNull();
      const count = calibration.mock.calls.length;
      video.dispatchEvent(new Event(event));
      track.dispatchEvent(new Event("ended"));
      session.stop();
      vi.advanceTimersByTime(9000);
      expect(calibration).toHaveBeenCalledTimes(count);
      expect(interrupted).toHaveBeenCalledOnce();
      ctx.drawImage.mockClear();
      session.draw(ctx, 960, 540, opts);
      expect(ctx.drawImage).not.toHaveBeenCalled();
    }
  );
  it("tolerates transient mute, handles track-ended, and removes listeners on ordinary stop", async () => {
    const interrupted = vi.fn();
    const session = await startCamera(
      new AbortController().signal,
      vi.fn(),
      undefined,
      interrupted
    );
    await flush();
    track.dispatchEvent(new Event("mute"));
    frame(session);
    expect(interrupted).not.toHaveBeenCalled();
    expect(ctx.drawImage).toHaveBeenCalled();
    track.dispatchEvent(new Event("unmute"));
    track.dispatchEvent(new Event("ended"));
    expect(interrupted).toHaveBeenCalledOnce();
    expect(track.stop).toHaveBeenCalledOnce();
    const next = await startCamera(
      new AbortController().signal,
      vi.fn(),
      undefined,
      interrupted
    );
    await flush();
    next.stop();
    track.dispatchEvent(new Event("ended"));
    video.dispatchEvent(new Event("error"));
    expect(interrupted).toHaveBeenCalledOnce();
  });
});
describe("gesture measurements and guardrails", () => {
  it("corrects aspect ratio consistently when a hand is encoded in another aspect", () => {
    const original = hand();
    const narrow = original.map(p => ({ ...p, x: p.x * 2 }));
    expect(measureHand(original, 2)!.ratio).toBeCloseTo(
      measureHand(narrow, 1)!.ratio,
      10
    );
  });
  it("uses calibration to personalize tolerance within hard guardrails", () => {
    const fit = new GestureCalibration();
    fit.start();
    for (let i = 0; i < 18; i++)
      fit.add([hand(), hand(true)], 1280 / 720, i * 40, true);
    expect(fit.status).toBe("ready");
    expect(fit.threshold).toBeGreaterThanOrEqual(0.45);
    expect(fit.threshold).toBeLessThanOrEqual(1.5);
    expect(fit.threshold).not.toBe(0.7);
    fit.cancel();
  });
  it("accepts a short stable hold at 10Hz without an 18-frame throughput requirement", () => {
    const fit = new GestureCalibration();
    fit.start();
    for (let i = 0; i < 7; i++)
      fit.add([hand(), hand(true)], 16 / 9, i * 100, true);
    expect(fit.status).toBe("collecting");
    fit.add([hand(), hand(true)], 16 / 9, 700, true);
    expect(fit.status).toBe("ready");
    fit.cancel();
  });
  it("rejects discontinuous samples and restarts a stable hold after a long frame gap", () => {
    const fit = new GestureCalibration();
    fit.start();
    for (let i = 0; i < 7; i++)
      fit.add([hand(), hand(true)], 16 / 9, i * 100, true);
    fit.add([hand(), hand(true)], 16 / 9, 1100, true);
    expect(fit.status).toBe("collecting");
    for (let i = 1; i < 8; i++)
      fit.add([hand(), hand(true)], 16 / 9, 1100 + i * 100, true);
    expect(fit.status).toBe("ready");
    fit.cancel();
  });
  it("rejects fists, duplicates, nonfinite landmarks, and moving calibration poses", () => {
    const fist = hand();
    fist[4] = { ...fist[8] };
    expect(measureHand(fist, 16 / 9)!.open).toBe(false);
    const broken = hand();
    broken[8].x = NaN;
    expect(measureHand(broken, 16 / 9)).toBeUndefined();
    const fit = new GestureCalibration();
    fit.start();
    for (let i = 0; i < 30; i++)
      fit.add([hand(), hand()], 16 / 9, i * 40, true);
    expect(fit.status).toBe("collecting");
    for (let i = 0; i < 30; i++)
      fit.add(
        [hand(false, i % 2 ? 0.06 : 0), hand(true)],
        16 / 9,
        i * 40,
        true
      );
    expect(fit.status).toBe("collecting");
    fit.cancel();
  });
});
