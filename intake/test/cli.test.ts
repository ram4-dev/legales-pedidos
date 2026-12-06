import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { eml } from './ayudas.ts';

// E2E de proceso: node src/cli.ts sobre carpetas temporales (CA-6, CA-I1, CA-I2, §3.4).

const INTAKE = fileURLToPath(new URL('..', import.meta.url));
const DIRECTORIO = JSON.stringify({ U01: 'laura.gomez@empresa.test' });

let raiz = '';
let vacia = '';
let chica = '';

function correr(...args: string[]) {
  const r = spawnSync(process.execPath, ['src/cli.ts', ...args], { cwd: INTAKE, encoding: 'utf8' });
  return { codigo: r.status, stdout: r.stdout, stderr: r.stderr };
}

before(async () => {
  raiz = await mkdtemp(join(tmpdir(), 'cli-'));
  vacia = join(raiz, 'vacia');
  chica = join(raiz, 'chica');
  await mkdir(vacia);
  await writeFile(join(vacia, 'directorio.json'), DIRECTORIO);
  await mkdir(join(chica, 'correo'), { recursive: true });
  await writeFile(join(chica, 'directorio.json'), DIRECTORIO);
  await writeFile(
    join(chica, 'correo', 'm01.eml'),
    eml(
      [
        'From: Laura Gomez <laura.gomez@empresa.test>',
        'To: legales@empresa.test',
        'Date: Mon, 16 Nov 2026 12:10:00 +0000',
        'Message-ID: <m01@empresa.test>',
        'Subject: NDA con Acme',
        'Content-Type: text/plain; charset=utf-8',
      ],
      'NDA con Acme Logística S.A. para evaluar la integración del sistema de envíos',
    ),
  );
});

after(async () => {
  await rm(raiz, { recursive: true, force: true });
});

test('CA-6: bandeja vacía: código 0, `0 mensajes, 0 pedidos` y `Sin esperado.json`', () => {
  const r = correr(vacia);
  assert.equal(r.codigo, 0, r.stderr);
  assert.match(r.stdout, /^0 mensajes, 0 pedidos$/m);
  assert.match(r.stdout, /Sin esperado\.json/);
  assert.equal(r.stderr, '');
});

test('CA-6: ruta inexistente: código 1 y stderr con la ruta', () => {
  const ruta = join(raiz, 'no-existe');
  const r = correr(ruta);
  assert.equal(r.codigo, 1);
  assert.ok(r.stderr.includes(ruta), r.stderr);
  assert.equal(r.stdout, '');
});

test('CA-6: sin directorio.json: código 1 y stderr con la ruta', async () => {
  const sinDirectorio = join(raiz, 'sin-directorio');
  await mkdir(sinDirectorio);
  const r = correr(sinDirectorio);
  assert.equal(r.codigo, 1);
  assert.ok(r.stderr.includes(sinDirectorio), r.stderr);
  assert.equal(r.stdout, '');
});

test('CA-I2: sin argumentos, opción desconocida o --salida sin valor: uso en stderr, código 1, stdout vacío', () => {
  for (const args of [[], ['--nada', vacia], [vacia, '--salida'], [vacia, '--salida='], ['--salida']]) {
    const r = correr(...args);
    assert.equal(r.codigo, 1, args.join(' '));
    assert.match(r.stderr, /Uso: node src\/cli\.ts <bandeja> \[--salida <archivo>\]/, args.join(' '));
    assert.equal(r.stdout, '', args.join(' '));
  }
});

test('CA-I1: --salida en carpeta inexistente: código 1, resumen impreso y stderr con la ruta y el código', () => {
  const salida = join(raiz, 'no-existe', 'reporte.json');
  const r = correr(chica, '--salida', salida);
  assert.equal(r.codigo, 1);
  assert.match(r.stdout, /^1 mensajes, 1 pedidos$/m);
  assert.equal(r.stderr.trim(), `No se pudo escribir ${salida}: ENOENT`);
});

test('§3.4: bandeja chica con --salida: claves en orden, `evaluacion: null` y resumen en stdout', async () => {
  const salida = join(raiz, 'reporte.json');
  const r = correr(chica, '--salida', salida);
  assert.equal(r.codigo, 0, r.stderr);
  assert.match(r.stdout, /^1 mensajes, 1 pedidos$/m);
  assert.match(r.stdout, /Derivaciones a Triage: 1/);

  const texto = await readFile(salida, 'utf8');
  assert.ok(texto.endsWith('}\n'));
  assert.ok(texto.startsWith('{\n  "mensajesLeidos": 1,'), 'indentación de 2 espacios');
  const reporte = JSON.parse(texto);
  assert.deepEqual(Object.keys(reporte), [
    'mensajesLeidos', 'erroresLectura', 'pedidos', 'fusiones', 'posiblesDuplicados',
    'derivaciones', 'avisos', 'eventos', 'evaluacion',
  ]);
  assert.equal(reporte.evaluacion, null);
  assert.equal(reporte.pedidos[0].id, 'P-0001');
  assert.equal(reporte.pedidos[0].tipo, 'nda');
  assert.equal(reporte.pedidos[0].campos.contraparte, 'Acme Logística S.A.');
  assert.equal(reporte.eventos[0].accion, 'pedido_creado');
});

test('--salida relativa se resuelve contra el cwd y sobrescribe el archivo', async () => {
  const nombre = `reporte-prueba-${process.pid}.json`;
  const destino = join(INTAKE, nombre);
  try {
    await writeFile(destino, 'viejo');
    const r = correr(chica, '--salida', nombre);
    assert.equal(r.codigo, 0, r.stderr);
    assert.equal(JSON.parse(await readFile(destino, 'utf8')).mensajesLeidos, 1);
  } finally {
    await rm(destino, { force: true });
  }
});

test('demo (CA-24, CA-I3): código 0 con el error de c08, cada sección del resumen y el mismo JSON en dos corridas', async () => {
  const demo = join(INTAKE, 'fixtures', 'bandeja-demo');
  const a = join(raiz, 'demo-a.json');
  const b = join(raiz, 'demo-b.json');
  const r = correr(demo, '--salida', a);
  assert.equal(r.codigo, 0, r.stderr);
  assert.equal(r.stderr, '');
  const lineas = r.stdout.split('\n');
  for (const esperada of [
    '19 mensajes, 12 pedidos',
    'Errores de lectura: 1',
    '  chat/c08.json: autor_desconocido',
    'Pedidos por estado: recibido 10, incompleto 2',
    'Pedidos por tipo: nda 5, proveedor 4, revision_documento 2, desconocido 1',
    'Fusiones: hilo 3, id_en_asunto 1, duplicado 3',
    'Posibles duplicados: 1',
    '  P-0007 con P-0001',
    'Avisos: 6 (P-0004, P-0005, P-0006, P-0009, P-0010, P-0012)',
    'Derivaciones a Triage: 10',
    'Incompletos al final: P-0009 [plazo], P-0012 [tipo]',
    'Evaluación',
    '  Duplicados: vp 3, fp 0, fn 0, precisión 1.00, recall 1.00',
    '  Posibles duplicados: esperados 1, marcados 1, coinciden 1',
    '  Faltantes al ingresar: vp 8, fp 0, fn 0, precisión 1.00, recall 1.00',
    '  Pedidos: esperados 12, obtenidos 12, diferencias 0',
    '  Errores de lectura: esperados 1, obtenidos 1, coinciden 1',
  ]) {
    assert.ok(lineas.includes(esperada), `falta la línea «${esperada}» en:\n${r.stdout}`);
  }

  assert.equal(correr(demo, '--salida', b).codigo, 0);
  const [ja, jb] = [await readFile(a, 'utf8'), await readFile(b, 'utf8')];
  assert.equal(ja, jb);
  const reporte = JSON.parse(ja);
  assert.equal(reporte.mensajesLeidos, 19);
  assert.equal(reporte.pedidos.length, 12);
  assert.deepEqual(reporte.erroresLectura, [{ archivo: 'chat/c08.json', motivo: 'autor_desconocido' }]);
  assert.equal(reporte.evaluacion.pedidos.diferencias.length, 0);
});

test('CA-S16: el CLI con --salida no crea ninguna base aunque INTAKE_BASE esté definida', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'cli-base-'));
  try {
    const r = spawnSync(
      process.execPath,
      [join(INTAKE, 'src/cli.ts'), join(INTAKE, 'fixtures/bandeja-demo'), '--salida', 'reporte.json'],
      { cwd: tmp, encoding: 'utf8', env: { ...process.env, INTAKE_BASE: join(tmp, 'base.sqlite') } },
    );
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(await readdir(tmp), ['reporte.json']);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('CA-S16: intake.ts, cli.ts, reporte.ts y resumen.ts no importan node:sqlite ni store.ts', async () => {
  for (const f of ['intake.ts', 'cli.ts', 'reporte.ts', 'resumen.ts']) {
    const fuente = await readFile(join(INTAKE, 'src', f), 'utf8');
    assert.doesNotMatch(fuente, /node:sqlite/, f);
    assert.doesNotMatch(fuente, /store\.ts/, f);
  }
});
