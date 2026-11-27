import { useCloud } from "../cloud/CloudGate";
import {
  finishOnboarding,
  isOnboarded,
  mergeGuide,
  readGuideMirror,
  recordTour,
  writeGuideMirror,
} from "../../services/guide";
import { useAppStore } from "../../store/AppStore";
import type { GuideState, Preferences } from "../../types";

/** Onboarding and tour progress for the current user, with actions that save it. */
export function useGuide() {
  const { preferences, updatePreferences } = useAppStore();
  const cloud = useCloud();
  const account = cloud?.email;
  const guide = mergeGuide(preferences.guide, account ? readGuideMirror(account) : undefined);

  const save = (next: GuideState, extra: Partial<Preferences> = {}) => {
    if (account) writeGuideMirror(account, next);
    updatePreferences({ ...extra, guide: next });
  };

  return {
    guide,
    onboarded: isOnboarded(guide),
    /** Saves the workspace settings and marks onboarding done (tour or not). */
    completeOnboarding: (setup: Partial<Preferences>) =>
      save(finishOnboarding(guide, new Date().toISOString()), setup),
    tourFinished: () => save(recordTour(guide, "completed", undefined, new Date().toISOString())),
    tourSkipped: (step: number) => save(recordTour(guide, "skipped", step, new Date().toISOString())),
  };
}
