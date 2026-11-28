import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useBackHandler } from "../../lib/backStack";
import { Button } from "../ui";
import { AREAS, type TourStep, type TourView } from "./guideContent";
import "./guide.css";

const GAP = 12; // space between the highlight and the card
const EDGE = 16; // minimum distance from the screen edges
const PAD = 6; // breathing room around the highlighted element
const FIND_ATTEMPTS = 12;
const FIND_INTERVAL_MS = 60;

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

const resolveTarget = (target: TourStep["target"]): Element | null => {
  if (!target) return null;
  const el = typeof target === "string" ? document.querySelector(target) : target();
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? el : null;
};

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

/**
 * A lightweight product tour over the real interface. The dimmed layer never
 * catches clicks, so the app (including the bottom navigation) stays usable.
 */
export function Tour({
  steps,
  startIndex = 0,
  mode,
  navigate,
  onClose,
}: {
  steps: TourStep[];
  startIndex?: number;
  /** "full" for the whole tour; "area" for one feature guide. */
  mode: "full" | "area";
  navigate: (view: TourView) => void;
  onClose: (result: "finished" | "skipped", index: number) => void;
}) {
  const [index, setIndex] = useState(() => Math.min(Math.max(startIndex, 0), steps.length - 1));
  const [target, setTarget] = useState<Element | null>(null);
  const [ready, setReady] = useState(false);
  const [hole, setHole] = useState<Box | null>(null);
  const [tip, setTip] = useState<{ top: number; left: number; width: number } | null>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  const step = steps[index];
  const last = index === steps.length - 1;
  const area = AREAS.find((a) => a.id === step.area);
  const areaSteps = steps.filter((s) => s.area === step.area);
  const areaPosition = areaSteps.indexOf(step) + 1;

  // Show the step's screen, wait for the element, then bring it into view.
  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    setReady(false);
    navigateRef.current(step.view);
    let attempts = 0;
    const find = () => {
      if (cancelled) return;
      const el = resolveTarget(step.target);
      if (!el && step.target && attempts++ < FIND_ATTEMPTS) {
        timer = window.setTimeout(find, FIND_INTERVAL_MS);
        return;
      }
      if (el) {
        const r = el.getBoundingClientRect();
        const tall = r.height > window.innerHeight * 0.55;
        el.scrollIntoView({ block: tall ? "start" : "center", behavior: reducedMotion() ? "auto" : "smooth" });
      }
      // Let a smooth scroll settle before measuring.
      timer = window.setTimeout(
        () => {
          if (cancelled) return;
          setTarget(el);
          setReady(true);
        },
        el && !reducedMotion() ? 380 : 30,
      );
    };
    // A timer rather than animation frames, which pause while the page is in the background.
    timer = window.setTimeout(find, 50);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [step]);

  // Track the highlighted element and place the card, on scroll and resize too.
  const place = useCallback(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(360, vw - EDGE * 2);
    const tipHeight = tipRef.current?.offsetHeight ?? 220;
    const nav = document.querySelector(".bottom-nav");
    const inNav = !!target && !!nav?.contains(target);
    const reserved = nav && !inNav ? nav.getBoundingClientRect().height : 0;
    const bottomLimit = vh - reserved - EDGE;

    if (!target || !target.isConnected) {
      setHole(null);
      setTip({ width, left: (vw - width) / 2, top: Math.max(EDGE, (bottomLimit - tipHeight) / 2 + EDGE) });
      return;
    }
    const r = target.getBoundingClientRect();
    const box = {
      top: r.top - PAD,
      left: Math.max(4, r.left - PAD),
      width: Math.min(vw - 8, r.width + PAD * 2),
      height: r.height + PAD * 2,
    };
    setHole(box);
    const below = bottomLimit - (box.top + box.height + GAP);
    const above = box.top - GAP - EDGE;
    let top: number;
    if (below >= tipHeight || below >= above) top = box.top + box.height + GAP;
    else top = box.top - GAP - tipHeight;
    top = Math.min(Math.max(top, EDGE), Math.max(EDGE, bottomLimit - tipHeight));
    const center = box.left + box.width / 2;
    const left = Math.min(Math.max(center - width / 2, EDGE), vw - EDGE - width);
    setTip({ top, left, width });
  }, [target]);

  useLayoutEffect(() => {
    if (!ready) return;
    place();
    // Measure again once the card has its final height.
    const id = requestAnimationFrame(place);
    let frame = 0;
    const onMove = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    window.addEventListener("scroll", onMove, { passive: true, capture: true });
    window.addEventListener("resize", onMove);
    return () => {
      cancelAnimationFrame(id);
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onMove, { capture: true });
      window.removeEventListener("resize", onMove);
    };
  }, [ready, place, index]);

  // Focus the card on each step so keyboard and screen-reader users follow along.
  useEffect(() => {
    if (ready) tipRef.current?.focus({ preventScroll: true });
  }, [ready, index]);

  const next = useCallback(() => {
    if (last) onClose("finished", index);
    else setIndex((i) => i + 1);
  }, [last, index, onClose]);
  const back = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);
  const skip = useCallback(() => onClose("skipped", index), [index, onClose]);
  useBackHandler(true, skip);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (e.key === "Escape") skip();
      else if (e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft") back();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, back, skip]);

  const progress = ((index + 1) / steps.length) * 100;

  return (
    <div className={`tour ${ready ? "is-ready" : ""}`}>
      {hole ? (
        <div
          className="tour-hole"
          aria-hidden="true"
          style={{ top: hole.top, left: hole.left, width: hole.width, height: hole.height }}
        />
      ) : (
        <div className="tour-dim" aria-hidden="true" />
      )}
      <div
        ref={tipRef}
        className="tour-tip"
        role="dialog"
        aria-modal="false"
        aria-labelledby="tour-title"
        aria-describedby="tour-body"
        tabIndex={-1}
        style={tip ? { top: tip.top, left: tip.left, width: tip.width } : { visibility: "hidden" }}
      >
        <div className="tour-meta">
          <span>
            {area?.title}
            {mode === "full" && areaSteps.length > 1 ? ` · ${areaPosition} of ${areaSteps.length}` : ""}
          </span>
          <span aria-live="polite">
            {index + 1} / {steps.length}
          </span>
        </div>
        <div
          className="tour-bar"
          role="progressbar"
          aria-label="Tour progress"
          aria-valuemin={1}
          aria-valuemax={steps.length}
          aria-valuenow={index + 1}
        >
          <i style={{ width: `${progress}%` }} />
        </div>
        <h2 id="tour-title">{step.title}</h2>
        <p id="tour-body">{step.body}</p>
        <div className="tour-actions">
          <button className="tour-skip" onClick={skip}>
            {mode === "full" ? "Skip tour" : "Close"}
          </button>
          <div>
            {index > 0 && (
              <Button variant="secondary" onClick={back} aria-label="Previous step">
                <ArrowLeft size={16} />
              </Button>
            )}
            <Button onClick={next}>
              {last ? (
                <>
                  Done <Check size={16} />
                </>
              ) : (
                <>
                  Next <ArrowRight size={16} />
                </>
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
