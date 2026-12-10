import type { NormalizedLandmark } from "@mediapipe/tasks-vision";

export type Point = { x: number; y: number };
export type CalibrationStatus = "idle" | "collecting" | "ready" | "retry";
export const clamp = (v: number, lo = 0, hi = 1) =>
  Math.max(lo, Math.min(hi, v));
export const distance = (a: Point, b: Point) =>
  Math.hypot(a.x - b.x, a.y - b.y);

export function measureHand(hand: NormalizedLandmark[], aspect: number) {
  if (
    hand.length !== 21 ||
    !hand.every(
      p =>
        Number.isFinite(p.x) &&
        Number.isFinite(p.y) &&
        p.x >= 0 &&
        p.x <= 1 &&
        p.y >= 0 &&
        p.y <= 1
    )
  )
    return;
  const pts = hand.map(p => ({ x: p.x * aspect, y: p.y }));
  // Palm length and width both help when a wrist is tilted toward the camera.
  const palm = (distance(pts[0], pts[9]) + distance(pts[5], pts[17])) / 2;
  if (palm < 0.025 || palm > 0.65) return;
  const ratio = distance(pts[4], pts[8]) / palm;
  // Broad extension checks replace the old narrow L-shape/angle requirement.
  const open =
    ratio >= 0.45 &&
    ratio <= 4.5 &&
    distance(pts[8], pts[0]) > distance(pts[6], pts[0]) * 1.02 &&
    distance(pts[4], pts[0]) > distance(pts[3], pts[0]) * 0.95;
  return {
    ratio,
    palm,
    open,
    center: { x: (pts[0].x + pts[9].x) / 2, y: (pts[0].y + pts[9].y) / 2 },
  };
}

/** Session-only tolerance fitting, not model training. No images are retained. */
export class GestureCalibration {
  status: CalibrationStatus = "idle";
  threshold = 0.7;
  private samples: {
    ratios: number[];
    palms: number[];
    centers: Point[];
    time: number;
  }[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  constructor(private notify?: (s: CalibrationStatus) => void) {}
  private set(status: CalibrationStatus) {
    this.status = status;
    this.notify?.(status);
  }
  start() {
    this.cancel();
    this.samples = [];
    this.set("collecting");
    this.timer = setTimeout(() => {
      this.samples = [];
      this.set("retry");
    }, 8000);
  }
  cancel() {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
  }
  add(
    hands: NormalizedLandmark[][],
    aspect: number,
    time: number,
    validFrame: boolean
  ) {
    if (this.status !== "collecting") return;
    const measured = hands.map(hand => measureHand(hand, aspect));
    if (
      !validFrame ||
      hands.length !== 2 ||
      measured.some(m => !m?.open) ||
      distance(measured[0]!.center, measured[1]!.center) < 0.12
    ) {
      this.samples = [];
      return;
    }
    const ordered = measured
      .map(m => m!)
      .sort((a, b) => a.center.x - b.center.x);
    const next = {
      ratios: ordered.map(m => m.ratio),
      palms: ordered.map(m => m.palm),
      centers: ordered.map(m => m.center),
      time,
    };
    const first = this.samples[0];
    const last = this.samples.at(-1);
    // A sustained pose, rather than many duplicate/stale frames or a moving gesture.
    if (
      first &&
      (time - last!.time > 350 ||
        next.ratios.some(
          (r, i) => Math.abs(r - first.ratios[i]) > first.ratios[i] * 0.18
        ) ||
        next.palms.some(
          (p, i) => Math.abs(p - first.palms[i]) > first.palms[i] * 0.2
        ) ||
        next.centers.some((p, i) => distance(p, first.centers[i]) > 0.045))
    )
      this.samples = [];
    this.samples.push(next);
    // Time-led acceptance: fast devices need a short hold; slower devices need
    // only eight fresh measurements, not a fixed 18-frame throughput target.
    if (this.samples.length >= 8 && time - this.samples[0].time >= 650) {
      const ratios = this.samples.flatMap(s => s.ratios).sort((a, b) => a - b);
      // Lower quantile permits normal asymmetry. Guardrails still reject pinches/fists.
      this.threshold = clamp(
        ratios[Math.floor(ratios.length * 0.2)] * 0.6,
        0.45,
        1.5
      );
      this.samples = [];
      this.cancel();
      this.set("ready");
    }
  }
}
