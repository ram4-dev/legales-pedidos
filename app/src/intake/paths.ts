import { realpathSync } from 'node:fs';
import { sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// Sole owner of "this real path is inside the repo". The root is the REPO root (three levels above
// app/src/intake/), not app/: a database or credentials in front/ or at the root are rejected too.
// The root is computed on every call.
export function insideRepo(realPath: string): boolean {
  const root = realpathSync(fileURLToPath(new URL('../../../', import.meta.url)));
  return realPath === root || realPath.startsWith(root + sep);
}
