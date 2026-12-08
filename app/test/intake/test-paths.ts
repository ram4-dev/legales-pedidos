import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Sole owner of the Intake test paths (absolute, no trailing slash).
export const APP = resolve(fileURLToPath(new URL('../../', import.meta.url)));
export const SRC_INTAKE = join(APP, 'src', 'intake');
export const TEST_INTAKE = join(APP, 'test', 'intake');
export const DEMO = join(SRC_INTAKE, 'fixtures', 'demo-inbox');
