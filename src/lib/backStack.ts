import { useEffect, useRef } from "react";

/**
 * Makes the phone's Back button and gesture (and the browser's back button)
 * close whatever is on top: a sheet, a dialog, a sub-screen, or a tab other
 * than Home. Android's back button in the Capacitor app goes through the same
 * browser history, so both platforms behave the same way.
 *
 * Each open layer owns one history entry, and every entry records how many
 * layers were open when it was created (its depth). When history moves, the
 * layers above the new entry's depth are closed. Nothing is counted, so a missed
 * or extra history event can never leave Back stuck.
 */
interface Layer {
  close: () => void;
}

const KEY = "spideyDepth";
const layers: Layer[] = [];
/** History entries to remove for layers the app closed itself (batched per tick). */
let pendingBack = 0;

const depthOf = (state: unknown) =>
  state && typeof state === "object" && typeof (state as Record<string, unknown>)[KEY] === "number"
    ? ((state as Record<string, number>)[KEY] as number)
    : 0;

function flushBack() {
  const n = pendingBack;
  pendingBack = 0;
  if (n > 0) window.history.go(-n);
}

if (typeof window !== "undefined") {
  // After a reload no layers are open, so the current entry starts at depth 0.
  if (depthOf(window.history.state) !== 0) window.history.replaceState({ ...window.history.state, [KEY]: 0 }, "");

  window.addEventListener("popstate", (event) => {
    const depth = depthOf(event.state);
    if (depth > layers.length) {
      // A leftover entry from before a reload or a closed layer: skip past it.
      window.history.go(-(depth - layers.length));
      return;
    }
    // Close the newest layers until only `depth` remain.
    while (layers.length > depth) layers.pop()?.close();
  });
}

/**
 * While `active`, Back calls `onBack` instead of leaving the screen. Closing the
 * layer any other way (a Close button, Escape) removes its history entry too.
 * `key` re-registers the layer when its content changes (e.g. onboarding steps),
 * so each Back press steps back once more.
 */
export function useBackHandler(active: boolean, onBack: () => void, key?: string | number) {
  const handler = useRef(onBack);
  handler.current = onBack;
  useEffect(() => {
    if (!active) return;
    const layer: Layer = { close: () => handler.current() };
    layers.push(layer);
    window.history.pushState({ [KEY]: layers.length }, "");
    return () => {
      const index = layers.indexOf(layer);
      if (index === -1) return; // already closed by Back
      layers.splice(index, 1);
      pendingBack += 1;
      if (pendingBack === 1) queueMicrotask(flushBack);
    };
  }, [active, key]);
}
