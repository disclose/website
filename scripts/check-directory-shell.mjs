#!/usr/bin/env node
// Guard for the directory.disclose.io shell.
//
// directory.disclose.io is built on every request from this site's /directory-shell/ page:
// the shell supplies the banner, header, footer and stylesheet, and the directory's own
// content is inserted at three markers. So the shell must carry the same banner, header and
// footer as every other page, link the same site.css, and keep the markers. If any of that
// drifts, the directory breaks or goes stale while this site still looks fine.
//
// Run after `hugo` has built public/. Exits 1 and lists the problems if any.
// Usage: node scripts/check-directory-shell.mjs [publicDir]
//        node scripts/check-directory-shell.mjs --self-test [publicDir]   (proves each check can fail)
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const selfTest = args.includes("--self-test");
const publicDir = args.find((a) => !a.startsWith("--")) || "public";

const slice = (html, tag) => {
  const a = html.indexOf(`<${tag}`);
  const b = html.indexOf(`</${tag}>`, a);
  return a < 0 || b < 0 ? null : html.slice(a, b + tag.length + 3);
};
// Everything between <body ...> and <header: the announcement banner (empty when it is off).
const banner = (html) => {
  const a = html.indexOf("<body");
  const b = html.indexOf("<header", a);
  return a < 0 || b < 0 ? null : html.slice(html.indexOf(">", a) + 1, b).trim();
};
// The mobile menu and anything else after </footer> up to the first script.
const afterFooter = (html) => {
  const a = html.indexOf("</footer>");
  const b = html.indexOf("<script", a);
  return a < 0 ? null : html.slice(a + 9, b < 0 ? undefined : b).trim();
};
const cssLinks = (html) => [...html.matchAll(/<link[^>]+href=["']?([^"'\s>]*css\/(?:site|main)\.css[^"'\s>]*)/g)].map((m) => m[1]);
const version = (href) => (href.match(/[?&]v=([0-9a-f]+)/) || [])[1] || "";
// Tailwind writes a comma inside an arbitrary value as the escape "\\2c " and backslash-escapes the rest.
const escapeForCss = (c) => c.replace(/([:/\[\]\.%#()!=&'])/g, "\\$1").replace(/,/g, "\\2c ");
const classesIn = (html) => {
  const set = new Set();
  for (const m of html.matchAll(/(?<![:\w-])class=(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    for (const c of (m[1] ?? m[2] ?? m[3] ?? "").split(/\s+/)) if (c) set.add(c);
  }
  return set;
};

export function check(shell, reference, css) {
  const problems = [];
  for (const [name, fn] of [["banner", banner], ["header", (h) => slice(h, "header")], ["footer", (h) => slice(h, "footer")], ["mobile menu", afterFooter]]) {
    const s = fn(shell), r = fn(reference);
    if (s === null || r === null) problems.push(`${name}: could not be located in the shell or the reference page`);
    else if (s !== r) problems.push(`${name}: the shell's differs from the home page's (${s.length} vs ${r.length} bytes)`);
  }
  const sLinks = cssLinks(shell), rLinks = cssLinks(reference);
  if (sLinks.length !== 1) problems.push(`stylesheet: the shell links ${sLinks.length} site stylesheets, expected exactly 1`);
  else {
    if (!/css\/site\.css/.test(sLinks[0])) problems.push(`stylesheet: the shell links ${sLinks[0]}, expected css/site.css`);
    if (!/^https:\/\//.test(sLinks[0])) problems.push("stylesheet: the shell's link is not an absolute https URL (the directory's asset proxy drops the ?v= query)");
    if (!version(sLinks[0])) problems.push("stylesheet: the shell's link has no ?v= hash");
    // The stylesheet must come from this site's own address (the home page's canonical link), not just any https host.
    const canon = (reference.match(/<link rel="?canonical"? href="?([^"\s>]+)/) || [])[1] || "";
    let siteOrigin = ""; try { siteOrigin = new URL(canon).origin; } catch {}
    if (!siteOrigin) problems.push("stylesheet: the home page has no canonical link to take the site address from");
    else if (/^https:\/\//.test(sLinks[0]) && new URL(sLinks[0]).origin !== siteOrigin) problems.push(`stylesheet: the shell loads it from ${new URL(sLinks[0]).origin}, expected this site's address ${siteOrigin} (origin)`);
    if (rLinks.length === 1 && version(sLinks[0]) !== version(rLinks[0])) problems.push(`stylesheet: the shell's hash ${version(sLinks[0])} differs from the home page's ${version(rLinks[0])}`);
  }
  for (const [label, re] of [
    ["VULTRON_META", /<meta name="?vultron-placeholder"? content="?VULTRON_META"?\s*\/?>/],
    ["VULTRON_CSS", /<meta name="?vultron-placeholder"? content="?VULTRON_CSS"?\s*\/?>/],
    ["VULTRON_CONTENT", /<div id="?vultron-content-placeholder"? data-placeholder="?VULTRON_CONTENT"?\s*><\/div>/],
  ]) {
    const n = (shell.match(new RegExp(re.source, "g")) || []).length;
    if (n !== 1) problems.push(`marker ${label}: found ${n} times, the directory needs exactly 1`);
  }
  if (!/<meta name="?robots"? content="?noindex"?\s*\/?>/.test(shell)) problems.push("the shell lost its noindex tag (the directory removes it; this site's copy must not be indexed)");
  if (!/<title>.*?<\/title>/.test(shell)) problems.push("the shell has no single-line <title> for the directory to replace");
  const missing = [...classesIn(shell)].filter((c) => !["{", ",", ":", " ", ">", ".", "[", ")"].some((end) => css.includes("." + escapeForCss(c) + end)));
  if (missing.length) problems.push(`${missing.length} class(es) used by the shell are not in site.css: ${missing.sort().join(" ")}`);
  return problems;
}

// The directory's page heading is styled in assets/css/main.css to match the Threats and Platforms page headers.
// Each piece (the header block, the title, the description) must use exactly the sibling pages' utility classes,
// in both directions, plus only the extras listed here, each with the reason it exists. Anything else fails the build.
export const HEADING_EXTRAS = {
  header: { "p-0": "the directory's own stylesheet pads this block; the sibling header has no padding to remove" },
  h1: { "text-gray-900": "on the sibling pages the base h1 rule supplies it", "tracking-tight": "on the sibling pages the base h1 rule supplies it" },
  p: { "font-sans": "on the sibling pages it is inherited from <body>; the directory's container sets its own font" },
};
export function headingParity(templates, cssSource) {
  const problems = [];
  const read = (t) => ({ header: (t.match(/<header class="(mb-8[^"]*)"/) || [])[1], h1: (t.match(/<h1 class="([^"]+)"/) || [])[1], p: (t.match(/<p class="(text-xl[^"]+)"/) || [])[1] });
  const css = {
    header: (cssSource.match(/main \.widget-container \.widget-header \{\s*@apply ([^;]+);/) || [])[1],
    h1: (cssSource.match(/main \.widget-container \.widget-header h1 \{\s*@apply ([^;]+);/) || [])[1],
    p: (cssSource.match(/main \.widget-container \.widget-header p \{\s*@apply ([^;]+);/) || [])[1],
  };
  const set = (x) => new Set(x.trim().split(/\s+/));
  for (const [name, t] of Object.entries(templates)) {
    const want = read(t);
    for (const k of ["header", "h1", "p"]) {
      if (!want[k]) { problems.push(`heading parity: could not read the ${k} classes from layouts/_default/${name}.html`); continue; }
      if (!css[k]) { problems.push(`heading parity: no directory heading rule for ${k} in assets/css/main.css`); continue; }
      const w = set(want[k]), g = set(css[k]);
      const missing = [...w].filter((c) => !g.has(c));
      const extra = [...g].filter((c) => !w.has(c) && !(c in HEADING_EXTRAS[k]));
      if (missing.length) problems.push(`heading parity: the directory ${k} rule lacks ${missing.join(" ")} (used by the ${name} page header)`);
      if (extra.length) problems.push(`heading parity: the directory ${k} rule has ${extra.join(" ")}, which the ${name} page header does not (add it there, or list it in HEADING_EXTRAS with a reason)`);
    }
  }
  return problems;
}

function siblingTemplates() {
  return { threats: readFileSync(join("layouts", "_default", "threats.html"), "utf8"), platforms: readFileSync(join("layouts", "_default", "platforms.html"), "utf8") };
}

const shellPath = join(publicDir, "directory-shell", "index.html");
const refPath = join(publicDir, "index.html");
const cssPath = join("static", "css", "site.css");
for (const p of [shellPath, refPath, cssPath]) {
  if (!existsSync(p)) { console.error(`check-directory-shell: ${p} not found; build the css and run hugo first.`); process.exit(1); }
}
const shell = readFileSync(shellPath, "utf8"), reference = readFileSync(refPath, "utf8"), css = readFileSync(cssPath, "utf8");

if (selfTest) {
  // Each mutation must make the check fail with a message containing the expected word.
  const cases = [
    ["header changed", shell.replace("<header", '<header data-x="1"'), css, "header"],
    ["footer changed", shell.replace("</footer>", "<i></i></footer>"), css, "footer"],
    ["banner removed", shell.replace(banner(shell), ""), css, "banner"],
    ["old stylesheet", shell.replace(/css\/site\.css/, "css/main.css"), css, "stylesheet"],
    ["relative stylesheet", shell.replace(/https:\/\/[^/"'\s>]+\/css\/site\.css/, "/css/site.css"), css, "absolute"],
    ["wrong hash", shell.replace(/(css\/site\.css\?v=)[0-9a-f]+/, "$1deadbeef00"), css, "hash"],
    ["content marker gone", shell.replace(/VULTRON_CONTENT/, "GONE"), css, "VULTRON_CONTENT"],
    ["noindex gone", shell.replace(/<meta name="?robots"? content="?noindex"?\s*\/?>/, ""), css, "noindex"],
    ["stylesheet from another host", shell.replace(/https:\/\/[^/"'\s>]+\/css\/site\.css/, "https://example.org/css/site.css"), css, "origin"],
    ["css lost a rule", shell, css.replaceAll(".container-wide", ".container-gone"), "container-wide"],
  ];
  let bad = 0;
  if (banner(shell) === "") { console.log("  note: banner is off in this build; the banner case cannot fail and is skipped"); }
  for (const [name, s, c, word] of cases) {
    if (name === "banner removed" && banner(shell) === "") continue;
    const p = check(s, reference, c);
    const ok = p.length > 0 && (word === null || p.some((x) => x.includes(word)));
    console.log(`  ${ok ? "ok  " : "MISS"} ${name}: ${p.length} problem(s)`);
    if (!ok) bad++;
  }
  {
    const T = siblingTemplates(), c = readFileSync(join("assets", "css", "main.css"), "utf8");
    const pcases = [
      ["Threats title classes changed", { ...T, threats: T.threats.replace("text-3xl md:text-4xl", "text-4xl md:text-5xl") }, c, "threats"],
      ["Platforms description classes changed", { ...T, platforms: T.platforms.replace("max-w-2xl mx-auto mb-3", "max-w-3xl mx-auto mb-3") }, c, "platforms"],
      ["sibling header block changed", { ...T, threats: T.threats.replace('<header class="mb-8 text-center">', '<header class="mb-12 text-center">') }, c, "header"],
      ["unexplained extra class in the directory rule", T, c.replace("font-display font-bold mb-4 text-gray-900", "font-display font-bold mb-4 text-gray-900 italic"), "italic"],
      ["directory rule removed", T, c.replace(/main \.widget-container \.widget-header p \{/, "main .widget-container .widget-header-gone p {"), "no directory heading rule"],
    ];
    for (const [name, t, cc, word] of pcases) { const pr = headingParity(t, cc); const ok = pr.length > 0 && pr.some((x) => x.includes(word)); console.log(`  ${ok ? "ok  " : "MISS"} heading parity, ${name}: ${pr.length} problem(s)`); if (!ok) bad++; }
    const same = headingParity(T, c); console.log(`  ${same.length === 0 ? "ok  " : "MISS"} heading parity, unchanged: ${same.length} problem(s)`); if (same.length) bad++;
  }
  const clean = check(shell, reference, css);
  console.log(`  ${clean.length === 0 ? "ok  " : "MISS"} unmodified build: ${clean.length} problem(s)`);
  console.log(`  ${cases.length - (banner(shell) === "" ? 1 : 0)} shell breaks and 5 heading-parity breaks run`);
  process.exit(bad || clean.length ? 1 : 0);
}

const cssSource = readFileSync(join("assets", "css", "main.css"), "utf8");
const problems = check(shell, reference, css).concat(headingParity(siblingTemplates(), cssSource));
if (problems.length) {
  console.error("check-directory-shell: FAIL");
  for (const p of problems) console.error("  - " + p);
  console.error("The directory shell must render the same partials and stylesheet as every other page (layouts/_default/baseof.html).");
  process.exit(1);
}
console.log(`check-directory-shell: OK (banner, header, footer and mobile menu match the home page; site.css?v=${version(cssLinks(shell)[0])}; 3 markers; ${classesIn(shell).size} classes all in site.css)`);
