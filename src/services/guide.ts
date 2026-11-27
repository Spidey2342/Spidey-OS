/**
 * Onboarding and tour progress. The source of truth is `preferences.guide`, which
 * is saved wherever preferences are (localStorage, or the Supabase profile).
 * Signed-in accounts also keep a copy on the device, so progress still sticks if
 * the database has not had the guide_state column added yet.
 */
import type { GuideState } from "../types/index.ts";

const MIRROR_PREFIX = "spidey-os-guide-v1:";

export const isOnboarded = (guide: GuideState | undefined) => !!guide?.onboardingCompletedAt;

/** Combines the saved state with the device copy; saved values win. */
export function mergeGuide(saved: GuideState | undefined, mirror: GuideState | undefined) {
  if (!mirror) return saved;
  if (!saved) return mirror;
  return { ...mirror, ...saved };
}

export function readGuideMirror(account: string): GuideState | undefined {
  try {
    const raw = localStorage.getItem(MIRROR_PREFIX + account);
    return raw ? (JSON.parse(raw) as GuideState) : undefined;
  } catch {
    return undefined;
  }
}

export function writeGuideMirror(account: string, guide: GuideState) {
  try {
    localStorage.setItem(MIRROR_PREFIX + account, JSON.stringify(guide));
  } catch {
    /* storage unavailable: the saved profile still holds the state */
  }
}

export const finishOnboarding = (guide: GuideState | undefined, at: string): GuideState => ({
  ...guide,
  onboardingCompletedAt: guide?.onboardingCompletedAt ?? at,
});

/**
 * Records the result of the full tour. Skipping keeps the step so the tour can
 * resume there; finishing clears it. Onboarding completion is never affected.
 */
export const recordTour = (
  guide: GuideState | undefined,
  status: "completed" | "skipped",
  step: number | undefined,
  at: string,
): GuideState => ({
  ...guide,
  tutorialStatus: status,
  tutorialStep: status === "skipped" ? step : undefined,
  tutorialUpdatedAt: at,
});
