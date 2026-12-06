import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { leerBandeja } from '../src/bandeja.ts';
import { evaluar } from '../src/evaluar.ts';
import { procesarBandeja } from '../src/intake.ts';
import { resumen } from '../src/resumen.ts';
import { abrirStore } from '../src/store.ts';
import type { MensajeEntrante, Reporte, ResultadoIntake } from '../src/tipos.ts';

// CA-22: ninguna cadena sensible de la bandeja de demo (leída del disco) aparece en las salidas transversales.

const DEMO = fileURLToPath(new URL('../fixtures/bandeja-demo', import.meta.url));

async function archivos(carpeta: string, extension: string): Promise<string[]> {
  return (await readdir(join(DEMO, carpeta))).filter((n) => n.endsWith(extension)).sort();
}

async function cadenasSensibles(mensajes: readonly MensajeEntrante[], resultado: ResultadoIntake) {
  const asuntos = new Set<string>();
  const lineas = new Set<string>();
  const adjuntos = new Set<string>();
  const base64 = new Set<string>();
  const valores = new Set<string>();

  for (const m of mensajes) {
    if (m.asunto !== undefined) asuntos.add(m.asunto);
    for (const linea of m.cuerpo.split(/\r?\n/)) if (linea.trim().length > 12) lineas.add(linea.trim());
    for (const a of m.adjuntos) adjuntos.add(a.nombre);
  }
  // Texto del chat rechazado (c08): no pasa por leerBandeja, se toma del archivo crudo.
  const c08 = JSON.parse(await readFile(join(DEMO, 'chat', 'c08.json'), 'utf8')) as { texto: string };
  lineas.add(c08.texto.trim());
  for (const nombre of await archivos('chat', '.json')) {
    const chat = JSON.parse(await readFile(join(DEMO, 'chat', nombre), 'utf8')) as {
      adjuntos?: { contenidoBase64: string }[];
    };
    for (const a of chat.adjuntos ?? []) base64.add(a.contenidoBase64);
  }
  for (const nombre of await archivos('correo', '.eml')) {
    for (const linea of (await readFile(join(DEMO, 'correo', nombre), 'latin1')).split(/\r?\n/)) {
      if (/^[A-Za-z0-9+/=]{16,}$/.test(linea)) base64.add(linea);
    }
  }
  for (const p of resultado.pedidos) for (const v of Object.values(p.campos)) valores.add(v);

  const listas = { asuntos, lineas, adjuntos, base64, valores };
  for (const [nombre, lista] of Object.entries(listas)) assert.ok(lista.size > 0, `la lista ${nombre} no puede quedar vacía`);
  return listas;
}

test('CA-22: ninguna cadena sensible del disco aparece en eventos, avisos, errores, evaluación ni resumen', async () => {
  const { mensajes, errores, esperado } = await leerBandeja(DEMO);
  assert.ok(esperado);
  const resultado = procesarBandeja(mensajes);
  const reporte: Reporte = {
    mensajesLeidos: mensajes.length,
    erroresLectura: errores,
    ...resultado,
    evaluacion: evaluar(resultado, errores, esperado),
  };

  const listas = await cadenasSensibles(mensajes, resultado);

  const salidas = {
    eventos: JSON.stringify(reporte.eventos),
    avisos: JSON.stringify(reporte.avisos),
    erroresLectura: JSON.stringify(reporte.erroresLectura),
    evaluacion: JSON.stringify(reporte.evaluacion),
    resumen: resumen(reporte),
  };
  for (const [salida, texto] of Object.entries(salidas)) {
    assert.ok(texto.length > 2, `${salida} no puede estar vacía`);
    for (const [nombre, lista] of Object.entries(listas)) {
      for (const s of lista) assert.ok(!texto.includes(s), `${salida} filtra ${nombre}: ${s}`);
    }
  }
});

test('CA-S18: las filas de eventos, avisos y errores_lectura de la base no contienen cadenas sensibles', async () => {
  const { mensajes, errores } = await leerBandeja(DEMO);
  const resultado = procesarBandeja(mensajes);
  const listas = await cadenasSensibles(mensajes, resultado);
  const carpeta = await mkdtemp(join(tmpdir(), 'store-'));
  try {
    const ruta = join(carpeta, 'base.sqlite');
    const store = abrirStore(ruta);
    const db = new DatabaseSync(ruta);
    try {
      store.procesarNuevos({ mensajes, errores });
      const salidas: Record<string, string> = {
        eventos: JSON.stringify(db.prepare('SELECT * FROM eventos ORDER BY orden').all()),
        avisos: JSON.stringify(db.prepare('SELECT * FROM avisos ORDER BY orden').all()),
        errores_lectura: JSON.stringify(db.prepare('SELECT * FROM errores_lectura ORDER BY orden').all()),
        leerErroresLectura: JSON.stringify(store.leerErroresLectura()),
      };
      for (const [salida, texto] of Object.entries(salidas)) {
        assert.ok(texto.length > 2, `${salida} no puede estar vacía`);
        for (const [nombre, lista] of Object.entries(listas)) {
          for (const s of lista) assert.ok(!texto.includes(s), `${salida} filtra ${nombre}: ${s}`);
        }
      }
    } finally {
      db.close();
      store.cerrar();
    }
  } finally {
    await rm(carpeta, { recursive: true, force: true });
  }
});
