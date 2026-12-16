import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const jsFiles = ['theme-init.js', 'app.js', 'data/countries.js', 'data/world-map.js'];

let errors = 0;
function fail(msg) {
  console.error(`FAIL: ${msg}`);
  errors++;
}

// 1. JavaScript syntax check
for (const rel of jsFiles) {
  const full = path.join(root, rel);
  try {
    execFileSync(process.execPath, ['--check', full], { stdio: 'pipe' });
  } catch (err) {
    fail(`Syntax error in ${rel}: ${err.stderr?.toString() || err.message}`);
  }
}

// 2. Security gate: zero DOM-XSS sinks in JS
const bannedJsPatterns = [
  { name: 'innerHTML', re: /\binnerHTML\b/ },
  { name: 'outerHTML', re: /\bouterHTML\b/ },
  { name: 'insertAdjacentHTML', re: /\binsertAdjacentHTML\b/ },
  { name: 'document.write', re: /\bdocument\.write\b/ },
  { name: 'eval()', re: /\beval\s*\(/ },
  { name: 'new Function', re: /\bnew\s+Function\b/ },
  { name: 'javascript: URL', re: /javascript:/i },
];

for (const rel of ['theme-init.js', 'app.js', 'data/countries.js']) {
  const src = fs.readFileSync(path.join(root, rel), 'utf8');
  for (const { name, re } of bannedJsPatterns) {
    if (re.test(src)) {
      fail(`Forbidden security sink "${name}" found in ${rel}`);
    }
  }
}

// 3. Security gate: HTML CSP, no inline event handlers, no external scripts without SRI
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
if (!/http-equiv=["']Content-Security-Policy["']/i.test(html) || !/script-src\s+'self'/.test(html)) {
  fail('Missing strict Content-Security-Policy meta with script-src \'self\' in index.html');
}
if (!/name=["']referrer["']\s+content=["']no-referrer["']/i.test(html)) {
  fail('Missing <meta name="referrer" content="no-referrer"> in index.html');
}
if (/\son[a-z]+\s*=/i.test(html)) {
  fail('Inline event handler (on*=) found in index.html');
}
const externalScriptRe = /<script\b[^>]*\bsrc=["']https?:\/\/[^"']+["'][^>]*>/gi;
for (const match of html.matchAll(externalScriptRe)) {
  if (!/\bintegrity=/.test(match[0])) {
    fail(`External script without SRI integrity attribute: ${match[0]}`);
  }
}
const inlineScriptRe = /<script\b(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/gi;
if (inlineScriptRe.test(html)) {
  fail('Inline <script> block found in index.html (breaks strict script-src \'self\')');
}

// 4. Dataset & DOM integrity check (197 countries + all DOM IDs exist)
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, 'data/countries.js'), 'utf8'), sandbox);
vm.runInNewContext(fs.readFileSync(path.join(root, 'data/world-map.js'), 'utf8'), sandbox);

const countries = sandbox.window.COUNTRIES;
const mapData = sandbox.window.WORLD_MAP;
if (!Array.isArray(countries) || countries.length !== 197) {
  fail(`Expected 197 countries, got ${countries?.length}`);
} else {
  const codes = new Set(countries.map(c => c.code));
  if (codes.size !== 197) fail(`Duplicate country codes detected (${codes.size} unique of 197)`);
  const unclickable = countries.filter(
    c => !mapData?.paths?.[c.code] && !(mapData?.points?.[c.code] && mapData.points[c.code].micro)
  );
  if (unclickable.length > 0) {
    fail(`Unclickable countries without polygon or microstate marker: ${unclickable.map(c => c.code).join(', ')}`);
  }
}

const appSrc = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const referencedIds = [...appSrc.matchAll(/getElementById\('([^']+)'\)/g)].map(m => m[1]);
const missingIds = referencedIds.filter(id => !html.includes(`id="${id}"`));
if (missingIds.length > 0) {
  fail(`DOM IDs referenced in app.js missing from index.html: ${missingIds.join(', ')}`);
}

if (errors > 0) {
  console.error(`\nVerification failed with ${errors} error(s).`);
  process.exit(1);
}

console.log(`OK: syntax (${jsFiles.length} files), 0 XSS sinks, strict CSP, 197 countries verified, ${referencedIds.length} DOM IDs matched.`);
