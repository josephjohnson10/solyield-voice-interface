import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const OUT_DIR = resolve(ROOT, '..', 'submission_artifacts');

mkdirSync(OUT_DIR, { recursive: true });
const zipPath = join(OUT_DIR, 'Source_Code.zip');

if (existsSync(zipPath)) {
  execSync(`rm -f "${zipPath}"`);
}

execSync(
  `zip -r -q "${zipPath}" . -x "node_modules/*" "*/node_modules/*" ".git/*" "*/dist/*" "dist/*" "apps/web/public/models/*" "apps/web/public/ort/*" "temp/*" "*.log"`,
  { cwd: ROOT, stdio: 'inherit' },
);

const sizeMb = (statSync(zipPath).size / (1024 * 1024)).toFixed(2);
let sha = '(commit changes first with git add -A && git commit)';
try {
  sha = execSync('git rev-parse HEAD', { cwd: ROOT }).toString().trim();
} catch {
  // no commit yet
}

console.log(`Created ${zipPath} (${sizeMb} MB)`);
console.log(`Git HEAD SHA: ${sha}`);
