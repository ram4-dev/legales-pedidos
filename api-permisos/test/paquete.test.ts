import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const aqui = (ruta: string): URL => new URL(`../${ruta}`, import.meta.url);
const contrato = (ruta: string): URL => new URL(`../../contrato/${ruta}`, import.meta.url);
const leerJson = (url: URL): Record<string, unknown> => JSON.parse(readFileSync(url, 'utf8')) as Record<string, unknown>;

test('CA-P1: package.json es ESM, pide node >=26, no tiene dependencies, sus devDependencies son las del contrato y tiene start, test y typecheck', () => {
  const p = leerJson(aqui('package.json'));
  const a = leerJson(contrato('package.json'));
  assert.equal(p['type'], 'module');
  assert.deepEqual(p['engines'], { node: '>=26' });
  assert.equal('dependencies' in p, false);
  assert.deepEqual(p['devDependencies'], a['devDependencies']);
  const scripts = p['scripts'] as Record<string, string>;
  for (const s of ['start', 'test', 'typecheck']) assert.equal(typeof scripts[s], 'string', s);
});

test('CA-P1: existen package-lock.json y .gitignore con node_modules/, y tsconfig.json es igual al del contrato', () => {
  assert.ok(existsSync(aqui('package-lock.json')));
  assert.ok(readFileSync(aqui('.gitignore'), 'utf8').split('\n').includes('node_modules/'));
  assert.equal(readFileSync(aqui('tsconfig.json'), 'utf8'), readFileSync(contrato('tsconfig.json'), 'utf8'));
});

const SRC = new URL('../src/', import.meta.url);
const fuentes = (): { nombre: string; texto: string }[] =>
  readdirSync(SRC).filter((n) => n.endsWith('.ts')).map((nombre) => ({ nombre, texto: readFileSync(new URL(nombre, SRC), 'utf8') }));

test('CA-P9: src no usa RepositorioDocumentos', () => {
  for (const { nombre, texto } of fuentes()) assert.ok(!/RepositorioDocumentos/.test(texto), nombre);
});

test('CA-P20: el único .listen( de src está en http.ts y usa 127.0.0.1', () => {
  const con = fuentes().filter(({ texto }) => texto.includes('.listen('));
  assert.deepEqual(con.map((f) => f.nombre), ['http.ts']);
  assert.match(con[0]?.texto ?? '', /\.listen\([^)]*'127\.0\.0\.1'/);
});

test('CA-P21: src solo importa node:*, ./*.ts y el index del contrato', () => {
  const fuentesSrc = fuentes();
  assert.ok(fuentesSrc.length >= 5);
  for (const { nombre, texto } of fuentesSrc) {
    const especificadores = [...texto.matchAll(/from\s+'([^']+)'/g), ...texto.matchAll(/import\(\s*'([^']+)'/g)].map((m) => m[1] ?? '');
    for (const e of especificadores) {
      assert.ok(/^node:[a-z/]+$/.test(e) || /^\.\/[a-z-]+\.ts$/.test(e) || e === '../../contrato/src/index.ts', `${nombre}: ${e}`);
    }
  }
});

test('independencia: ni src ni test importan nada de app; solo el contrato neutro de la raíz', () => {
  const carpetas = [new URL('../src/', import.meta.url), new URL('../test/', import.meta.url)];
  for (const c of carpetas) {
    for (const nombre of readdirSync(c).filter((n) => n.endsWith('.ts'))) {
      const texto = readFileSync(new URL(nombre, c), 'utf8');
      assert.ok(!/from\s+'[^']*\/app\//.test(texto) && !/import\(\s*'[^']*\/app\//.test(texto), nombre);
    }
  }
});

test('CA-P21: src no contiene any, TODO, enum ni namespace', () => {
  for (const { nombre, texto } of fuentes()) {
    for (const re of [/\bany\b/, /TODO/, /\benum\b/, /\bnamespace\b/]) assert.ok(!re.test(texto), `${nombre}: ${String(re)}`);
  }
});

test('CA-H19: http.ts verifica con verificarFirma del contrato, sin node:crypto ni secretoValido, y src no compara el secreto con ===, !== ni includes', () => {
  const http = fuentes().find((f) => f.nombre === 'http.ts')?.texto ?? '';
  assert.ok(http.includes('verificarFirma'));
  for (const prohibido of ['node:crypto', 'timingSafeEqual', 'secretoValido']) assert.ok(!http.includes(prohibido), prohibido);
  const comparacion = /\.secreto\s*[!=]==|[!=]==\s*[\w.]*\.secreto\b|\.secreto\)?\.includes\(|includes\([\w.]*\.secreto\b/;
  for (const { nombre, texto } of fuentes()) assert.ok(!comparacion.test(texto), nombre);
});

test('CA-H28: api-permisos/src no menciona x-secreto-servicio ni CABECERA_SECRETO', () => {
  for (const { nombre, texto } of fuentes()) assert.ok(!texto.includes('x-secreto-servicio') && !texto.includes('CABECERA_SECRETO'), nombre);
});

test('CA-H24: main.ts usa leerEntorno; src no llama a app (ni llamarInterno ni URL_APP) ni menciona FICHAS', () => {
  const main = fuentes().find((f) => f.nombre === 'main.ts')?.texto ?? '';
  assert.ok(main.includes('leerEntorno'));
  for (const { nombre, texto } of fuentes()) assert.ok(!/llamarInterno|URL_APP|FICHAS|lectura-memoria/.test(texto), nombre);
});

test('CA-U12: http.ts verifica las consultas con verificarFirmaConCuerpo antes de JSON.parse y no importa node:crypto', () => {
  const http = fuentes().find((f) => f.nombre === 'http.ts')?.texto ?? '';
  const verificar = http.indexOf('verificarFirmaConCuerpo(');
  const leer = http.indexOf('leerCuerpo(');
  const parsear = http.indexOf('parsear(bytes');
  const consulta = http.indexOf('consultaVisibles(');
  assert.ok(verificar >= 0 && leer >= 0 && parsear >= 0 && consulta >= 0);
  assert.ok(leer < verificar, 'primero el cuerpo con tope');
  assert.ok(verificar < parsear, 'la firma se verifica antes de parsear');
  assert.ok(verificar < consulta, 'la firma se verifica antes de interpretar la consulta');
  assert.ok(!http.includes('node:crypto'));
  const cuerpo = fuentes().find((f) => f.nombre === 'cuerpo.ts')?.texto ?? '';
  assert.ok(cuerpo.length > 0 && !cuerpo.includes('node:crypto'));
});
