import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

const lock = JSON.parse(readFileSync(join(ROOT, 'package-lock.json'), 'utf8'));
const packages = lock.packages || {};

const HARD_DISALLOWED = /\b(GPL-2|GPL-3|AGPL|CPML|CC-BY-NC|NONCOMMERCIAL)\b/i;
const flagged = [];
const lgplNodeOnly = [];
const unknowns = [];
const counts = {};

for (const [pkgPath, info] of Object.entries(packages)) {
  if (!pkgPath) continue;
  const lic = typeof info.license === 'string' ? info.license : JSON.stringify(info.license ?? 'UNKNOWN');
  counts[lic] = (counts[lic] || 0) + 1;

  if (lic === '"UNKNOWN"') {
    unknowns.push(pkgPath);
  }
  if (pkgPath.includes('sharp') && /LGPL/i.test(lic)) {
    lgplNodeOnly.push({ pkgPath, license: lic });
    continue;
  }
  if (
    (/\bGPL\b/i.test(lic) && !/LGPL/i.test(lic)) ||
    HARD_DISALLOWED.test(lic) ||
    pkgPath.includes('phonemizer') ||
    pkgPath.includes('espeak')
  ) {
    flagged.push({ pkgPath, license: lic });
  }
}

console.log('Dependency license counts:', counts);
console.log('Workspace/internal UNKNOWN entries (local workspace packages):', unknowns);
console.log(
  `Node-only transitive sharp/libvips entries (not bundled in browser/mobile audio builds): ${lgplNodeOnly.length}`,
);

if (flagged.length > 0) {
  console.error('FLAGGED INELIGIBLE PACKAGES:', flagged);
  process.exit(1);
}
console.log('PASS: Zero GPL, AGPL, noncommercial, espeak-ng, or phonemizer packages in lockfile.');
