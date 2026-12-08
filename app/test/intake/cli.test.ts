import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eml } from './helpers.ts';
import { APP, DEMO, SRC_INTAKE } from './test-paths.ts';

// E2E de proceso: node src/intake/cli.ts sobre carpetas temporales (CA-6, CA-I1, CA-I2, §3.4).

const DIRECTORY = JSON.stringify({ U01: 'laura.gomez@empresa.test' });

let root = '';
let empty = '';
let small = '';

function run(...args: string[]) {
  const r = spawnSync(process.execPath, ['src/intake/cli.ts', ...args], { cwd: APP, encoding: 'utf8' });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

before(async () => {
  root = await mkdtemp(join(tmpdir(), 'cli-'));
  empty = join(root, 'empty');
  small = join(root, 'small');
  await mkdir(empty);
  await writeFile(join(empty, 'directory.json'), DIRECTORY);
  await mkdir(join(small, 'email'), { recursive: true });
  await writeFile(join(small, 'directory.json'), DIRECTORY);
  await writeFile(
    join(small, 'email', 'm01.eml'),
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
  await rm(root, { recursive: true, force: true });
});

test('CA-6: bandeja vacía: código 0, `0 mensajes, 0 pedidos` y `Sin esperado.json`', () => {
  const r = run(empty);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^0 mensajes, 0 pedidos$/m);
  assert.match(r.stdout, /Sin esperado\.json/);
  assert.equal(r.stderr, '');
});

test('CA-6: ruta inexistente: código 1 y stderr con la ruta', () => {
  const path = join(root, 'no-exists');
  const r = run(path);
  assert.equal(r.code, 1);
  assert.ok(r.stderr.includes(path), r.stderr);
  assert.equal(r.stdout, '');
});

test('CA-6: sin directorio.json: código 1 y stderr con la ruta', async () => {
  const noDirectory = join(root, 'no-directory');
  await mkdir(noDirectory);
  const r = run(noDirectory);
  assert.equal(r.code, 1);
  assert.ok(r.stderr.includes(noDirectory), r.stderr);
  assert.equal(r.stdout, '');
});

test('CA-I2: sin argumentos, opción desconocida o --output sin valor: uso en stderr, código 1, stdout vacío', () => {
  for (const args of [[], ['--nothing', empty], [empty, '--output'], [empty, '--output='], ['--output']]) {
    const r = run(...args);
    assert.equal(r.code, 1, args.join(' '));
    assert.match(r.stderr, /Usage: node src\/cli\.ts <inbox> \[--output <file>\]/, args.join(' '));
    assert.equal(r.stdout, '', args.join(' '));
  }
});

test('CA-I1: --output en carpeta inexistente: código 1, resumen impreso y stderr con la ruta y el código', () => {
  const output = join(root, 'no-exists', 'report.json');
  const r = run(small, '--output', output);
  assert.equal(r.code, 1);
  assert.match(r.stdout, /^1 mensajes, 1 pedidos$/m);
  assert.equal(r.stderr.trim(), `No se pudo escribir ${output}: ENOENT`);
});

test('§3.4: bandeja chica con --output: claves en orden, `evaluacion: null` y resumen en stdout', async () => {
  const output = join(root, 'report.json');
  const r = run(small, '--output', output);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^1 mensajes, 1 pedidos$/m);
  assert.match(r.stdout, /Derivaciones a Triage: 1/);

  const text = await readFile(output, 'utf8');
  assert.ok(text.endsWith('}\n'));
  assert.ok(text.startsWith('{\n  "readMessages": 1,'), 'indentación de 2 espacios');
  const report = JSON.parse(text);
  assert.deepEqual(Object.keys(report), [
    'readMessages', 'readErrors', 'requests', 'merges', 'possibleDuplicates',
    'referrals', 'events', 'evaluation',
  ]);
  assert.equal(report.evaluation, null);
  assert.equal(report.requests[0].id, 'P-0001');
  assert.equal(report.requests[0].type, 'nda');
  assert.equal(report.requests[0].fields.counterparty, 'Acme Logística S.A.');
  assert.equal(report.events[0].action, 'request_created');
});

test('--output relativa se resuelve contra el cwd y sobrescribe el archivo', async () => {
  const name = `report-test-${process.pid}.json`;
  const destination = join(APP, name);
  try {
    await writeFile(destination, 'old');
    const r = run(small, '--output', name);
    assert.equal(r.code, 0, r.stderr);
    assert.equal(JSON.parse(await readFile(destination, 'utf8')).readMessages, 1);
  } finally {
    await rm(destination, { force: true });
  }
});

test('demo (CA-24, CA-I3): código 0 con el error de c08, cada sección del resumen y el mismo JSON en dos corridas', async () => {
  const demo = DEMO;
  const a = join(root, 'demo-a.json');
  const b = join(root, 'demo-b.json');
  const r = run(demo, '--output', a);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stderr, '');
  const lines = r.stdout.split('\n');
  for (const expected of [
    '19 mensajes, 11 pedidos',
    'Errores de lectura: 1',
    '  chat/c08.json: unknown_author',
    'Pedidos por estado: received 9, incomplete 2',
    'Pedidos por tipo: nda 5, supplier 3, document_review 2, unknown 1',
    'Fusiones: thread 3, id_in_subject 1, duplicate 4',
    'Posibles duplicados: 1',
    '  P-0007 con P-0001',
    'Pedidos de datos: 6 (P-0004, P-0005, P-0006, P-0009, P-0010, P-0011)',
    'Derivaciones a Triage: 9',
    'Incompletos al final: P-0009 [term], P-0011 [type]',
    'Evaluación',
    '  Duplicados: vp 4, fp 0, fn 0, precisión 1.00, recall 1.00',
    '  Posibles duplicados: esperados 1, marcados 1, coinciden 1',
    '  Faltantes al ingresar: vp 8, fp 0, fn 0, precisión 1.00, recall 1.00',
    '  Pedidos: esperados 11, obtenidos 11, diferencias 0',
    '  Errores de lectura: esperados 1, obtenidos 1, coinciden 1',
  ]) {
    assert.ok(lines.includes(expected), `falta la línea «${expected}» en:\n${r.stdout}`);
  }

  assert.equal(run(demo, '--output', b).code, 0);
  const [ja, jb] = [await readFile(a, 'utf8'), await readFile(b, 'utf8')];
  assert.equal(ja, jb);
  const report = JSON.parse(ja);
  assert.equal(report.readMessages, 19);
  assert.equal(report.requests.length, 11);
  assert.deepEqual(report.readErrors, [{ file: 'chat/c08.json', reason: 'unknown_author' }]);
  assert.equal(report.evaluation.requests.differences.length, 0);
});

test('CA-S16: el CLI con --output no crea ninguna base aunque INTAKE_BASE esté definida', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'cli-base-'));
  try {
    const r = spawnSync(
      process.execPath,
      [join(SRC_INTAKE, 'cli.ts'), DEMO, '--output', 'report.json'],
      { cwd: tmp, encoding: 'utf8', env: { ...process.env, INTAKE_BASE: join(tmp, 'base.sqlite') } },
    );
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(await readdir(tmp), ['report.json']);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('CA-S16: intake.ts, cli.ts, reporte.ts y resumen.ts no importan node:sqlite ni store.ts', async () => {
  for (const f of ['intake.ts', 'cli.ts', 'report.ts', 'overview.ts']) {
    const source = await readFile(join(SRC_INTAKE, f), 'utf8');
    assert.doesNotMatch(source, /node:sqlite/, f);
    assert.doesNotMatch(source, /store\.ts/, f);
  }
});
