import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { drawTree } from "./tree";
import { drawPortraitDemo } from "./demo";
import { PORTRAIT_URL } from "./lenses";
import type { CameraSession } from "./camera";
export type SurfaceApi = { save: () => Promise<void>; reset: () => void };
type Props = {
  palette: string;
  density: number;
  motion: boolean;
  cam: CameraSession | null;
  manual: boolean;
  clarity: number;
  showTips: boolean;
  tree: boolean;
};
const initial = { x: 0.53, y: 0.49 };
const clamp = (v: number) => Math.max(0.1, Math.min(0.9, v));
export const Surface = forwardRef<SurfaceApi, Props>(
  function Surface(props, ref) {
    const canvas = useRef<HTMLCanvasElement>(null),
      latest = useRef(props),
      pos = useRef({ ...initial }),
      drag = useRef<{
        id: number;
        x: number;
        y: number;
        px: number;
        py: number;
      } | null>(null),
      dirty = useRef(true),
      photo = useRef<HTMLImageElement | null>(null);
    const [imageStatus, setImageStatus] = useState<
      "loading" | "ready" | "error"
    >("loading");
    const [attempt, retry] = useState(0);
    latest.current = props;
    useEffect(() => {
      dirty.current = true;
    }, [
      props.palette,
      props.density,
      props.motion,
      props.cam,
      props.manual,
      props.tree,
      props.clarity,
      props.showTips,
    ]);
    useEffect(() => {
      let alive = true;
      const img = new Image();
      img.crossOrigin = "anonymous";
      let triedFallback = false;
      setImageStatus("loading");
      img.onload = () => {
        if (!alive) return;
        photo.current = img;
        dirty.current = true;
        setImageStatus("ready");
      };
      img.onerror = () => {
        if (!alive) return;
        if (!triedFallback) {
          triedFallback = true;
          img.src = PORTRAIT_URL;
        } else setImageStatus("error");
      };
      img.src = PORTRAIT_URL;
      return () => {
        alive = false;
        img.onload = null;
        img.onerror = null;
      };
    }, [attempt]);
    useImperativeHandle(
      ref,
      () => ({
        reset() {
          pos.current = { ...initial };
          dirty.current = true;
        },
        async save() {
          const el = canvas.current;
          if (
            !el ||
            (!latest.current.cam && !latest.current.tree && !photo.current)
          )
            throw Error("No frame");
          const blob = await new Promise<Blob>((ok, no) =>
            el.toBlob(
              b => (b ? ok(b) : no(Error("Export failed"))),
              "image/png"
            )
          );
          const url = URL.createObjectURL(blob),
            a = document.createElement("a");
          a.href = url;
          a.download =
            "lens-" +
            latest.current.palette +
            "-" +
            new Date().toISOString().replace(/[:.]/g, "-") +
            ".png";
          document.body.append(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 60000);
        },
      }),
      []
    );
    useEffect(() => {
      const el = canvas.current!;
      const ctx = el.getContext("2d", { alpha: false });
      if (!ctx) return;
      let w = 0,
        h = 0,
        dpr = 1,
        raf = 0,
        last = 0,
        t = 0;
      function resize() {
        const r = el.getBoundingClientRect();
        w = r.width;
        h = r.height;
        dpr = Math.min(devicePixelRatio || 1, 2);
        el.width = Math.max(1, Math.round(w * dpr));
        el.height = Math.max(1, Math.round(h * dpr));
        dirty.current = true;
      }
      const ob = new ResizeObserver(resize);
      ob.observe(el);
      resize();
      function loop(now: number) {
        raf = requestAnimationFrame(loop);
        if (!ctx || w < 1 || h < 1 || document.hidden) return;
        const p = latest.current,
          dt = now - last;
        if (dt < 1000 / 30 && !dirty.current) return;
        if (!p.cam && (!p.motion || p.palette !== "noel") && !dirty.current) {
          last = now;
          return;
        }
        if (p.motion) t += Math.min(dt, 80) / 1000;
        last = now;
        dirty.current = false;
        const opts = {
          palette: p.palette,
          density: p.density,
          motion: p.motion,
          time: t,
          frame: pos.current,
          dragging: !!drag.current,
          clarity: p.clarity,
          showTips: p.showTips,
        };
        ctx.save();
        try {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          if (p.cam) p.cam.draw(ctx, w, h, { ...opts, manual: pos.current });
          else if (p.tree) drawTree(ctx, w, h, opts);
          else if (photo.current)
            drawPortraitDemo(ctx, w, h, photo.current, opts);
          else {
            ctx.fillStyle = "#252e28";
            ctx.fillRect(0, 0, w, h);
          }
        } finally {
          ctx.restore();
        }
      }
      raf = requestAnimationFrame(loop);
      return () => {
        cancelAnimationFrame(raf);
        ob.disconnect();
      };
    }, []);
    return (
      <>
        <canvas
          ref={canvas}
          tabIndex={0}
          role="img"
          aria-label="Interactive portrait lens. Drag the window or use the arrow keys."
          className={
            "art-canvas " + (!props.cam || props.manual ? "can-drag" : "")
          }
          onPointerDown={e => {
            if ((props.cam && !props.manual) || drag.current) return;
            e.currentTarget.focus({ preventScroll: true });
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = {
              id: e.pointerId,
              x: e.clientX,
              y: e.clientY,
              px: pos.current.x,
              py: pos.current.y,
            };
            dirty.current = true;
          }}
          onPointerMove={e => {
            const d = drag.current;
            if (!d || d.id !== e.pointerId) return;
            const r = e.currentTarget.getBoundingClientRect();
            pos.current = {
              x: clamp(d.px + (e.clientX - d.x) / r.width),
              y: clamp(d.py + (e.clientY - d.y) / r.height),
            };
            dirty.current = true;
          }}
          onPointerUp={() => {
            drag.current = null;
            dirty.current = true;
          }}
          onLostPointerCapture={() => {
            drag.current = null;
            dirty.current = true;
          }}
          onKeyDown={e => {
            if (props.cam && !props.manual) return;
            const shifts: Record<string, number[]> = {
                ArrowLeft: [-0.03, 0],
                ArrowRight: [0.03, 0],
                ArrowUp: [0, -0.03],
                ArrowDown: [0, 0.03],
              },
              s = shifts[e.key];
            if (s) {
              e.preventDefault();
              pos.current = {
                x: clamp(pos.current.x + s[0]),
                y: clamp(pos.current.y + s[1]),
              };
              dirty.current = true;
            }
          }}
        />
        {!props.cam && !props.tree && imageStatus !== "ready" && (
          <div className="image-status" role="status">
            {imageStatus === "loading" ? (
              "Loading portrait…"
            ) : (
              <button onClick={() => retry(n => n + 1)}>Reload portrait</button>
            )}
          </div>
        )}
      </>
    );
  }
);
