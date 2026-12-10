import type { HandLandmarker } from "@mediapipe/tasks-vision";
import { renderPortraitWindow } from "./filters";
import {
  GestureCalibration,
  measureHand,
  type CalibrationStatus,
} from "./gesture";
// Relative npm asset imports avoid package export restrictions; Vite emits hashed,
// same-origin URLs. Keep the two runtimes in npm, not duplicated in public/.
import simdLoader from "../../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url";
import simdBinary from "../../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm?url";
import plainLoader from "../../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.js?url";
import plainBinary from "../../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.wasm?url";
// Official float16/v1 bundle (palm detector + 21-point hand model):
// https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task
// SHA-256: fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1
import modelUrl from "./assets/hand_landmarker.task?url";

export interface CameraSession {
  /** CSS-pixel dimensions; preserves the caller's devicePixelRatio transform. */
  draw(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    opts: {
      palette: string;
      density: number;
      motion: boolean;
      time: number;
      /** Fraction of original portrait detail, in [0, 1]. */
      clarity?: number;
      /** Fingertip/palm feedback is shown by default, independent of activation. */
      showTips?: boolean;
      /** Manual rectangle center in normalized, mirrored display coordinates. */
      manual?: { x: number; y: number };
    }
  ): void;
  /** Fit gesture tolerance to a stable, ordinary two-handed open frame. */
  calibrate(): void;
  stop(): void;
}

type Status = "loading" | "seeking" | "tracking" | "manual";
type Point = { x: number; y: number };
const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const abortError = () =>
  new DOMException("Camera session aborted", "AbortError");

/** Race non-cancellable browser work, disposing resources that arrive after abort. */
function abortable<T>(
  promise: Promise<T>,
  signal: AbortSignal,
  late?: (value: T) => void
): Promise<T> {
  return new Promise((resolve, reject) => {
    let ended = false;
    const abort = () => {
      if (ended) return;
      ended = true;
      signal.removeEventListener("abort", abort);
      reject(abortError());
    };
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    promise.then(
      value => {
        if (ended) {
          late?.(value);
          return;
        }
        ended = true;
        signal.removeEventListener("abort", abort);
        resolve(value);
      },
      error => {
        if (ended) return;
        ended = true;
        signal.removeEventListener("abort", abort);
        reject(error);
      }
    );
  });
}

function hull(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (a: Point, b: Point, c: Point) =>
    (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const half = (items: Point[]) => {
    const out: Point[] = [];
    for (const p of items) {
      while (
        out.length >= 2 &&
        cross(out[out.length - 2], out[out.length - 1], p) <= 0
      )
        out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

function area(points: Point[]): number {
  return (
    Math.abs(
      points.reduce((a, p, i) => {
        const q = points[(i + 1) % points.length];
        return a + p.x * q.y - p.y * q.x;
      }, 0)
    ) / 2
  );
}

/** Call only from an explicit user action. No camera request occurs on import. */
export async function startCamera(
  signal: AbortSignal,
  onStatus: (s: Status) => void,
  onCalibration?: (s: CalibrationStatus) => void,
  onInterrupt?: () => void
): Promise<CameraSession> {
  if (signal.aborted) throw abortError();
  if (!navigator.mediaDevices?.getUserMedia)
    throw new Error("Camera requires HTTPS and a supported browser.");
  let stopped = false;
  let stream: MediaStream | undefined;
  let detector: HandLandmarker | undefined;
  let status: Status = "loading";
  let removeInterruptListeners = () => {};
  const lifetime = new AbortController();
  const video = document.createElement("video");
  video.muted = true;
  video.autoplay = true;
  video.playsInline = true;
  const calibration = new GestureCalibration(onCalibration);
  const setStatus = (next: Status) => {
    if (!stopped && status !== next) {
      status = next;
      onStatus(next);
    }
  };
  const closeDetector = (task: HandLandmarker) => {
    try {
      task.close();
    } catch {
      /* already closed */
    }
  };
  const stopTracks = (s: MediaStream) => s.getTracks().forEach(t => t.stop());
  const stop = () => {
    if (stopped) return;
    stopped = true;
    lifetime.abort();
    signal.removeEventListener("abort", stop);
    removeInterruptListeners();
    calibration.cancel();
    if (detector) closeDetector(detector);
    detector = undefined;
    if (stream) stopTracks(stream);
    video.pause();
    video.srcObject = null;
  };
  signal.addEventListener("abort", stop, { once: true });
  try {
    onStatus("loading");
    onCalibration?.("idle");
    // getUserMedia itself is not cancellable: late permission grants are stopped.
    stream = await abortable(
      navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: "user",
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30, max: 30 },
        },
      }),
      lifetime.signal,
      stopTracks
    );
    if (stopped) {
      stopTracks(stream);
      throw abortError();
    }
    video.srcObject = stream;
    const ready = new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        video.removeEventListener("loadeddata", loaded);
        video.removeEventListener("error", failed);
        lifetime.signal.removeEventListener("abort", cancelled);
      };
      const loaded = () => {
        cleanup();
        resolve();
      };
      const failed = () => {
        cleanup();
        reject(new Error("Camera video could not be started."));
      };
      const cancelled = () => {
        cleanup();
        reject(abortError());
      };
      const timer = setTimeout(failed, 15000);
      video.addEventListener("loadeddata", loaded, { once: true });
      video.addEventListener("error", failed, { once: true });
      lifetime.signal.addEventListener("abort", cancelled, { once: true });
      if (video.readyState >= 2) loaded();
    });
    // Attach the readiness rejection handler before awaiting play.
    await abortable(Promise.all([ready, video.play()]), lifetime.signal);
    if (stopped) throw abortError();
  } catch (error) {
    stop();
    throw error;
  }

  const interrupted = () => {
    if (stopped) return;
    stop();
    onInterrupt?.();
  };
  const cameraTracks = stream.getVideoTracks?.() ?? stream.getTracks();
  cameraTracks.forEach(track => track.addEventListener?.("ended", interrupted));
  stream.addEventListener?.("inactive", interrupted);
  video.addEventListener("ended", interrupted);
  video.addEventListener("error", interrupted);
  // A transient track mute can recover normally; only terminal events stop us.
  removeInterruptListeners = () => {
    cameraTracks.forEach(track =>
      track.removeEventListener?.("ended", interrupted)
    );
    stream?.removeEventListener?.("inactive", interrupted);
    video.removeEventListener("ended", interrupted);
    video.removeEventListener("error", interrupted);
  };

  let polygon: Point[] | undefined;
  let validSince = 0;
  let lastValid = 0;
  let lastDetection = -Infinity;
  let lastVideoTime = -1;
  let failures = 0;
  let lastSize = "";
  let feedback: { palm: Point; tips: Point[]; label: number }[] = [];
  let lastFeedback = -Infinity;
  let initExpired = false;
  const failToManual = () => {
    polygon = undefined;
    validSince = 0;
    feedback = [];
    if (detector) closeDetector(detector);
    detector = undefined;
    setStatus("manual");
  };
  // Return a usable feed while the local model loads, not a long blocked start.
  const modelTimeout = setTimeout(() => {
    initExpired = true;
    if (!stopped && !detector) failToManual();
  }, 25000);
  lifetime.signal.addEventListener("abort", () => clearTimeout(modelTimeout), {
    once: true,
  });
  void (async () => {
    try {
      const { FilesetResolver, HandLandmarker } = await import(
        "@mediapipe/tasks-vision"
      );
      if (stopped || initExpired) return;
      const simd = await FilesetResolver.isSimdSupported();
      const response = await fetch(modelUrl, { signal: lifetime.signal });
      if (!response.ok)
        throw new Error(`Hand model unavailable (${response.status})`);
      const modelAssetBuffer = new Uint8Array(await response.arrayBuffer());
      if (stopped || initExpired) return;
      const task = await HandLandmarker.createFromOptions(
        {
          wasmLoaderPath: simd ? simdLoader : plainLoader,
          wasmBinaryPath: simd ? simdBinary : plainBinary,
        },
        {
          baseOptions: { modelAssetBuffer, delegate: "CPU" },
          runningMode: "VIDEO",
          numHands: 2,
          minHandDetectionConfidence: 0.65,
          minHandPresenceConfidence: 0.65,
          minTrackingConfidence: 0.6,
        }
      );
      if (stopped || initExpired) {
        closeDetector(task);
        return;
      }
      detector = task;
      setStatus("seeking");
    } catch {
      if (!stopped) failToManual();
    } finally {
      clearTimeout(modelTimeout);
    }
  })();

  function drawFeed(ctx: CanvasRenderingContext2D, w: number, h: number) {
    const scale = Math.max(w / video.videoWidth, h / video.videoHeight);
    const dw = video.videoWidth * scale;
    const dh = video.videoHeight * scale;
    ctx.save();
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, (w - dw) / 2, (h - dh) / 2, dw, dh);
    ctx.restore();
    return { dw, dh };
  }

  const session: CameraSession = {
    stop,
    calibrate() {
      if (!stopped) calibration.start();
    },
    draw(ctx, w, h, opts) {
      if (
        stopped ||
        !Number.isFinite(w) ||
        !Number.isFinite(h) ||
        w <= 0 ||
        h <= 0 ||
        video.readyState < 2 ||
        !video.videoWidth
      )
        return;
      // Isolate all canvas state and honor the incoming DPR transform.
      ctx.save();
      try {
        const { dw, dh } = drawFeed(ctx, w, h);
        const size = `${w}:${h}:${video.videoWidth}:${video.videoHeight}`;
        if (size !== lastSize) {
          polygon = undefined;
          feedback = [];
          validSince = 0;
          lastSize = size;
        }
        const now = performance.now();
        const project = (p: Point): Point => ({
          x: ((1 - p.x) * dw + (w - dw) / 2) / w,
          y: (p.y * dh + (h - dh) / 2) / h,
        });
        // At most one attempt per fresh camera frame, capped near 30 Hz.
        if (
          detector &&
          now - lastDetection >= 30 &&
          video.currentTime !== lastVideoTime
        ) {
          lastDetection = now;
          lastVideoTime = video.currentTime;
          try {
            const result = detector.detectForVideo(video, now);
            failures = 0;
            const hands = result.landmarks;
            const aspect = video.videoWidth / video.videoHeight;
            const measurements = hands.map(hand => measureHand(hand, aspect));
            const seen = hands
              .filter(
                hand =>
                  hand.length === 21 &&
                  hand.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))
              )
              .map(hand => ({
                palm: project({
                  x: (hand[0].x + hand[9].x) / 2,
                  y: (hand[0].y + hand[9].y) / 2,
                }),
                tips: [4, 8, 12, 16, 20].map(i => project(hand[i])),
                label: 0,
              }))
              .sort((a, b) => a.palm.x - b.palm.x);
            // Nearest-palm assignment keeps A/B stable when MediaPipe swaps result order.
            if (seen.length === 2 && feedback.length === 2) {
              const same =
                distance(seen[0].palm, feedback[0].palm) +
                distance(seen[1].palm, feedback[1].palm);
              const swap =
                distance(seen[0].palm, feedback[1].palm) +
                distance(seen[1].palm, feedback[0].palm);
              seen.forEach((hand, i) => {
                hand.label = feedback[swap < same ? 1 - i : i].label;
              });
            } else if (seen.length === 1 && feedback.length) {
              seen[0].label = [...feedback].sort(
                (a, b) =>
                  distance(a.palm, seen[0].palm) -
                  distance(b.palm, seen[0].palm)
              )[0].label;
            } else
              seen.forEach((hand, i) => {
                hand.label = i;
              });
            feedback = seen;
            lastFeedback = now;
            let candidate: Point[] | undefined;
            let calibrationFrame = false;
            if (
              hands.length === 2 &&
              measurements.every(m => m?.open) &&
              distance(measurements[0]!.center, measurements[1]!.center) > 0.12
            ) {
              const tips = hands
                .flatMap(hand => [hand[4], hand[8]])
                .map(project);
              const quad = hull(tips);
              // Near-edge landmarks are valid; clipping belongs to the portrait renderer.
              if (
                quad.length === 4 &&
                area(quad) > 0.012 &&
                quad.every((p, i) => distance(p, quad[(i + 1) % 4]) > 0.035)
              ) {
                calibrationFrame = true;
                if (measurements.every(m => m!.ratio >= calibration.threshold))
                  candidate = quad;
              }
            }
            calibration.add(hands, aspect, now, calibrationFrame);
            if (!candidate) {
              validSince = 0;
              // No hands means a raw feed immediately; a partial miss has a short grace period.
              if (!hands.length || now - lastValid > 220) polygon = undefined;
              if (!polygon) setStatus("seeking");
            } else {
              if (!validSince) validSince = now;
              if (polygon) {
                const previous = polygon;
                let best = candidate;
                let bestCost = Infinity;
                for (let shift = 0; shift < 4; shift++) {
                  const order = candidate.map(
                    (_, i) => candidate![(i + shift) % 4]
                  );
                  const cost = order.reduce(
                    (sum, p, i) => sum + distance(p, previous[i]) ** 2,
                    0
                  );
                  if (cost < bestCost) {
                    best = order;
                    bestCost = cost;
                  }
                }
                const alpha =
                  1 - Math.exp(-Math.min(now - lastValid, 150) / 45);
                polygon = best.map((p, i) => ({
                  x: previous[i].x + (p.x - previous[i].x) * alpha,
                  y: previous[i].y + (p.y - previous[i].y) * alpha,
                }));
              } else if (now - validSince >= 70) polygon = candidate;
              lastValid = now;
              if (polygon) setStatus("tracking");
            }
          } catch {
            calibration.add(
              [],
              video.videoWidth / video.videoHeight,
              now,
              false
            );
            validSince = 0;
            if (++failures >= 3) failToManual();
          }
        }
        // Paused video and missed inference can never retain an indefinite ghost.
        if (polygon && now - lastValid > 220) {
          polygon = undefined;
          validSince = 0;
          setStatus("seeking");
        }
        if (now - lastFeedback > 220) feedback = [];
        let window = polygon;
        if (status === "manual") {
          const x = clamp(
            Number.isFinite(opts.manual?.x) ? opts.manual!.x : 0.5,
            0.24,
            0.76
          );
          const y = clamp(
            Number.isFinite(opts.manual?.y) ? opts.manual!.y : 0.5,
            0.25,
            0.75
          );
          window = [
            { x: x - 0.23, y: y - 0.24 },
            { x: x + 0.23, y: y - 0.24 },
            { x: x + 0.23, y: y + 0.24 },
            { x: x - 0.23, y: y + 0.24 },
          ];
        }
        if (window) {
          renderPortraitWindow(
            ctx,
            w,
            h,
            {
              image: video,
              width: video.videoWidth,
              height: video.videoHeight,
              mirror: true,
            },
            window,
            {
              palette: opts.palette,
              density: opts.density,
              motion: opts.motion,
              time: opts.time,
              clarity: Number.isFinite(opts.clarity)
                ? clamp(opts.clarity!)
                : undefined,
            }
          );
        }
        // Feedback is drawn AFTER the renderer restores its clipping, even without a window.
        if (opts.showTips !== false && feedback.length) {
          ctx.fillStyle = "#d9f99d";
          ctx.strokeStyle = "#10231b";
          ctx.lineWidth = 1.5;
          ctx.globalAlpha = 1;
          ctx.font = "12px ui-monospace, monospace";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          for (const hand of feedback) {
            for (const [index, tip] of hand.tips.entries()) {
              if (tip.x < 0 || tip.x > 1 || tip.y < 0 || tip.y > 1) continue;
              ctx.beginPath();
              // Thumb/index are the frame corners; other detected tips are quieter.
              ctx.arc(
                tip.x * w,
                tip.y * h,
                index < 2 ? 5.5 : 3,
                0,
                Math.PI * 2
              );
              ctx.fill();
              ctx.stroke();
            }
            if (
              hand.palm.x >= 0 &&
              hand.palm.x <= 1 &&
              hand.palm.y >= 0 &&
              hand.palm.y <= 1
            ) {
              const x = clamp(hand.palm.x * w, 12, Math.max(12, w - 12));
              const y = clamp(hand.palm.y * h, 12, Math.max(12, h - 12));
              ctx.fillText(hand.label === 0 ? "A" : "B", x, y);
            }
          }
        }
      } finally {
        ctx.restore();
      }
    },
  };
  return session;
}
