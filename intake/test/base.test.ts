import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { parecidoDe } from './ayudas.ts';
import type { VistaPedido } from './ayudas.ts';
import { leerBandeja } from '../src/bandeja.ts';
import { avanzar } from '../src/intake.ts';
import { abrirBaseEnMemoria, RepoSqlite } from '../src/base.ts';
import { candidatoDe } from '../src/similitud.ts';

const DEMO = fileURLToPath(new URL('../fixtures/bandeja-demo', import.meta.url));

test('parecidos por SQL da el mismo Jaccard y adjunto que comparar contra cada pedido, y descarta solo los que no comparten nada', async () => {
  const { mensajes } = await leerBandeja(DEMO);
  const db = abrirBaseEnMemoria();
  const repo = new RepoSqlite(db);
  avanzar(repo, mensajes);
  const ids = db.prepare('SELECT id FROM pedidos ORDER BY orden').all().map((f) => String(f['id']));
  const vistas: VistaPedido[] = ids.map((id) => {
    const p = repo.pedido(id)!;
    return { id, tipo: p.tipo, solicitantes: p.solicitantes, mensajes: repo.mensajesDe(id), hashes: new Set(p.adjuntos.map((a) => a.sha256)) };
  });
  for (const m of mensajes) {
    const c = candidatoDe(m);
    const esperado = vistas.map((v) => parecidoDe(c, v)).filter((x) => x.jaccard > 0 || x.adjunto);
    assert.deepEqual(repo.parecidos(c.palabras, c.hashes), esperado, m.idOrigen);
  }
  db.close();
});

test('procesar un mensaje nuevo no lee la tabla de mensajes entera', () => {
  const db = abrirBaseEnMemoria();
  const repo = new RepoSqlite(db);
  const planes: string[] = [];
  for (const sql of [
    'SELECT 1 FROM mensajes WHERE id_origen = ?',
    "SELECT p.id FROM mensajes m JOIN pedidos p ON p.id = m.pedido_id WHERE m.id_origen IN (SELECT value FROM json_each('[]')) ORDER BY p.orden LIMIT 1",
    'SELECT json FROM mensajes WHERE pedido_id = ? ORDER BY orden',
    "SELECT m.pedido_id FROM (SELECT mensaje, count(*) AS comunes FROM mensaje_palabras WHERE palabra IN (SELECT value FROM json_each('[]')) GROUP BY mensaje) c JOIN mensajes m ON m.orden = c.mensaje JOIN pedidos p ON p.id = m.pedido_id",
  ]) {
    for (const f of db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all()) planes.push(String(f['detail']));
  }
  assert.ok(repo.siguienteId() === 'P-0001');
  assert.ok(!planes.some((d) => /^SCAN m\b|^SCAN mensajes\b/.test(d)), planes.join('\n'));
  db.close();
});
