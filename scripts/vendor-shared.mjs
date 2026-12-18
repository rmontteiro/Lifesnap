// Cloud Functions are deployed from functions/ alone, and Cloud Build installs their
// dependencies from npm, where @lifesnap/shared does not exist. This packs the built
// shared package into functions/vendor/ so the deploy can install it from the tarball.
// Run after `npm run build -w @lifesnap/shared` (the root `build` script does both).
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const vendor = join(root, 'functions', 'vendor');
mkdirSync(vendor, { recursive: true });
execFileSync('npm', ['pack', join(root, 'shared'), '--pack-destination', vendor, '--silent'], { stdio: 'inherit' });

// npm installs the tarball as a copy; refresh it so local builds and tests use the code just built.
const installed = join(root, 'functions', 'node_modules', '@lifesnap', 'shared');
if (existsSync(installed) && !lstatSync(installed).isSymbolicLink()) {
  rmSync(join(installed, 'dist'), { recursive: true, force: true });
  cpSync(join(root, 'shared', 'dist'), join(installed, 'dist'), { recursive: true });
}
