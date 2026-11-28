#!/usr/bin/env node
// Writes data/data_updated.json: for each page whose table comes from a git submodule,
// the date that submodule's data file last changed.
//
// Why: /platforms/ and /threats/ render a README from a submodule. Hugo's .Lastmod is
// the last commit to the page's own content file, which does not move when the
// submodule pointer is bumped, so the "Last updated" line, JSON-LD dateModified, the
// Markdown twin and the sitemap all went stale (platforms showed July 6 after a
// November 25 audit). layouts/partials/data-updated.html reads this file.
//
// Run before `hugo` (it is part of `npm run prebuild`). In CI a missing date is an
// error; locally it warns and the templates fall back to .Lastmod.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

// Page RelPermalink -> [submodule dir, data file inside it]
const SOURCES = {
  "/platforms/": ["external/bug-bounty-platforms", "README.md"],
  "/threats/": ["external/research-threats", "README.md"],
};

const out = {};
const missing = [];
for (const [page, [dir, file]] of Object.entries(SOURCES)) {
  let date = "";
  try {
    date = execFileSync("git", ["-C", dir, "log", "-1", "--format=%cs", "--", file], { encoding: "utf8" }).trim();
  } catch {
    date = "";
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) out[page] = date;
  else missing.push(`${page} (${dir}/${file})`);
}

mkdirSync("data", { recursive: true });
writeFileSync("data/data_updated.json", JSON.stringify(out, null, 2) + "\n");
console.log(`data-updated: ${JSON.stringify(out)}`);

if (missing.length) {
  const msg = `data-updated: no commit date for ${missing.join(", ")}. Are the submodules checked out with history?`;
  if (process.env.CI) { console.error(msg); process.exit(1); }
  console.warn(msg + " Falling back to the page file's own date.");
}
