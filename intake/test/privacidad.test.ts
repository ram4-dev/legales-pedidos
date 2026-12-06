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
import { readdirSync, readFileSync } from 'node:fs';
import { eml } from './ayudas.ts';
import { BuzonFalso, fetchDeBuzon } from './buzon-falso.ts';
import { recibir } from '../src/recibir.ts';
import { crearClienteGmail } from '../src/fuentes/gmail-http.ts';
import { envSinGmail } from './buzon-falso.ts';
import { autorizarGmail } from '../src/autorizar-gmail.ts';
import { SCOPE } from '../src/fuentes/oauth.ts';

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

test('CA-G28: la salida y los errores de recibir no contienen cadenas sensibles, credenciales ni el access token', async () => {
  const correos = (await leerBandeja(DEMO)).mensajes.filter((m) => m.canal === 'correo');
  const m01 = correos.find((m) => m.idOrigen === 'm01@empresa.test');
  assert.ok(m01?.asunto);
  const snippet = m01.asunto;
  const lineaM01 = m01.cuerpo.split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 12);
  assert.ok(lineaM01);
  const asuntoIlegible = 'Revision reservada del contrato marco de prueba';
  const cuerpoIlegible = 'Linea reservada del cuerpo del mail ilegible de prueba';
  const ilegible = eml(   // sin From => sin_remitente
    ['To: legales@empresa.test', 'Date: Mon, 16 Nov 2026 11:00:00 +0000', 'Message-ID: <ilegible@empresa.test>', `Subject: ${asuntoIlegible}`],
    cuerpoIlegible);
  const credenciales = ['id-cliente-de-prueba', 'secreto-de-prueba-no-real', 'refresh-de-prueba-no-real', 'acceso-de-prueba-no-real'];

  const carpeta = await mkdtemp(join(tmpdir(), 'gmail-'));
  try {
    const base = join(carpeta, 'b.sqlite');
    const buzon = new BuzonFalso();
    const textos: string[] = [];
    const correr = async (fallas?: Response[]) => {
      const error: string[] = [];
      const codigo = await recibir(['--una-vez'], {
        env: { INTAKE_BASE: base, GMAIL_CLIENT_ID: credenciales[0], GMAIL_CLIENT_SECRET: credenciales[1], GMAIL_REFRESH_TOKEN: credenciales[2] },
        salida: (t) => { textos.push(t); },
        error: (t) => { textos.push(t); error.push(t); },
        crearCliente: (cred, señal) => crearClienteGmail(cred, {
          fetch: fetchDeBuzon(buzon, fallas === undefined ? { snippet } : { snippet, fallas }), esperar: async () => {}, señal,
        }),
      });
      return { codigo, error };
    };

    assert.deepEqual(await correr(), { codigo: 0, error: [] });
    for (const nombre of (await readdir(join(DEMO, 'correo'))).filter((n) => n.endsWith('.eml')).sort()) {
      buzon.agregar(nombre.replace('.eml', ''), await readFile(join(DEMO, 'correo', nombre)));
    }
    buzon.agregar('ilegible', ilegible);
    assert.deepEqual(await correr(), { codigo: 0, error: [] });
    const cuerpo500 = JSON.stringify({ error: { code: 500, message: lineaM01 } });
    const fallas = Array.from({ length: 5 }, () => new Response(cuerpo500, { status: 500 }));
    assert.deepEqual(await correr(fallas), { codigo: 1, error: ['Gmail: cuota_o_servidor (HTTP 500)'] });

    const texto = textos.join('\n');
    assert.ok(texto.includes('gmail incremental: historyId 1000 -> 1013; 13 leídos (12 procesados'), 'la segunda corrida imprime su informe');
    assert.ok(texto.includes('gmail:ilegible: sin_remitente'));
    const store = abrirStore(base);
    let listas: Record<string, Set<string>>;
    try {
      listas = await cadenasSensibles(correos, store.leerResultado());
    } finally {
      store.cerrar();
    }
    listas = { ...listas, ilegible: new Set([asuntoIlegible, cuerpoIlegible]), snippet: new Set([snippet]), credenciales: new Set(credenciales) };
    for (const [nombre, lista] of Object.entries(listas)) {
      for (const s of lista) assert.ok(!texto.includes(s), `recibir filtra ${nombre}: ${s}`);
    }
  } finally {
    await rm(carpeta, { recursive: true, force: true });
  }
});

test('CA-G30: src/ y test/ no tienen prefijos de secretos reales de Google, fuentes/ y rutas.ts no usan console y gmail.ts no carga node:sqlite', () => {
  const intake = fileURLToPath(new URL('..', import.meta.url));
  const leer = (rel: string) => readFileSync(join(intake, rel), 'utf8');
  const prefijos = ['ya' + '29.', '1/' + '/0', 'GOC' + 'SPX-', '.apps.google' + 'usercontent.com'];
  let revisados = 0;
  for (const carpeta of ['src', 'test']) {
    for (const rel of readdirSync(join(intake, carpeta), { recursive: true, encoding: 'utf8' })) {
      if (!rel.endsWith('.ts')) continue;
      revisados += 1;
      const fuente = leer(join(carpeta, rel));
      for (const p of prefijos) assert.ok(!fuente.includes(p), `${carpeta}/${rel} contiene ${p}`);
    }
  }
  assert.ok(revisados > 20);

  const fuentes = readdirSync(join(intake, 'src', 'fuentes')).filter((f) => f.endsWith('.ts')).map((f) => join('src', 'fuentes', f));
  assert.ok(fuentes.includes(join('src', 'fuentes', 'gmail.ts')));
  for (const f of [...fuentes, join('src', 'rutas.ts')]) assert.doesNotMatch(leer(f), /\bconsole\./, f);

  const gmail = leer(join('src', 'fuentes', 'gmail.ts'));
  assert.ok(!gmail.includes('node:sqlite'));
  const conStore = gmail.split('\n').filter((l) => l.includes('store.ts'));
  assert.ok(conStore.length > 0);
  for (const l of conStore) assert.ok(l.startsWith('import type'), l);
});

test('CA-G29: la salida de autorizar-gmail no contiene el refresh token, el código, el client secret ni el access token', async () => {
  const secretos = ['refresh-de-prueba-no-real', 'codigo-de-prueba', 'secreto-de-prueba-no-real', 'acceso-de-prueba-no-real'];
  // Google falso (token y perfil) y «navegador» hacia el loopback, como en test/oauth.test.ts.
  const google = (estadoCanje: number) => (async (entrada: string | URL | Request) => {
    const url = String(entrada instanceof Request ? entrada.url : entrada);
    const cuerpo = url === 'https://oauth2.googleapis.com/token'
      ? { access_token: 'acceso-de-prueba-no-real', refresh_token: 'refresh-de-prueba-no-real', scope: SCOPE, token_type: 'Bearer' }
      : { emailAddress: 'legales@empresa.test', historyId: '1' };
    return new Response(JSON.stringify(cuerpo), { status: url.endsWith('/token') ? estadoCanje : 200 });
  }) as typeof fetch;
  const navegador = async (url: string) => {
    const q = new URL(url).searchParams;
    try {
      await (await fetch(`${q.get('redirect_uri')}/?${new URLSearchParams({ state: q.get('state') ?? '', code: 'codigo-de-prueba' })}`)).text();
    } catch {
      // el resultado se ve en el código de salida
    }
  };

  const carpeta = await mkdtemp(join(tmpdir(), 'gmail-'));
  try {
    const textos: string[] = [];
    const correr = (estadoCanje: number) => autorizarGmail(['--cuenta', 'legales@empresa.test', '--credenciales', join(carpeta, 'gmail.json')], {
      env: { GMAIL_CLIENT_ID: 'id-cliente-de-prueba', GMAIL_CLIENT_SECRET: 'secreto-de-prueba-no-real' },
      salida: (t) => {
        textos.push(t);
        if (t.startsWith('https://accounts.google.com/')) void navegador(t);
      },
      error: (t) => { textos.push(t); },
      fetch: google(estadoCanje),
      espera: 2000,
    });
    assert.equal(await correr(200), 0);
    assert.equal(await correr(400), 1);
    const texto = textos.join('\n');
    assert.ok(texto.includes('Autorización guardada en'));
    assert.ok(texto.includes('Autorización fallida: canje_rechazado'));
    for (const s of secretos) assert.ok(!texto.includes(s), `autorizar-gmail filtra ${s}`);
  } finally {
    await rm(carpeta, { recursive: true, force: true });
  }
});

test('CA-G31: los tests de Gmail usan solo direcciones @empresa.test y los spawn no heredan variables GMAIL_', () => {
  const test = fileURLToPath(new URL('.', import.meta.url));
  const archivos = ['buzon-falso.ts', ...['rutas', 'credenciales', 'gmail', 'gmail-http', 'gmail.e2e', 'recibir', 'oauth', 'autorizar-gmail']
    .map((n) => `${n}.test.ts`)];
  for (const a of archivos) {
    const direcciones = readFileSync(join(test, a), 'utf8').match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) ?? [];
    // El dominio no distingue mayúsculas: CA-G2 usa Legales@Empresa.test a propósito.
    for (const d of direcciones) assert.ok(d.toLowerCase().endsWith('@empresa.test'), `${a}: ${d}`);
  }

  const previas = { GMAIL_PRUEBA: process.env.GMAIL_PRUEBA, INTAKE_BASE: process.env.INTAKE_BASE };
  process.env.GMAIL_PRUEBA = 'valor-de-prueba';
  process.env.INTAKE_BASE = join(tmpdir(), 'gmail-base-de-prueba.sqlite');
  try {
    const env = envSinGmail();
    assert.ok(!('GMAIL_PRUEBA' in env));
    assert.ok(!('INTAKE_BASE' in env));
    assert.ok(Object.keys(env).length > 0);
  } finally {
    for (const [clave, valor] of Object.entries(previas)) {
      if (valor === undefined) delete process.env[clave];
      else process.env[clave] = valor;
    }
  }

  for (const a of ['recibir.test.ts', 'autorizar-gmail.test.ts']) {
    const fuente = readFileSync(join(test, a), 'utf8');
    assert.ok(fuente.includes('envSinGmail('), a);
    assert.ok(!fuente.includes('...process.env'), a);
    for (const linea of fuente.split('\n')) assert.ok(!(linea.includes('spawnSync') && linea.includes('process.env')), `${a}: ${linea}`);
  }
});
