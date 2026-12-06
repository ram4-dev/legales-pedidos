import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BuzonFalso } from './buzon-falso.ts';
import { leerBandeja } from '../src/bandeja.ts';
import { procesarBandeja } from '../src/intake.ts';
import { abrirStore } from '../src/store.ts';
import type { Tanda } from '../src/store.ts';
import { FUENTE, sincronizar } from '../src/fuentes/gmail.ts';

// E2E: los 12 correos de la demo servidos por un Gmail falso dan lo mismo que leídos de disco (CA-G27, D13).

const DEMO = fileURLToPath(new URL('../fixtures/bandeja-demo', import.meta.url));
const CORREOS_DEMO = join(DEMO, 'correo');
const demo = () => readdirSync(CORREOS_DEMO).filter((a) => a.endsWith('.eml')).sort()
  .map((a) => ({ id: a.replace('.eml', ''), contenido: readFileSync(join(CORREOS_DEMO, a)) }));
const correosDeDisco = async () => (await leerBandeja(DEMO)).mensajes.filter((m) => m.canal === 'correo');

test('CA-G27: cada correo de la demo servido como raw da el mismo MensajeEntrante que leerBandeja, con y sin padding', async () => {
  const esperados = await correosDeDisco();
  assert.equal(esperados.length, 12);
  for (const padding of [false, true]) {
    const buzon = new BuzonFalso();
    for (const c of demo()) buzon.agregar(c.id, c.contenido, ['INBOX'], { padding });
    let capturada: Tanda | undefined;
    await sincronizar(buzon, { leerCursor: () => '1000', procesarNuevos: (t) => { capturada = t; return []; } });
    assert.ok(capturada, `padding ${padding}`);
    assert.deepEqual(capturada.mensajes, esperados, `padding ${padding}`);
    assert.deepEqual(capturada.errores, [], `padding ${padding}`);
    assert.deepEqual(capturada.cursores, { [FUENTE]: '1012' }, `padding ${padding}`);
  }
});

test('CA-G27: los 12 correos en orden alfabético o inverso y en páginas de 1, 5 o 100 dan el mismo resultado que procesarBandeja y releer da 0 entradas', async () => {
  const referencia = procesarBandeja(await correosDeDisco());
  assert.equal(referencia.pedidos.length, 10);
  for (const orden of ['alfabetico', 'inverso'] as const) {
    for (const porPagina of [1, 5, 100]) {
      const caso = `${orden}, páginas de ${porPagina}`;
      const tmp = mkdtempSync(join(tmpdir(), 'gmail-'));
      const store = abrirStore(join(tmp, 'b.sqlite'));
      try {
        const buzon = new BuzonFalso();
        assert.equal((await sincronizar(buzon, store)).modo, 'inicial', caso);
        const correos = demo();
        for (const c of orden === 'inverso' ? correos.reverse() : correos) buzon.agregar(c.id, c.contenido);
        buzon.porPagina = porPagina;

        const inf = await sincronizar(buzon, store);
        assert.equal(inf.entradas.length, 12, caso);
        assert.ok(inf.entradas.every((e) => e.clase === 'procesado'), caso);
        const resultado = store.leerResultado();
        assert.equal(resultado.pedidos.length, 10, caso);
        assert.equal(JSON.stringify(resultado), JSON.stringify(referencia), caso);
        const cursor = store.leerCursor(FUENTE);
        assert.equal(cursor, '1012', caso);

        const otra = await sincronizar(buzon, store);
        assert.deepEqual(otra.entradas, [], caso);
        assert.equal(store.leerCursor(FUENTE), cursor, caso);
      } finally {
        store.cerrar();
        rmSync(tmp, { recursive: true, force: true });
      }
    }
  }
});
