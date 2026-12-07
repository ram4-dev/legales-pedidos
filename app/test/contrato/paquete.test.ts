import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const aqui = new URL('../../', import.meta.url);
const leer = (base: URL, f: string): string => readFileSync(new URL(f, base), 'utf8');

test('CA-C1: app/package.json es ESM, pide node >=26, tiene postal-mime como única dependencia y los scripts del Intake', () => {
  const app = JSON.parse(leer(aqui, 'package.json'));
  assert.equal(app.type, 'module');
  assert.equal(app.engines.node, '>=26');
  assert.deepEqual(app.dependencies, { 'postal-mime': '4.2.1' });
  assert.deepEqual(app.devDependencies, { typescript: '7.0.2', '@types/node': '26.6.11' });
  assert.equal(app.scripts['demo-intake'], 'node src/intake/cli.ts src/intake/fixtures/bandeja-demo');
  assert.equal(app.scripts.recibir, 'node src/intake/recibir.ts');
  assert.equal(app.scripts['autorizar-gmail'], 'node src/intake/autorizar-gmail.ts');
  assert.equal('start' in app.scripts, false);
});

test('CA-C1: existen package-lock.json con postal-mime 4.2.1, .gitignore con node_modules/ y los reportes, y tsconfig.json estricto', () => {
  const lock = JSON.parse(leer(aqui, 'package-lock.json'));
  assert.equal(lock.packages['node_modules/postal-mime'].version, '4.2.1');
  assert.equal(lock.packages[''].dependencies['postal-mime'], '4.2.1');
  const lineas = leer(aqui, '.gitignore').split('\n').map((l) => l.trim());
  for (const patron of ['node_modules/', 'reporte.json', 'reporte-prueba-*.json']) {
    assert.ok(lineas.includes(patron), `falta «${patron}» en .gitignore`);
  }
  const { include, compilerOptions } = JSON.parse(leer(aqui, 'tsconfig.json'));
  assert.deepEqual(include, ['src', 'test']);
  for (const opcion of ['strict', 'erasableSyntaxOnly', 'verbatimModuleSyntax', 'noUncheckedIndexedAccess', 'allowImportingTsExtensions', 'noEmit']) {
    assert.equal(compilerOptions[opcion], true, `tsconfig: ${opcion} debe ser true`);
  }
});

test('CA-C3: app/README.md explica qué exporta el contrato y cómo importarlo desde un paquete hermano', () => {
  const readme = leer(aqui, 'README.md');
  for (const s of [
    'leerDesde', 'cursor', 'numeroDeCursor', 'decidir', 'huellaDe', 'camposVisibles', 'QUE_VE', 'RepositorioDocumentos', 'empresa.test',
    '../../app/src/contrato/index.ts', '"type": "module"', 'npm ci', 'npm run typecheck', 'npm test',
    'no importa nada fuera de su carpeta', 'nunca llevan contenido', '404', 'responsable actual',
  ]) {
    assert.ok(readme.includes(s), `falta «${s}»`);
  }
});
