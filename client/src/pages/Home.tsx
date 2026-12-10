import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  ArrowDownToLine,
  ArrowUpRight,
  BookOpen,
  Camera,
  Check,
  Code2,
  Focus,
  ScanLine,
  Maximize,
  Minimize,
  MousePointer2,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  X,
  TreePine,
  UserRound,
} from "lucide-react";
import { Surface, type SurfaceApi } from "../studio/Surface";
import { lenses, type LensId } from "../studio/lenses";
import type { CameraSession } from "../studio/camera";
type Status = "demo" | "loading" | "seeking" | "tracking" | "manual";
type Calibration = "idle" | "collecting" | "ready" | "retry";
const statuses = {
  demo: "DEMO MODE",
  loading: "CONNECTING",
  seeking: "FINDING HANDS",
  tracking: "LIVE TRACKING",
  manual: "MANUAL WINDOW",
};
const hints = {
  demo: "Drag the lens",
  loading: "Connecting…",
  seeking: "Show both hands",
  tracking: "Move your fingertips to frame the shot",
  manual: "Drag the lens",
};
const calHelp = {
  idle: "Show both hands with your thumbs and index fingers spread, then select Calibrate.",
  collecting: "Keep both hands visible and hold your framing pose.",
  ready: "Calibrated for this camera session.",
  retry:
    "Keep both thumbs and index fingers visible, then select Calibrate and hold still.",
};
function Range({
  name,
  label,
  value,
  min,
  max,
  set,
  suffix = "",
}: {
  name: string;
  label: string;
  value: number;
  min: number;
  max: number;
  set: (n: number) => void;
  suffix?: string;
}) {
  return (
    <div className="range-box">
      <div className="setting-head">
        <label htmlFor={name}>{label}</label>
        <output htmlFor={name} className="number">
          {value}
          {suffix}
        </output>
      </div>
      <input
        aria-label={label}
        id={name}
        type="range"
        min={min}
        max={max}
        step="1"
        value={value}
        onChange={e => set(+e.target.value)}
        style={
          {
            "--range": ((value - min) * 100) / (max - min) + "%",
          } as CSSProperties
        }
      />
    </div>
  );
}
function Toggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: () => void;
}) {
  return (
    <div className="motion-row">
      <span>{label}</span>
      <button
        role="switch"
        aria-label={label}
        aria-checked={value}
        onClick={onChange}
        className={"toggle " + (value ? "on" : "")}
      >
        <i />
      </button>
    </div>
  );
}
function cameraError(e: any) {
  return e?.name === "NotAllowedError"
    ? "Camera access is blocked. Allow camera access in your browser or open Preview in its own window."
    : e?.name === "NotFoundError"
      ? "No camera found. You can still try all five lenses on the demo portrait."
      : e?.name === "NotReadableError"
        ? "The camera is busy. Close other apps using it and try again."
        : "The camera could not start. Open the site over HTTPS or use the demo portrait.";
}
export default function Home() {
  const [id, setId] = useState<LensId>("noel"),
    [density, setDensity] = useState(60),
    [originalDetail, setOriginalDetail] = useState<Record<LensId, number>>({
      noel: 32,
      dots: 16,
      ripple: 0,
      bricks: 12,
      blue: 0,
    }),
    [tree, setTree] = useState(false),
    [motion, setMotion] = useState(
      () => !matchMedia("(prefers-reduced-motion: reduce)").matches
    ),
    [tips, setTips] = useState(true),
    [cal, setCal] = useState<Calibration>("idle"),
    [cam, setCam] = useState<CameraSession | null>(null),
    [status, setStatus] = useState<Status>("demo"),
    [err, setErr] = useState(""),
    [guide, setGuide] = useState(false),
    [expanded, setExpanded] = useState(false),
    [saved, setSaved] = useState("");
  const surface = useRef<SurfaceApi>(null),
    session = useRef<CameraSession | null>(null),
    controller = useRef<AbortController | null>(null),
    dialog = useRef<HTMLDialogElement>(null),
    timer = useRef<ReturnType<typeof setTimeout> | null>(null),
    expandBtn = useRef<HTMLButtonElement>(null);
  const lens = lenses.find(l => l.id === id)!,
    clarity = originalDetail[id],
    index = String(lenses.indexOf(lens) + 1).padStart(2, "0"),
    isTree = tree && id === "noel" && !cam;
  useEffect(
    () => () => {
      controller.current?.abort();
      session.current?.stop();
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );
  useEffect(() => {
    const el = dialog.current;
    if (guide && !el?.open) el?.showModal();
    if (!guide && el?.open) el.close();
  }, [guide]);
  useEffect(() => {
    if (!expanded) return;
    const old = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setExpanded(false);
        expandBtn.current?.focus();
      }
    };
    window.addEventListener("keydown", key);
    return () => {
      document.body.style.overflow = old;
      window.removeEventListener("keydown", key);
    };
  }, [expanded]);
  function stop() {
    controller.current?.abort();
    controller.current = null;
    session.current?.stop();
    session.current = null;
    setCam(null);
    setCal("idle");
    setStatus("demo");
    setErr("");
  }
  async function camera() {
    if (controller.current || cam) {
      stop();
      return;
    }
    const ac = new AbortController();
    controller.current = ac;
    setStatus("loading");
    setCal("idle");
    setErr("");
    try {
      const { startCamera } = await import("../studio/camera");
      if (ac.signal.aborted) return;
      const c = await startCamera(
        ac.signal,
        s => {
          if (!ac.signal.aborted) setStatus(s);
        },
        s => {
          if (!ac.signal.aborted) setCal(s);
        },
        () => {
          if (ac.signal.aborted) return;
          stop();
          setTree(false);
          setErr(
            "Camera disconnected. Reconnect it and select Start camera to try again."
          );
        }
      );
      if (ac.signal.aborted) {
        c.stop();
        return;
      }
      session.current = c;
      setCam(c);
    } catch (e) {
      if (ac.signal.aborted) return;
      stop();
      setErr(cameraError(e));
    }
  }
  async function save() {
    try {
      await surface.current?.save();
      setSaved("PNG exported");
    } catch {
      setSaved("Could not export the PNG. Try again.");
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setSaved(""), 2400);
  }
  function pick(next: LensId) {
    setId(next);
    setTree(false);
  }
  return (
    <div className={"page-shell lens-" + id}>
      <header className="global-head">
        <div className="wrap head-inner">
          <a href="#studio" className="brand">
            <span className="brand-icon">
              <ScanLine size={24} />
            </span>
            Beyond <span className="brand-ext">the Page</span>
          </a>
          <span className="brand-tag">OPTICAL INSTRUMENTS</span>
          <nav>
            <a className="nav-active" href="#studio">
              <span className="nav-dot" />
              Studio
            </a>
            <button className="nav-guide" onClick={() => setGuide(true)}>
              <BookOpen size={15} />
              Guide
              <ArrowUpRight size={12} />
            </button>
          </nav>
        </div>
      </header>
      <main className="wrap" id="studio">
        <section className="intro">
          <div>
            <div className="eyebrow">
              <span className="instrument-line" />
              PORTRAIT STUDIES
            </div>
            <h1>Portrait console</h1>
            <p className="lead">
              Frame your portrait with both hands and explore five lenses.
            </p>
          </div>
          <div className="lens-meter" aria-label={`Current lens: ${lens.name}`}>
            <div className="meter-value" aria-hidden="true">
              {index}
              <small>/ 05</small>
            </div>
            <div className="meter-info">
              <small>Current lens</small>
              <strong>{lens.name}</strong>
              <span className="meter-ticks" aria-hidden="true">
                {lenses.map(l => (
                  <i key={l.id} className={l.id === id ? "lit" : undefined} />
                ))}
              </span>
            </div>
          </div>
        </section>
        <div className="bench">
          <div className="preview-column">
            <div
              className={"viewer " + (expanded ? "expanded" : "")}
              role={expanded ? "dialog" : undefined}
              aria-label="Interactive portrait canvas"
            >
              <div className="viewer-head">
                <div className="file-label">
                  <Focus size={18} aria-hidden="true" />
                  <b>Viewfinder</b>
                </div>
                <span className="status-live">
                  <i className={status === "tracking" ? "lit" : undefined} />
                  {statuses[status]}
                </span>
              </div>
              <div className="stage">
                <Surface
                  ref={surface}
                  palette={id}
                  density={density}
                  motion={motion}
                  cam={cam}
                  manual={status === "manual"}
                  clarity={clarity / 100}
                  showTips={tips}
                  tree={isTree}
                />
                <span className="feed-code">
                  {cam
                    ? "CAMERA FEED"
                    : isTree
                      ? "CODE TREE"
                      : "PORTRAIT STUDY"}{" "}
                  <span>/</span> {index}
                </span>
                <span className="live-tag">
                  <i />
                  {cam ? "CAM" : "DEMO"}
                </span>
              </div>
              <div className="viewer-foot">
                <span className="drag-hint">
                  <MousePointer2 size={14} />
                  {hints[status]}
                </span>
                <div className="viewer-tools">
                  {!cam && id === "noel" && (
                    <button
                      aria-label={tree ? "Show portrait" : "Show code tree"}
                      onClick={() => setTree(!tree)}
                    >
                      {tree ? <UserRound size={14} /> : <TreePine size={14} />}
                      <span>{tree ? "Portrait" : "Code tree"}</span>
                    </button>
                  )}
                  <button
                    aria-label="Save canvas as PNG"
                    title="Save canvas as PNG"
                    onClick={save}
                  >
                    <ArrowDownToLine size={15} />
                    <span>PNG</span>
                  </button>
                  <button
                    ref={expandBtn}
                    onClick={() => setExpanded(!expanded)}
                    aria-label={
                      expanded ? "Exit expanded view" : "Expand canvas"
                    }
                  >
                    {expanded ? <Minimize size={15} /> : <Maximize size={15} />}
                  </button>
                </div>
              </div>
              {saved && (
                <div className="save-toast" role="status">
                  {saved}
                </div>
              )}
            </div>
            <section className="field-note">
              <div className="note-icon">
                <Code2 size={22} />
              </div>
              <div className="note-main">
                <div className="section-kicker">
                  LENS NOTES <span>/</span> STUDY {index}
                </div>
                <h2>{lens.name}</h2>
                <p className="note-summary">{lens.description}</p>
                <p lang="en">{lens.note}</p>
              </div>
              <button className="note-link" onClick={() => setGuide(true)}>
                How to use <ArrowUpRight size={14} />
              </button>
            </section>
          </div>
          <aside className="control">
            <div className="control-heading">
              <div className="section-kicker">
                <span className="red-square" /> LENS LIBRARY
              </div>
              <div className="control-title">
                <h2>Choose a lens</h2>
                <SlidersHorizontal size={19} />
              </div>
            </div>
            <div className="control-body">
              <div
                className="lens-menu"
                role="group"
                aria-label="Visual styles"
              >
                {lenses.map((l, i) => (
                  <button
                    key={l.id}
                    className={"lens-choice " + (id === l.id ? "selected" : "")}
                    onClick={() => pick(l.id)}
                    aria-pressed={id === l.id}
                    aria-label={l.name}
                  >
                    <span className={"lens-art tile-" + l.id}>
                      {l.id === "noel" ? "{}" : null}
                    </span>
                    <span className="lens-name">
                      <b>{l.name}</b>
                      <small>{l.subtitle}</small>
                    </span>
                    <span className="lens-number">
                      {id === l.id ? (
                        <Check size={14} />
                      ) : (
                        String(i + 1).padStart(2, "0")
                      )}
                    </span>
                  </button>
                ))}
              </div>
              <div className="controls-rule" />
              <Range
                name="density"
                label="Pattern density"
                value={density}
                min={20}
                max={80}
                set={setDensity}
              />
              {!isTree && (
                <Range
                  name="clarity"
                  label="Original detail"
                  value={clarity}
                  min={0}
                  max={100}
                  set={value =>
                    setOriginalDetail(prev => ({ ...prev, [id]: value }))
                  }
                  suffix="%"
                />
              )}
              {id === "noel" && (
                <Toggle
                  label="Animate characters"
                  value={motion}
                  onChange={() => setMotion(!motion)}
                />
              )}
              <button className="camera-btn" onClick={camera}>
                {status === "demo" ? (
                  <Camera size={17} />
                ) : (
                  <Square size={14} />
                )}
                <span>
                  {status === "demo"
                    ? "Start camera"
                    : status === "loading"
                      ? "Cancel"
                      : "Stop camera"}
                </span>
              </button>
              <div className="private">
                <ShieldCheck size={12} /> Camera video stays on this device.
              </div>
              {err && (
                <p className="error-msg" role="alert">
                  {err}
                </p>
              )}
              {status === "manual" && (
                <p className="error-msg">
                  Hand tracking is unavailable. Drag the frame to move the lens.
                </p>
              )}
              {cam && status !== "manual" && (
                <div className="cal-panel">
                  <div className="section-kicker">
                    <Focus size={14} /> HAND INPUT
                  </div>
                  <Toggle
                    label="Fingertip markers"
                    value={tips}
                    onChange={() => setTips(!tips)}
                  />
                  <button
                    className="calibrate"
                    disabled={status === "loading" || cal === "collecting"}
                    onClick={() => {
                      setTips(true);
                      cam.calibrate();
                    }}
                  >
                    <Focus size={14} />{" "}
                    {cal === "collecting"
                      ? "Calibrating…"
                      : cal === "ready"
                        ? "Recalibrate"
                        : "Calibrate"}{" "}
                  </button>
                  <p role="status">{calHelp[cal]}</p>
                </div>
              )}
            </div>
          </aside>
        </div>
      </main>
      <footer className="wrap foot">
        <span>
          <ScanLine size={13} /> BEYOND THE PAGE <b>/</b> PORTRAIT STUDIES
        </span>
        <span className="foot-credit">
          CREATED BY <b>STEVEN YU</b>
        </span>
        <span>
          CREATIVE CODING SERIES <b>·</b> 01—05
        </span>
      </footer>
      <dialog
        className="guide"
        aria-labelledby="guide-title"
        ref={dialog}
        onCancel={() => setGuide(false)}
        onClose={() => setGuide(false)}
        onClick={e => {
          if (e.target === e.currentTarget) setGuide(false);
        }}
      >
        <article>
          <header>
            <span className="section-kicker">
              <BookOpen size={14} /> FIELD GUIDE
            </span>
            <button aria-label="Close guide" onClick={() => setGuide(false)}>
              <X size={17} />
            </button>
          </header>
          <h2 id="guide-title">
            How to use the console<span className="red-stop">.</span>
          </h2>
          <ol>
            <li>
              <b>Try a lens on the portrait</b>
              <p>
                Choose a lens, then drag the frame across the portrait or use
                the arrow keys. Turn up Original detail to let more of the face
                show through.
              </p>
            </li>
            <li>
              <b>Frame a shot with your hands</b>
              <p>
                Start the camera and face the light. Keep both hands fully in
                view and slightly apart. Your thumbs and index fingers mark the
                four corners. To calibrate, select Calibrate and hold your
                natural framing pose until the console confirms it.
              </p>
              <p>
                Calibration measures finger spacing relative to your palm for
                this session only. It does not train the model or save images.
              </p>
            </li>
            <li>
              <b>Check the fingertip markers</b>
              <p>
                Missing markers? Improve the lighting, move back, or separate
                your hands. If the markers follow your fingertips but the lens
                stays closed, calibrate again and hold the pose steady.
              </p>
            </li>
          </ol>
          <button className="guide-done" onClick={() => setGuide(false)}>
            Back to studio <ArrowUpRight size={16} />
          </button>
        </article>
      </dialog>
    </div>
  );
}
