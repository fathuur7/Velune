/**
 * Legacy macOS Catalina (10.15, WKWebView Safari 13.0-15.6.1) CSS compatibility downleveler.
 *
 * Tailwind CSS v4 emits modern CSS constructs that fail or are dropped in Catalina WKWebView:
 *   - `@layer` (ignored in Safari < 15.4, dropping the entire stylesheet)
 *   - `@property` (ignored in Safari < 16.4)
 *   - `::backdrop` in selector lists (invalidates the entire rule in Safari < 15.4)
 *   - `color-mix()` (ignored in Safari < 16.2 / 16.4)
 *   - `oklch()` (ignored in Safari < 15.4)
 *   - `inset:` / `inset-inline:` / `inset-block:` (ignored in Safari < 14.1)
 *   - individual `translate:` / `scale:` / `rotate:` properties (ignored in Safari < 14.1)
 *   - `:where(...)` / `:is(...)` selectors (ignored in Safari < 14.0)
 *
 * This module downlevels emitted Tailwind v4 CSS cleanly using balanced-brace / balanced-paren
 * parsing so normal Windows/Linux/macOS 11+ builds stay untouched while Catalina builds render
 * cleanly on Safari 13.0 through 15.6.1.
 */

function clamp01(x) {
  return Math.max(0, Math.min(1, x));
}

function linearToSrgbByte(c) {
  const clamped = clamp01(c);
  const gamma = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  return Math.round(clamp01(gamma) * 255);
}

/** Converts an OKLCH color (`L` in 0..1 or 0..100%, `C` chroma, `H` degrees) to `#rrggbb` or `rgba(...)`. */
export function oklchToSrgb(lRaw, cRaw, hRaw, alphaRaw) {
  let l = parseFloat(lRaw);
  if (String(lRaw).trim().endsWith("%")) l /= 100;
  const c = parseFloat(cRaw);
  const hDeg = parseFloat(hRaw);
  const hRad = (hDeg * Math.PI) / 180;

  const a = c * Math.cos(hRad);
  const b = c * Math.sin(hRad);

  const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = l - 0.0894841775 * a - 1.291485548 * b;

  const l3 = l_ * l_ * l_;
  const m3 = m_ * m_ * m_;
  const s3 = s_ * s_ * s_;

  const rLin = +4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3;
  const gLin = -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3;
  const bLin = -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3;

  const r = linearToSrgbByte(rLin);
  const g = linearToSrgbByte(gLin);
  const bl = linearToSrgbByte(bLin);

  if (alphaRaw !== undefined && alphaRaw !== null && String(alphaRaw).trim() !== "") {
    let alpha = parseFloat(alphaRaw);
    if (String(alphaRaw).trim().endsWith("%")) alpha /= 100;
    alpha = clamp01(alpha);
    if (alpha < 1) {
      return `rgba(${r},${g},${bl},${Number(alpha.toFixed(4))})`;
    }
  }

  const hex = (n) => n.toString(16).padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(bl)}`;
}

function findMatchingDelimiter(src, openIdx, openChar, closeChar) {
  let depth = 0;
  let quote = null;
  for (let i = openIdx; i < src.length; i++) {
    const ch = src[i];
    if (quote) {
      if (ch === "\\") {
        i++;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "/" && src[i + 1] === "*") {
      const endComment = src.indexOf("*/", i + 2);
      if (endComment < 0) return -1;
      i = endComment + 1;
      continue;
    }
    if (ch === openChar) {
      depth++;
    } else if (ch === closeChar) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Walks top-level or nested at-rules matching `atRuleName` (e.g. "@layer", "@property", "@supports")
 * and calls `handler({ header, body, full })` returning replacement string.
 */
function transformAtRules(css, atRuleName, handler) {
  let out = "";
  let i = 0;
  while (i < css.length) {
    const idx = css.indexOf(atRuleName, i);
    if (idx < 0) {
      out += css.slice(i);
      break;
    }
    // Ensure boundary after atRuleName (whitespace or '(' or ';' or '{')
    const afterName = css[idx + atRuleName.length] ?? "";
    if (afterName && !/[\s(;{]/.test(afterName)) {
      out += css.slice(i, idx + atRuleName.length);
      i = idx + atRuleName.length;
      continue;
    }

    out += css.slice(i, idx);

    // Find first '{' or ';' (respecting quotes/parens)
    let j = idx + atRuleName.length;
    let parenDepth = 0;
    let quote = null;
    let termChar = "";
    while (j < css.length) {
      const ch = css[j];
      if (quote) {
        if (ch === "\\") j++;
        else if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === "(") {
        parenDepth++;
      } else if (ch === ")") {
        parenDepth = Math.max(0, parenDepth - 1);
      } else if (parenDepth === 0 && (ch === "{" || ch === ";")) {
        termChar = ch;
        break;
      }
      j++;
    }

    if (termChar === ";") {
      const header = css.slice(idx + atRuleName.length, j).trim();
      const full = css.slice(idx, j + 1);
      out += handler({ header, body: null, full });
      i = j + 1;
      continue;
    }

    if (termChar === "{") {
      const closeIdx = findMatchingDelimiter(css, j, "{", "}");
      if (closeIdx < 0) {
        out += css.slice(idx);
        break;
      }
      const header = css.slice(idx + atRuleName.length, j).trim();
      const body = css.slice(j + 1, closeIdx);
      const full = css.slice(idx, closeIdx + 1);
      out += handler({ header, body, full });
      i = closeIdx + 1;
      continue;
    }

    out += css.slice(idx);
    break;
  }
  return out;
}

function hexToRgbTuple(hex) {
  const h = hex.replace("#", "").trim();
  if (h.length === 3) {
    return [
      parseInt(h[0] + h[0], 16),
      parseInt(h[1] + h[1], 16),
      parseInt(h[2] + h[2], 16),
    ];
  }
  if (h.length >= 6) {
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16),
    ];
  }
  return null;
}

function parseColorMixToRgba(expr, cssVars) {
  // Matches: color-mix(in oklab, <color> <pct>%, transparent)
  const m = expr.match(
    /^color-mix\(\s*in\s+(?:oklab|srgb|lab)\s*,\s*([^,]+?)\s+([0-9.]+)%\s*,\s*transparent\s*\)$/i
  );
  if (!m) return null;
  const colorToken = m[1].trim();
  const alpha = Number(clamp01(parseFloat(m[2]) / 100).toFixed(4));

  if (/^var\(\s*--accent\s*\)$/i.test(colorToken)) {
    return `rgba(var(--accent-rgb),${alpha})`;
  }
  if (/^var\(\s*--color-white\s*\)$/i.test(colorToken) || colorToken.toLowerCase() === "#fff" || colorToken.toLowerCase() === "#ffffff") {
    return `rgba(255,255,255,${alpha})`;
  }
  if (/^var\(\s*--color-black\s*\)$/i.test(colorToken) || colorToken.toLowerCase() === "#000" || colorToken.toLowerCase() === "#000000") {
    return `rgba(0,0,0,${alpha})`;
  }
  if (/^currentcolor$/i.test(colorToken)) {
    return `rgba(255,255,255,${alpha})`;
  }

  // Look up resolved CSS custom property (e.g. --color-emerald-400 -> #34d399)
  const varMatch = colorToken.match(/^var\(\s*(--[a-zA-Z0-9_-]+)\s*\)$/);
  if (varMatch && cssVars.has(varMatch[1])) {
    const resolved = cssVars.get(varMatch[1]);
    const rgb = hexToRgbTuple(resolved);
    if (rgb) return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`;
  }

  if (colorToken.startsWith("#")) {
    const rgb = hexToRgbTuple(colorToken);
    if (rgb) return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`;
  }

  return null;
}

function replaceAllColorMix(css, cssVars) {
  let out = "";
  let i = 0;
  while (i < css.length) {
    const idx = css.indexOf("color-mix(", i);
    if (idx < 0) {
      out += css.slice(i);
      break;
    }
    const openParen = idx + "color-mix".length;
    const closeParen = findMatchingDelimiter(css, openParen, "(", ")");
    if (closeParen < 0) {
      out += css.slice(i);
      break;
    }
    out += css.slice(i, idx);
    const expr = css.slice(idx, closeParen + 1);
    const converted = parseColorMixToRgba(expr, cssVars);
    out += converted ?? expr;
    i = closeParen + 1;
  }
  return out;
}

function hasTopLevelComma(str) {
  let depth = 0;
  let bracket = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === "\\") {
      i++;
      continue;
    }
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (ch === "[") bracket++;
    else if (ch === "]") bracket = Math.max(0, bracket - 1);
    else if (ch === "," && depth === 0 && bracket === 0) return true;
  }
  return false;
}

function splitTopLevelCommas(str) {
  const parts = [];
  let start = 0;
  let depth = 0;
  let bracket = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === "\\") {
      i++;
      continue;
    }
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (ch === "[") bracket++;
    else if (ch === "]") bracket = Math.max(0, bracket - 1);
    else if (ch === "," && depth === 0 && bracket === 0) {
      parts.push(str.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(str.slice(start).trim());
  return parts;
}

/**
 * Unwraps `:where(...)` and `:is(...)` selectors so Safari 13.0-13.1 parses Tailwind v4
 * `space-y-*`, `divide-*`, `group-hover:*`, and base reset selectors cleanly.
 */
function unwrapWhereAndIs(css) {
  let cur = css;
  for (let pass = 0; pass < 6; pass++) {
    let changed = false;
    let out = "";
    let i = 0;
    while (i < cur.length) {
      const mWhere = cur.indexOf(":where(", i);
      const mIs = cur.indexOf(":is(", i);
      let idx = -1;
      let kwLen = 0;
      if (mWhere >= 0 && (mIs < 0 || mWhere < mIs)) {
        idx = mWhere;
        kwLen = 6; // ":where"
      } else if (mIs >= 0) {
        idx = mIs;
        kwLen = 3; // ":is"
      }
      if (idx < 0) {
        out += cur.slice(i);
        break;
      }

      const openParen = idx + kwLen;
      const closeParen = findMatchingDelimiter(cur, openParen, "(", ")");
      if (closeParen < 0) {
        out += cur.slice(i);
        break;
      }

      const inner = cur.slice(openParen + 1, closeParen).trim();
      if (!hasTopLevelComma(inner)) {
        out += cur.slice(i, idx) + inner;
        i = closeParen + 1;
        changed = true;
        continue;
      }

      // Multi-argument :where(a,b) / :is(a,b): expand within the enclosing selector item
      // Find enclosing selector item start (after previous ',', '{', '}', ';') and end (before ',', '{')
      const prefixChunk = out + cur.slice(i, idx);
      let selStart = prefixChunk.length - 1;
      while (selStart >= 0 && !",{};".includes(prefixChunk[selStart])) {
        selStart--;
      }
      selStart++;

      let selEnd = closeParen + 1;
      let pDepth = 0;
      while (selEnd < cur.length) {
        const ch = cur[selEnd];
        if (ch === "(") pDepth++;
        else if (ch === ")") pDepth = Math.max(0, pDepth - 1);
        else if (pDepth === 0 && ",{".includes(ch)) break;
        selEnd++;
      }

      const before = prefixChunk.slice(selStart);
      const after = cur.slice(closeParen + 1, selEnd);
      const args = splitTopLevelCommas(inner);
      const expanded = args.map((arg) => `${before}${arg}${after}`).join(",");

      out = prefixChunk.slice(0, selStart) + expanded;
      i = selEnd;
      changed = true;
    }

    cur = out;
    if (!changed) break;
  }
  return cur;
}

export function downlevelCssForCatalina(inputCss) {
  let css = inputCss;

  // 1. Convert all oklch(...) literals to sRGB hex/rgba
  css = css.replace(
    /oklch\(\s*([0-9.]+%?)\s+([0-9.]+)\s+([0-9.]+)(?:\s*\/\s*([0-9.]+%?))?\s*\)/gi,
    (_m, l, c, h, a) => oklchToSrgb(l, c, h, a)
  );

  // Collect resolved --color-* hex variables for color-mix() resolution
  const cssVars = new Map();
  for (const m of css.matchAll(/(--[a-zA-Z0-9_-]+)\s*:\s*(#[0-9a-fA-F]{3,8})\b/g)) {
    cssVars.set(m[1], m[2]);
  }

  // 2. Unwrap @layer blocks in source order and drop bare `@layer name;` declarations
  for (let pass = 0; pass < 3; pass++) {
    const next = transformAtRules(css, "@layer", ({ body }) => (body === null ? "" : body));
    if (next === css) break;
    css = next;
  }

  // 3. Remove @property rules (unsupported on Safari < 16.4)
  css = transformAtRules(css, "@property", () => "");

  // 4. Handle @supports blocks emitted by Tailwind v4
  for (let pass = 0; pass < 4; pass++) {
    const next = transformAtRules(css, "@supports", ({ header, body, full }) => {
      if (body === null) return "";
      // Tailwind's @property fallback block -> unwrap unconditionally for Safari 13-15.6
      if (header.includes("margin-trim") || header.includes("rgb(from")) {
        return body;
      }
      // Tailwind's color-mix override block -> keep converted accent/emerald rules, drop redundant fallbacks
      if (header.includes("color-mix(")) {
        const converted = replaceAllColorMix(body, cssVars);
        // Only emit if no raw color-mix remains
        return converted.includes("color-mix(") ? "" : converted;
      }
      // Tailwind's placeholder fallback wrapper (`-apple-pay-button` / `contain-intrinsic-size`)
      if (header.includes("-apple-pay-button") || header.includes("contain-intrinsic-size")) {
        return replaceAllColorMix(body, cssVars);
      }
      return full;
    });
    if (next === css) break;
    css = next;
  }

  // Convert any remaining inline color-mix() expressions
  css = replaceAllColorMix(css, cssVars);

  // 5. Strip ::backdrop from shared selector lists so Safari < 15.4 does not drop `*` resets
  css = css
    .replace(/,\s*::backdrop\b/g, "")
    .replace(/\b::backdrop\s*,/g, "");

  // 6. Expand logical inset properties for Safari 13.0-14.0
  css = css.replace(/(?<=[{;])\s*inset-inline\s*:\s*([^;{}]+)/g, (_m, val) => {
    const v = val.trim();
    return `left:${v};right:${v}`;
  });
  css = css.replace(/(?<=[{;])\s*inset-block\s*:\s*([^;{}]+)/g, (_m, val) => {
    const v = val.trim();
    return `top:${v};bottom:${v}`;
  });
  css = css.replace(/(?<=[{;])\s*inset\s*:\s*([^;{}]+)/g, (_m, val) => {
    const v = val.trim();
    return `top:${v};right:${v};bottom:${v};left:${v}`;
  });

  // 7. Convert individual CSS `translate:` and `scale:` properties to classic `transform:` (Safari 13.0+)
  const COMBINED_TW_TRANSFORM =
    "transform:translate(var(--tw-translate-x,0),var(--tw-translate-y,0)) scale(var(--tw-scale-x,1),var(--tw-scale-y,1))";
  css = css.replace(
    /(?<=[{;])\s*translate\s*:\s*var\(--tw-translate-x\)\s+var\(--tw-translate-y\)/g,
    COMBINED_TW_TRANSFORM
  );
  css = css.replace(
    /(?<=[{;])\s*scale\s*:\s*var\(--tw-scale-x\)\s+var\(--tw-scale-y\)/g,
    COMBINED_TW_TRANSFORM
  );
  css = css.replace(/(?<=[{;])\s*scale\s*:\s*([0-9.%]+)/g, (_m, raw) => {
    const v = raw.trim();
    const num = v.endsWith("%") ? String(parseFloat(v) / 100) : v;
    return `--tw-scale-x:${num};--tw-scale-y:${num};${COMBINED_TW_TRANSFORM}`;
  });

  // 8. Unwrap :where(...) and :is(...) selectors for Safari 13.0-13.1
  css = unwrapWhereAndIs(css);

  return css;
}

/** Vite plugin active only in Catalina builds (`VELUNE_CATALINA=1`). */
export function catalinaCompatPlugin() {
  return {
    name: "velune-catalina-css-compat",
    apply: "build",
    generateBundle(_options, bundle) {
      for (const asset of Object.values(bundle)) {
        if (asset.type === "asset" && asset.fileName.endsWith(".css")) {
          const raw =
            typeof asset.source === "string"
              ? asset.source
              : Buffer.from(asset.source).toString("utf-8");
          asset.source = downlevelCssForCatalina(raw);
        }
      }
    },
  };
}
