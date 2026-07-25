/**
 * Static verifier for the admin console.
 *
 * The recurring defect in this UI has been referencing something that does not
 * exist — a CSS class with no rule, an element id that is not in the HTML, an
 * API path with no route, a capability that is not in the server's list. Those
 * are all cheap to check mechanically, so this does it in one pass.
 *
 * Usage: node scripts/verify-ui.mjs        (no server needed)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BACKEND = path.resolve(HERE, '..');
const REPO = path.resolve(BACKEND, '..');
const ADMIN = path.join(REPO, 'admin');

const { CAPABILITY_KEYS } = await import(pathToFileURL(path.join(BACKEND, 'src/config.js')).href);

let failures = 0;
let checks = 0;
const problem = (msg) => { failures += 1; console.log(`  FAIL ${msg}`); };
const pass = (msg) => { checks += 1; console.log(`  ok   ${msg}`); };
const section = (name) => console.log(`\n── ${name}`);

const read = (f) => fs.readFileSync(f, 'utf8');

/** Replaces every `${ ... }` with a single X, respecting nested braces. */
function collapseInterpolations(src) {
  let out = '';
  for (let i = 0; i < src.length; i += 1) {
    if (src[i] === '$' && src[i + 1] === '{') {
      let depth = 1;
      let j = i + 2;
      while (j < src.length && depth > 0) {
        if (src[j] === '{') depth += 1;
        else if (src[j] === '}') depth -= 1;
        j += 1;
      }
      out += 'X';
      i = j - 1;
    } else {
      out += src[i];
    }
  }
  return out;
}
const walk = (dir, out = []) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
};

const allFiles = walk(ADMIN);
const htmlFiles = allFiles.filter((f) => f.endsWith('.html'));
const jsFiles = allFiles.filter((f) => f.endsWith('.js'));
const css = read(path.join(ADMIN, 'assets/admin.css'));

/* ============================================ 1. import paths resolve */
section('ES module imports resolve');
{
  let bad = 0;
  for (const file of jsFiles) {
    for (const m of read(file).matchAll(/^\s*import\s[^'"]*['"](\.[^'"]+)['"]/gm)) {
      const resolved = path.resolve(path.dirname(file), m[1]);
      if (!fs.existsSync(resolved)) {
        problem(`${path.relative(ADMIN, file)} imports missing ${m[1]}`);
        bad += 1;
      }
    }
  }
  if (!bad) pass(`all relative imports across ${jsFiles.length} modules resolve`);
}

/* ================================== 2. html asset references resolve */
section('HTML asset references resolve');
{
  let bad = 0;
  for (const file of htmlFiles) {
    const src = read(file);
    for (const m of src.matchAll(/(?:src|href)="(?!https?:|#|mailto:)([^"]+)"/g)) {
      const ref = m[1];
      if (ref.endsWith('.html')) continue; // page links checked separately
      const resolved = path.resolve(path.dirname(file), ref.replace(/^\//, ''));
      if (!fs.existsSync(resolved)) {
        problem(`${path.basename(file)} references missing asset ${ref}`);
        bad += 1;
      }
    }
  }
  if (!bad) pass(`all asset references across ${htmlFiles.length} pages resolve`);
}

/* ======================================== 3. page links point at pages */
section('Internal page links exist');
{
  let bad = 0;
  for (const file of [...htmlFiles, ...jsFiles]) {
    const src = read(file);
    for (const m of src.matchAll(/(?:href|location\.replace\(|location\.href\s*=\s*)['"]\/?([a-z-]+\.html)/g)) {
      if (!fs.existsSync(path.join(ADMIN, m[1]))) {
        problem(`${path.basename(file)} links to missing page ${m[1]}`);
        bad += 1;
      }
    }
  }
  if (!bad) pass('all internal .html links exist');
}

/* ====================== 4. getElementById targets exist in the page HTML */
section('Element ids referenced by page controllers exist');
{
  // Map each page module to its page(s) via the <script src> reference.
  const moduleToPages = new Map();
  for (const file of htmlFiles) {
    for (const m of read(file).matchAll(/<script[^>]+src="([^"]+)"/g)) {
      const modPath = path.resolve(path.dirname(file), m[1]);
      if (!moduleToPages.has(modPath)) moduleToPages.set(modPath, []);
      moduleToPages.get(modPath).push(file);
    }
  }

  let bad = 0;
  for (const [modPath, pages] of moduleToPages) {
    if (!fs.existsSync(modPath)) continue;
    const modSrc = read(modPath);
    const wanted = new Set();
    for (const m of modSrc.matchAll(/getElementById\(\s*['"]([^'"]+)['"]/g)) wanted.add(m[1]);
    for (const m of modSrc.matchAll(/\bel\(\s*['"]([^'"]+)['"]/g)) wanted.add(m[1]);

    for (const page of pages) {
      const pageSrc = read(page);
      // Ids created at runtime by the module itself are fine.
      const runtimeIds = new Set([...modSrc.matchAll(/id="([^"${}]+)"/g)].map((m) => m[1]));
      for (const id of wanted) {
        if (runtimeIds.has(id)) continue;
        if (!new RegExp(`id="${id}"`).test(pageSrc)) {
          problem(`${path.basename(modPath)} looks up #${id}, absent from ${path.basename(page)}`);
          bad += 1;
        }
      }
    }
  }
  if (!bad) pass('every getElementById target exists in its page');
}

/* ============================= 5. CSS classes used are actually defined */
section('CSS classes are defined');
{
  const definedGlobal = new Set([...css.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]));
  // Names used purely as JS hooks, never styled.
  const HOOK = /(^js-)|(-btn$)/;

  const undefinedUse = new Map();
  for (const file of allFiles.filter((f) => /\.(html|js)$/.test(f))) {
    if (file.endsWith('admin.css')) continue;
    const src = read(file);
    const localStyle = [...src.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
    const definedLocal = new Set([...localStyle.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]));

    const used = new Set();
    for (const m of src.matchAll(/class="([^"${}]+)"/g)) m[1].split(/\s+/).filter(Boolean).forEach((c) => used.add(c));
    for (const m of src.matchAll(/className\s*=\s*['"`]([^'"`${}]+)/g)) m[1].split(/\s+/).filter(Boolean).forEach((c) => used.add(c));

    for (const cls of used) {
      if (definedGlobal.has(cls) || definedLocal.has(cls) || HOOK.test(cls)) continue;
      if (!undefinedUse.has(cls)) undefinedUse.set(cls, new Set());
      undefinedUse.get(cls).add(path.basename(file));
    }
  }
  if (undefinedUse.size) {
    for (const [cls, files] of [...undefinedUse].sort()) {
      problem(`.${cls} used in ${[...files].join(', ')} but defined nowhere`);
    }
  } else {
    pass('every class used has a rule');
  }
}

/* ============================ 6. no per-page <style> blocks (one system) */
section('Pages use the shared stylesheet only');
{
  const offenders = htmlFiles.filter((f) => /<style>/.test(read(f)));
  if (offenders.length) {
    for (const f of offenders) problem(`${path.basename(f)} defines its own <style> block`);
  } else {
    pass('no page defines its own <style> block');
  }
}

/* ======================== 7. capabilities referenced exist server-side */
section('Capabilities match the server');
{
  const valid = new Set(CAPABILITY_KEYS);
  const found = new Map();
  for (const file of jsFiles) {
    const src = read(file);
    for (const m of src.matchAll(/hasCapability\(\s*['"]([^'"]+)['"]/g)) {
      if (!found.has(m[1])) found.set(m[1], new Set());
      found.get(m[1]).add(path.basename(file));
    }
    // capability / anyCapability declared in nav config objects
    for (const m of src.matchAll(/\bcapability:\s*'([^']+)'/g)) {
      if (!found.has(m[1])) found.set(m[1], new Set());
      found.get(m[1]).add(path.basename(file));
    }
    for (const m of src.matchAll(/anyCapability:\s*\[([^\]]+)\]/g)) {
      for (const cm of m[1].matchAll(/'([^']+)'/g)) {
        if (!found.has(cm[1])) found.set(cm[1], new Set());
        found.get(cm[1]).add(path.basename(file));
      }
    }
  }
  let bad = 0;
  for (const [cap, files] of [...found].sort()) {
    if (!valid.has(cap)) { problem(`capability "${cap}" (${[...files].join(', ')}) is not in the server's list`); bad += 1; }
  }
  if (!bad) pass(`all ${found.size} referenced capabilities exist server-side`);
}

/* ================================ 8. API paths match a declared route */
section('API paths match server routes');
{
  const routes = [];
  const routeDir = path.join(BACKEND, 'src/routes');
  for (const rf of fs.readdirSync(routeDir)) {
    const prefix = rf === 'auth.routes.js' ? '/api/auth' : '/api';
    for (const m of read(path.join(routeDir, rf)).matchAll(/router\.(get|post|patch|put|delete)\(\s*'([^']+)'/g)) {
      routes.push({ method: m[1].toUpperCase(), path: prefix + m[2] });
    }
  }
  // Turn '/api/users/:id/role' into a matcher, and the client's
  // '/api/users/${userId}/role' into a comparable literal.
  const matchers = routes.map((r) => ({
    ...r,
    re: new RegExp(`^${r.path.replace(/:[A-Za-z]+/g, '[^/]+').replace(/\//g, '\\/')}$`),
  }));

  const seen = new Map();
  for (const file of jsFiles) {
    // Collapse ${...} first. An interpolation can contain quotes
    // (`${branchId || 'default'}`) or an object literal (`${qs({ days })}`),
    // so this counts braces rather than pattern-matching.
    const src = collapseInterpolations(read(file));
    for (const m of src.matchAll(/['"`](\/api\/[^'"`?\s]*)/g)) {
      const raw = m[1].replace(/\/$/, '');
      if (!raw.startsWith('/api/')) continue;
      if (!seen.has(raw)) seen.set(raw, new Set());
      seen.get(raw).add(path.basename(file));
    }
  }

  let bad = 0;
  for (const [p, files] of [...seen].sort()) {
    // A trailing X is an interpolated query string (`…/kpis${qs({…})}`), so try
    // the path with it stripped as well as verbatim.
    const candidates = p.endsWith('X') ? [p, p.slice(0, -1)] : [p];
    if (!candidates.some((c) => matchers.some((r) => r.re.test(c)))) {
      problem(`${p} (${[...files].join(', ')}) matches no server route`);
      bad += 1;
    }
  }
  if (!bad) pass(`all ${seen.size} API paths match a declared route`);
}

/* =============================================================== summary */
console.log(`\n${'='.repeat(64)}`);
if (failures) {
  console.log(`${checks} checks passed, ${failures} problem(s) found`);
  process.exit(1);
}
console.log(`All ${checks} static UI checks passed.`);
