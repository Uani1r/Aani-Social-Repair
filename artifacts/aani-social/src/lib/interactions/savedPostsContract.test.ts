import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
const readSource = (file: string): string =>
  readFileSync(new URL(file, import.meta.url), "utf8");
test("saved posts reader uses bookmarks only", () => {
  const source = readSource("./saved.ts");
  assert.match(source, /\.from\(["']bookmarks["']\)/);
  assert.doesNotMatch(source, /\.from\(["']saved_posts["']\)/);
});
test("interaction hydration uses bookmarks only for save reads", () => {
  const source = readSource("./hydration.ts");
  assert.match(source, /\.from\(["']bookmarks["']\)/);
  assert.doesNotMatch(source, /\.from\(["']saved_posts["']\)/);
});
test("bookmark mutations never access the legacy saved_posts table", () => {
  const source = readSource("./mutations.ts");
  assert.match(source, /\.from\(["']bookmarks["']\)/);
  assert.doesNotMatch(source, /\.from\(["']saved_posts["']\)/);
});
test("production push-outbox adapter does not emit routine console logs", () => {
  const source = readSource(
    "../../../supabase/functions/push-outbox/index.ts",
  );
  assert.doesNotMatch(source, /console\.log\s*\(/);
});

