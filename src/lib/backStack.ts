import { useEffect, useRef } from "react";

/**
 * Makes the phone's Back button and gesture (and the browser's back button)
 * close whatever is on top: a sheet, a dialog, a sub-screen, or a tab other
 * than Home. Each open layer owns one browser-history entry; Back pops the
 * newest layer. Android's back button in the Capacitor app goes through the
 * same history, so both platforms behave the same way.
 *
 * History entries are interchangeable, so only their count has to match the
 * number of open layers.
 */
interface Layer {
  close: () => void;
}

const layers: Layer[] = [];
/** Popstate events we caused ourselves, which must not close anything. */
let ignoredPops = 0;
/** Entries to remove after layers closed by the app itself (batched per tick). */
let pendingBack = 0;

function flushBack() {
  const n = pendingBack;
  pendingBack = 0;
  if (n <= 0) return;
  ignoredPops += 1; // one history.go() fires one popstate
  window.history.go(-n);
}

if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    if (ignoredPops > 0) {
      ignoredPops -= 1;
      return;
    }
    // The user pressed Back: close the newest layer.
    layers.pop()?.close();
  });
}

/**
 * While `active`, Back calls `onBack` instead of leaving the screen. Closing the
 * layer any other way (a Close button, Escape) removes its history entry too.
 */
export function useBackHandler(active: boolean, onBack: () => void, key?: string | number) {
  const handler = useRef(onBack);
  handler.current = onBack;
  useEffect(() => {
    if (!active) return;
    const layer: Layer = { close: () => handler.current() };
    layers.push(layer);
    window.history.pushState({ spideyLayer: true }, "");
    return () => {
      const index = layers.indexOf(layer);
      if (index === -1) return; // already closed by Back
      layers.splice(index, 1);
      pendingBack += 1;
      if (pendingBack === 1) queueMicrotask(flushBack);
    };
    // `key` re-registers the layer when its content changes (e.g. onboarding steps),
    // so each Back press steps back once more.
  }, [active, key]);
}
