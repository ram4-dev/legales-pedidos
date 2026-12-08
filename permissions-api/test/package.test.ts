import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const here = (path: string): URL => new URL(`../${path}`, import.meta.url);
const contract = (path: string): URL => new URL(`../../contract/${path}`, import.meta.url);
const readJson = (url: URL): Record<string, unknown> => JSON.parse(readFileSync(url, 'utf8')) as Record<string, unknown>;

test('CA-P1: package.json is ESM, requires node >=26, has no dependencies, its devDependencies match the contract and it has start, test and typecheck', () => {
  const p = readJson(here('package.json'));
  const a = readJson(contract('package.json'));
  assert.equal(p['type'], 'module');
  assert.deepEqual(p['engines'], { node: '>=26' });
  assert.equal('dependencies' in p, false);
  assert.deepEqual(p['devDependencies'], a['devDependencies']);
  const scripts = p['scripts'] as Record<string, string>;
  for (const s of ['start', 'test', 'typecheck']) assert.equal(typeof scripts[s], 'string', s);
});

test('CA-P1: package-lock.json and .gitignore with node_modules/ exist, and tsconfig.json matches the contract', () => {
  assert.ok(existsSync(here('package-lock.json')));
  assert.ok(readFileSync(here('.gitignore'), 'utf8').split('\n').includes('node_modules/'));
  assert.equal(readFileSync(here('tsconfig.json'), 'utf8'), readFileSync(contract('tsconfig.json'), 'utf8'));
});

const SRC = new URL('../src/', import.meta.url);
const sources = (): { name: string; text: string }[] =>
  readdirSync(SRC).filter((n) => n.endsWith('.ts')).map((name) => ({ name, text: readFileSync(new URL(name, SRC), 'utf8') }));

test('CA-P9: src does not use DocumentRepository', () => {
  for (const { name, text } of sources()) assert.ok(!/DocumentRepository/.test(text), name);
});

test('CA-P20: the only .listen( in src is in http.ts and uses 127.0.0.1', () => {
  const withIt = sources().filter(({ text }) => text.includes('.listen('));
  assert.deepEqual(withIt.map((f) => f.name), ['http.ts']);
  assert.match(withIt[0]?.text ?? '', /\.listen\([^)]*'127\.0\.0\.1'/);
});

test('CA-P21: src only imports node:*, ./*.ts and the contract index', () => {
  const srcSources = sources();
  assert.ok(srcSources.length >= 5);
  for (const { name, text } of srcSources) {
    const specifiers = [...text.matchAll(/from\s+'([^']+)'/g), ...text.matchAll(/import\(\s*'([^']+)'/g)].map((m) => m[1] ?? '');
    for (const e of specifiers) {
      assert.ok(/^node:[a-z/]+$/.test(e) || /^\.\/[a-z-]+\.ts$/.test(e) || e === '../../contract/src/index.ts', `${name}: ${e}`);
    }
  }
});

test('independence: neither src nor test imports anything from app; only the neutral root contract', () => {
  const folders = [new URL('../src/', import.meta.url), new URL('../test/', import.meta.url)];
  for (const c of folders) {
    for (const name of readdirSync(c).filter((n) => n.endsWith('.ts'))) {
      const text = readFileSync(new URL(name, c), 'utf8');
      assert.ok(!/from\s+'[^']*\/app\//.test(text) && !/import\(\s*'[^']*\/app\//.test(text), name);
    }
  }
});

test('CA-P21: src has no any, TODO, enum or namespace', () => {
  for (const { name, text } of sources()) {
    for (const re of [/\bany\b/, /TODO/, /\benum\b/, /\bnamespace\b/]) assert.ok(!re.test(text), `${name}: ${String(re)}`);
  }
});

test('CA-H19: http.ts verifies with the contract verifySignature, without node:crypto or validSecret, and src never compares the secret with ===, !== or includes', () => {
  const http = sources().find((f) => f.name === 'http.ts')?.text ?? '';
  assert.ok(http.includes('verifySignature'));
  for (const forbidden of ['node:crypto', 'timingSafeEqual', 'validSecret']) assert.ok(!http.includes(forbidden), forbidden);
  const comparison = /\.secret\s*[!=]==|[!=]==\s*[\w.]*\.secret\b|\.secret\)?\.includes\(|includes\([\w.]*\.secret\b/;
  for (const { name, text } of sources()) assert.ok(!comparison.test(text), name);
});

test('CA-H28: permissions-api/src does not mention x-secret-service or SECRET_HEADER', () => {
  for (const { name, text } of sources()) assert.ok(!text.includes('x-secret-service') && !text.includes('SECRET_HEADER'), name);
});

test('CA-H24: main.ts uses readEnv; src does not call app (no callInternal or APP_URL) and does not mention SUMMARIES', () => {
  const main = sources().find((f) => f.name === 'main.ts')?.text ?? '';
  assert.ok(main.includes('readEnv'));
  for (const { name, text } of sources()) assert.ok(!/callInternal|APP_URL|SUMMARIES|memory-reader/.test(text), name);
});

test('CA-U12: http.ts verifies queries with verifySignatureWithBody before JSON.parse and does not import node:crypto', () => {
  const http = sources().find((f) => f.name === 'http.ts')?.text ?? '';
  const verify = http.indexOf('verifySignatureWithBody(');
  const read = http.indexOf('readBody(');
  const parse = http.indexOf('parse(bytes');
  const query = http.indexOf('visibleQuery(');
  assert.ok(verify >= 0 && read >= 0 && parse >= 0 && query >= 0);
  assert.ok(read < verify, 'capped body first');
  assert.ok(verify < parse, 'the signature is verified before parsing');
  assert.ok(verify < query, 'the signature is verified before reading the query');
  assert.ok(!http.includes('node:crypto'));
  const body = sources().find((f) => f.name === 'body.ts')?.text ?? '';
  assert.ok(body.length > 0 && !body.includes('node:crypto'));
});
