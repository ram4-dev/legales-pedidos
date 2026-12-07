import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Único dueño de las rutas de los tests del Intake (absolutas, sin barra final).
export const APP = resolve(fileURLToPath(new URL('../../', import.meta.url)));
export const SRC_INTAKE = join(APP, 'src', 'intake');
export const TEST_INTAKE = join(APP, 'test', 'intake');
export const DEMO = join(SRC_INTAKE, 'fixtures', 'bandeja-demo');
