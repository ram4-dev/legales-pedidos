import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { leerBandeja } from '../../src/intake/bandeja.ts';
import { evaluar } from '../../src/intake/evaluar.ts';
import { procesarBandeja } from '../../src/intake/intake.ts';
import { armarReporte } from '../../src/intake/reporte.ts';
import { resumen } from '../../src/intake/resumen.ts';
import type { ResultadoIntake } from '../../src/intake/tipos.ts';
import { APP, DEMO } from './rutas-de-prueba.ts';

const CLAVES = [
  'mensajesLeidos', 'erroresLectura', 'pedidos', 'fusiones', 'posiblesDuplicados',
  'derivaciones', 'avisos', 'eventos', 'evaluacion',
];

test('CA-S17: armarReporte devuelve las claves en orden y evaluacion solo si hay esperado', async () => {
  const vacio: ResultadoIntake = {
    pedidos: [], fusiones: [], posiblesDuplicados: [], derivaciones: [], avisos: [], eventos: [],
  };
  const chico = armarReporte({ mensajesLeidos: 0, erroresLectura: [], resultado: vacio, esperado: null });
  assert.deepEqual(Object.keys(chico), CLAVES);
  assert.equal(chico.evaluacion, null);

  const { mensajes, errores, esperado } = await leerBandeja(DEMO);
  assert.notEqual(esperado, null);
  const resultado = procesarBandeja(mensajes);
  const r = armarReporte({ mensajesLeidos: mensajes.length, erroresLectura: errores, resultado, esperado });
  assert.deepEqual(Object.keys(r), CLAVES);
  assert.deepEqual(r.evaluacion, evaluar(resultado, errores, esperado!));
});

test('CA-S17: resumen(armarReporte(demo)) es igual al stdout de npm run demo-intake', async () => {
  const { mensajes, errores, esperado } = await leerBandeja(DEMO);
  const resultado = procesarBandeja(mensajes);
  const r = armarReporte({ mensajesLeidos: mensajes.length, erroresLectura: errores, resultado, esperado });
  const p = spawnSync(process.execPath, ['src/intake/cli.ts', 'src/intake/fixtures/bandeja-demo'], { cwd: APP, encoding: 'utf8' });
  assert.equal(p.status, 0, p.stderr);
  assert.equal(p.stdout, resumen(r) + '\n');
});
