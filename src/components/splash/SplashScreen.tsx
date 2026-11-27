import { useEffect, useRef, useState } from "react";
import { SpideyMark } from "./SpideyMark";
import "./splash.css";

/**
 * React-rendered launch intro. It plays once per app session (a refresh or an
 * in-app navigation does not replay it) and sits above the already-mounted
 * dashboard, so the exit is a cross-fade into real content, never a blank screen.
 *
 * A native Capacitor launch screen is separate; give it the same Ink Navy
 * background so the hand-over into this intro is seamless.
 */

/** Keep in sync with the inline script in index.html. */
export const INTRO_SEEN_KEY = "spidey-os-intro-seen";
/** Class index.html adds before first paint so there is no light flash. */
const PENDING_CLASS = "intro-pending";
/** Class that lets the dashboard rise into place while the splash fades. */
const REVEAL_CLASS = "intro-reveal";

const TIMING = {
  full: { hold: 2750, exit: 520 },
  reduced: { hold: 900, exit: 300 },
} as const;
/** Upper bound on waiting for Inter, so text never swaps fonts mid-animation. */
const FONT_WAIT_MS = 450;

const WORDMARK = "SPIDEY OS";
const TAGLINE = "Take control. Move with purpose.";

// Deterministic "random" particles so every launch looks considered, not noisy.
const PARTICLES = Array.from({ length: 14 }, (_, i) => {
  const r = (n: number) => {
    const x = Math.sin((i + 1) * 9301 + n * 49297) * 233280;
    return x - Math.floor(x);
  };
  return {
    left: 6 + r(1) * 88,
    top: 10 + r(2) * 80,
    size: 1.5 + r(3) * 2,
    delay: -r(4) * 6,
    duration: 6 + r(5) * 5,
    opacity: 0.18 + r(6) * 0.32,
  };
});

/** Whether the intro should play on this load. */
export function shouldPlayIntro(): boolean {
  try {
    return sessionStorage.getItem(INTRO_SEEN_KEY) !== "1";
  } catch {
    // Storage blocked: play it, it is self-contained and short.
    return true;
  }
}

const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

type Phase = "waiting" | "playing" | "exiting";

export function SplashScreen({ onFinish }: { onFinish: () => void }) {
  const [reduced] = useState(prefersReducedMotion);
  const [phase, setPhase] = useState<Phase>("waiting");
  const timing = reduced ? TIMING.reduced : TIMING.full;
  const finishRef = useRef(onFinish);
  finishRef.current = onFinish;

  // Lock page scroll and remember that the intro has been seen this session.
  useEffect(() => {
    try {
      sessionStorage.setItem(INTRO_SEEN_KEY, "1");
    } catch {
      /* storage unavailable: the intro simply plays again next load */
    }
    const root = document.documentElement;
    const previous = [root.style.overflow, document.body.style.overflow];
    root.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    return () => {
      [root.style.overflow, document.body.style.overflow] = previous;
      root.classList.remove(PENDING_CLASS);
    };
  }, []);

  // Start once Inter is ready (or after a short cap), so the wordmark never reflows.
  useEffect(() => {
    let cancelled = false;
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    const ready = fonts
      ? Promise.race([
          fonts.load('600 32px "Inter"').then(() => undefined),
          new Promise<void>((resolve) => setTimeout(resolve, FONT_WAIT_MS)),
        ])
      : Promise.resolve();
    ready
      .catch(() => undefined)
      .then(() => {
        if (!cancelled) setPhase((p) => (p === "waiting" ? "playing" : p));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Hold the finished brand briefly, then exit.
  useEffect(() => {
    if (phase !== "playing") return;
    const id = setTimeout(() => setPhase("exiting"), timing.hold);
    return () => clearTimeout(id);
  }, [phase, timing.hold]);

  // Exit: the dashboard rises underneath while the splash fades away.
  useEffect(() => {
    if (phase !== "exiting") return;
    const root = document.documentElement;
    root.classList.add(REVEAL_CLASS);
    root.classList.remove(PENDING_CLASS);
    // Not cleared on unmount: the splash unmounts first, and the class must still go,
    // or the rise would replay every time a page mounts during normal navigation.
    window.setTimeout(() => root.classList.remove(REVEAL_CLASS), timing.exit + 800);
    const done = setTimeout(() => finishRef.current(), timing.exit);
    return () => clearTimeout(done);
  }, [phase, timing.exit]);

  // A tap, click or key press skips straight to the exit.
  const skip = () => setPhase("exiting");
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Enter" || e.key === " ") skip();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div
      className={`splash is-${phase}${reduced ? " is-reduced" : ""}`}
      style={{ ["--exit-ms" as string]: `${timing.exit}ms` }}
      onPointerDown={skip}
      role="status"
      aria-label="Spidey OS is starting"
    >
      <div className="splash-atmosphere" aria-hidden="true">
        <div className="splash-glow splash-glow-teal" />
        <div className="splash-glow splash-glow-slate" />
        <div className="splash-rings" />
        {!reduced &&
          PARTICLES.map((p, i) => (
            <span
              key={i}
              className="splash-particle"
              style={{
                left: `${p.left}%`,
                top: `${p.top}%`,
                width: p.size,
                height: p.size,
                animationDelay: `${p.delay}s`,
                animationDuration: `${p.duration}s`,
                ["--particle-opacity" as string]: p.opacity,
              }}
            />
          ))}
        <div className="splash-vignette" />
      </div>
      <div className="splash-content">
        <SpideyMark className="splash-mark" />
        <h1 className="splash-wordmark" aria-label="Spidey OS">
          {[...WORDMARK].map((char, i) => (
            <span
              key={i}
              aria-hidden="true"
              className={char === " " ? "splash-gap" : "splash-letter"}
              style={{ ["--i" as string]: i }}
            >
              {char === " " ? "" : char}
            </span>
          ))}
        </h1>
        <span className="splash-rule" aria-hidden="true" />
        <p className="splash-tagline">{TAGLINE}</p>
      </div>
    </div>
  );
}
