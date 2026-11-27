import { test } from "node:test";
import assert from "node:assert/strict";
import { sampleData } from "../data/sampleData.ts";
import { profileToRow, rowToProfile } from "./cloudMapping.ts";
import { finishOnboarding, isOnboarded, mergeGuide, recordTour } from "./guide.ts";

const AT = "2026-11-27T10:00:00.000Z";

test("onboarding completion is recorded once and survives later updates", () => {
  assert.equal(isOnboarded(undefined), false);
  const done = finishOnboarding(undefined, AT);
  assert.equal(isOnboarded(done), true);
  assert.equal(finishOnboarding(done, "2030-01-01T00:00:00.000Z").onboardingCompletedAt, AT);
});

test("skipping the tour keeps onboarding complete and remembers the step", () => {
  const skipped = recordTour(finishOnboarding(undefined, AT), "skipped", 7, AT);
  assert.equal(isOnboarded(skipped), true);
  assert.equal(skipped.tutorialStatus, "skipped");
  assert.equal(skipped.tutorialStep, 7);
  const finished = recordTour(skipped, "completed", undefined, AT);
  assert.equal(finished.tutorialStatus, "completed");
  assert.equal(finished.tutorialStep, undefined);
  assert.equal(isOnboarded(finished), true);
});

test("the saved profile wins over the device copy", () => {
  assert.deepEqual(mergeGuide(undefined, { tutorialStatus: "skipped" }), { tutorialStatus: "skipped" });
  assert.deepEqual(
    mergeGuide({ onboardingCompletedAt: AT, tutorialStatus: "completed" }, { tutorialStatus: "skipped", tutorialStep: 3 }),
    { onboardingCompletedAt: AT, tutorialStatus: "completed", tutorialStep: 3 },
  );
});

test("guide progress round-trips through the Supabase profile row", () => {
  const guide = recordTour(finishOnboarding(undefined, AT), "skipped", 4, AT);
  const row = profileToRow("00000000-0000-4000-8000-000000000001", { ...sampleData.preferences, guide });
  assert.deepEqual(row.guide_state, guide);
  assert.deepEqual(rowToProfile(row).guide, guide);
  // Profiles without the column, or with it empty, have no guide state.
  assert.equal(rowToProfile({ ...row, guide_state: null }).guide, undefined);
});
