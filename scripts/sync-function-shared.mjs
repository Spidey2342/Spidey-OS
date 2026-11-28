// Copies the app's pure scheduling and reminder code into the Edge Functions, so
// the server computes exactly the same reminders and keys as the app.
// Run before deploying: `npm run functions:sync`.
import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const target = join(root, "supabase", "functions", "_shared", "app");
const files = [
  "types/index.ts",
  "services/scheduling.ts",
  "services/dates.ts",
  "services/cloudMapping.ts",
  "notifications/planner.ts",
  "notifications/routing.ts",
];

rmSync(target, { recursive: true, force: true });
for (const file of files) {
  const to = join(target, file);
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(join(root, "src", file), to);
}
console.log(`Copied ${files.length} files to supabase/functions/_shared/app`);
