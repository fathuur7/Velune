import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { downlevelCssForCatalina, oklabToSrgb, oklchToSrgb } from "./catalinaCss.mjs";

// 1. Unit-test OKLCH and OKLab -> sRGB conversion accuracy (Tailwind v4 official palette values)
assert.equal(oklchToSrgb("76.5%", ".177", "163.223"), "#00d492", "emerald-400 hex mismatch");
assert.equal(oklchToSrgb("71.2%", ".194", "13.428"), "#ff637e", "rose-400 hex mismatch");
assert.equal(
  oklabToSrgb("73.7663%", ".106687", ".0391532", ".28"),
  "rgba(233,140,140,0.28)",
  "oklab accent ring alpha mismatch"
);

// 2. Unit-test synthetic Catalina CSS downleveling
const synthetic = `
@layer properties{@supports (((-webkit-hyphens:none)) and (not (margin-trim:block))){*,:before,:after,::backdrop{--tw-translate-x:0;--tw-translate-y:0;--tw-scale-x:1;--tw-scale-y:1}}}
@layer theme{:root{--color-white:#fff;--color-emerald-400:oklch(76.5% .177 163.223)}}
@layer base{*,:after,:before,::backdrop{box-sizing:border-box}}
@layer components;
@layer utilities{
  .bg-acc{background-color:var(--accent)}
  @supports (color:color-mix(in lab,red,red)){.bg-acc{background-color:color-mix(in oklab,var(--accent) 70%,transparent)}}
  .pos{inset:0;inset-inline:12px}
  .px-4{padding-inline:1rem}
  .py-2{padding-block:.5rem}
  .mx-auto{margin-inline:auto}
  .gap-4{gap:1rem}
  .aspect-square{aspect-ratio:1}
  .ring-soft{--tw-ring-color:oklab(73.7663% .106687 .0391532/.28)}
  .mv{--tw-translate-x:4px;translate:var(--tw-translate-x) var(--tw-translate-y);scale:.96}
  :where(.space-y-4>:not(:last-child)){margin-block-start:0;margin-block-end:calc(calc(var(--spacing) * 4) * calc(1 - 0))}
  :is(:where(.group):hover .group-hover\\:opacity-100){opacity:1}
}
@property --tw-translate-x{syntax:"*";inherits:false;initial-value:0}
`;
const transformed = downlevelCssForCatalina(synthetic);
assert(!transformed.includes("@layer"), "Synthetic CSS still has @layer");
assert(!transformed.includes("@property"), "Synthetic CSS still has @property");
assert(!transformed.includes("::backdrop"), "Synthetic CSS still has ::backdrop");
assert(!transformed.includes("color-mix("), "Synthetic CSS still has color-mix()");
assert(!transformed.includes("oklch("), "Synthetic CSS still has oklch()");
assert(!transformed.includes("oklab("), "Synthetic CSS still has oklab()");
assert(!transformed.includes("calc(calc("), "Synthetic CSS still has nested calc(calc(");
assert(!transformed.includes(":where("), "Synthetic CSS still has :where()");
assert(!transformed.includes(":is("), "Synthetic CSS still has :is()");
assert(transformed.includes("#00d492"), "Synthetic CSS missing #00d492");
assert(transformed.includes("rgba(233,140,140,0.28)"), "Synthetic CSS missing oklab rgba conversion");
assert(transformed.includes("rgba(var(--accent-rgb),0.7)"), "Synthetic CSS missing accent rgba fallback");
assert(transformed.includes("top:0;right:0;bottom:0;left:0"), "Synthetic CSS missing inset expansion");
assert(transformed.includes("left:12px;right:12px"), "Synthetic CSS missing inset-inline expansion");
assert(transformed.includes("padding-left:1rem;padding-right:1rem"), "Synthetic CSS missing padding-inline expansion");
assert(transformed.includes("padding-top:.5rem;padding-bottom:.5rem"), "Synthetic CSS missing padding-block expansion");
assert(transformed.includes("margin-left:auto;margin-right:auto"), "Synthetic CSS missing margin-inline expansion");
assert(
  transformed.includes("margin-bottom:calc((var(--spacing) * 4) * (1 - 0))"),
  "Synthetic CSS missing flattened margin-block-end expansion"
);
assert(transformed.includes("@supports not (inset:0){"), "Synthetic CSS missing Safari 13 flex gap fallback");
assert(
  transformed.includes(".flex:not(.flex-wrap).gap-4>*+*:not(.ml-auto):not(.mx-auto)"),
  "Synthetic CSS missing .flex.gap-4 fallback with ml-auto protection"
);
assert(transformed.includes("@supports not (aspect-ratio:1/1){"), "Synthetic CSS missing Safari 13-14 aspect-ratio fallback");
assert(transformed.includes("width:auto;height:auto"), "Synthetic CSS missing bezel auto sizing");
assert(transformed.includes(".group:hover .group-hover\\:opacity-100"), "Synthetic CSS missing unwrapped group-hover");
console.log("UNIT_TESTS_OK");

// 3. Verify built Catalina bundle in dist/assets/
const assetsDir = path.resolve(process.cwd(), "dist", "assets");
const files = fs.readdirSync(assetsDir);
const cssFiles = files.filter((f) => f.endsWith(".css"));
const jsFiles = files.filter((f) => f.endsWith(".js"));
assert(cssFiles.length > 0, "No CSS asset found in dist/assets");
assert(jsFiles.length > 0, "No JS asset found in dist/assets");

const forbiddenCss = [
  { name: "@layer", re: /@layer\b/g },
  { name: "@property", re: /@property\b/g },
  { name: "color-mix(", re: /color-mix\(/g },
  { name: "oklch(", re: /oklch\(/g },
  { name: "oklab(", re: /oklab\(/g },
  { name: "calc(calc(", re: /calc\(\s*calc\(/g },
  { name: "::backdrop", re: /::backdrop\b/g },
  { name: "inset-inline:", re: /(?<=[{;])\s*inset-inline\s*:/g },
  { name: "inset-block:", re: /(?<=[{;])\s*inset-block\s*:/g },
  { name: "inset:", re: /(?<=[{;])\s*inset\s*:/g },
  { name: "padding-inline:", re: /(?<=[{;])\s*padding-inline(?:-start|-end)?\s*:/g },
  { name: "padding-block:", re: /(?<=[{;])\s*padding-block(?:-start|-end)?\s*:/g },
  { name: "margin-inline:", re: /(?<=[{;])\s*margin-inline(?:-start|-end)?\s*:/g },
  { name: "margin-block:", re: /(?<=[{;])\s*margin-block(?:-start|-end)?\s*:/g },
  { name: "translate:", re: /(?<=[{;])\s*translate\s*:/g },
  { name: "scale:", re: /(?<=[{;])\s*scale\s*:/g },
  { name: ":where(", re: /:where\(/g },
  { name: ":is(", re: /:is\(/g },
  { name: "rgb(from", re: /rgb\(from\b/g },
];

for (const f of cssFiles) {
  const txt = fs.readFileSync(path.join(assetsDir, f), "utf-8");
  for (const check of forbiddenCss) {
    const matches = txt.match(check.re);
    if (matches && matches.length > 0) {
      throw new Error(`${f}: found ${matches.length} forbidden Catalina CSS token(s): ${check.name}`);
    }
  }
  // Sanity-check key Velune utility rules survived transformation intact
  assert(txt.includes("--tw-translate-x:0"), `${f}: missing --tw-translate-x initial value`);
  assert(txt.includes("rgba(var(--accent-rgb),0.7)"), `${f}: missing dynamic accent alpha rule`);
  assert(txt.includes("box-sizing:border-box"), `${f}: missing base box-sizing reset`);
  assert(txt.includes("@supports not (inset:0){"), `${f}: missing Safari 13 flexbox gap polyfill`);
  assert(
    txt.includes(".flex:not(.flex-wrap).gap-4>*+*:not(.ml-auto):not(.mx-auto)"),
    `${f}: missing .flex.gap-4 Safari 13 margin fallback`
  );
  assert(txt.includes("@supports not (aspect-ratio:1/1){"), `${f}: missing Safari 13-14 aspect-ratio polyfill`);
  console.log(`CSS_AUDIT_OK: ${f} (${txt.length} bytes, 0 Catalina blockers)`);
}

for (const f of jsFiles) {
  const txt = fs.readFileSync(path.join(assetsDir, f), "utf-8");
  // Ensure no direct unguarded ctx.roundRect(...) calls remain (only guarded inside drawRoundedRect)
  const rawRoundRect = txt.match(/\.roundRect\s*\(/g) ?? [];
  assert.equal(
    rawRoundRect.length,
    0,
    `${f}: found ${rawRoundRect.length} unguarded .roundRect( call(s)`
  );
  console.log(`JS_AUDIT_OK: ${f} (${txt.length} bytes, 0 unguarded roundRect calls)`);
}

console.log("CATALINA_BUNDLE_VERIFIED_OK");
