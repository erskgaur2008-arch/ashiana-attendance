import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const updater = readFileSync("app-updater.js", "utf8");

test("APK download failures surface the real reason instead of a generic message", () => {
  // The old behaviour discarded `error.message` and always showed the same
  // generic "Download failed" text, which made it impossible to tell a
  // network drop apart from a checksum/signature/version mismatch from the
  // native installer. Both should now be visible to whoever is debugging it.
  assert.match(updater, /const reason = String\(error\?\.message \|\| error \|\| ""\)\.trim\(\);/);
  assert.match(updater, /"Download failed: " \+ reason\.slice\(0, 220\)/);
  assert.match(updater, /network/i);
});
