---
task: issue-15-avisos-pubsub
type: spec-tecnica
revision: 3
repo: legales-pedidos
fuentes: 04-spec-funcional-avisos-pubsub.md (CA-P1…CA-P25), 03-design-discussion-avisos-pubsub.md (decisiones 1–32, revisión 3), 02-research-avisos-pubsub.md
---

# Spec técnica: avisos de Gmail por Pub/Sub pull y renovación del watch (#15)

Rutas relativas a `intake/`. Node local 24.23.0 (`engines` pide `>=26` y no cambia). Sin dependencias nuevas (decisión 1).

**Revisión 3 (recorte a lo simulado).** Esta spec describe el **estado final** de la PR y §8 lista el **delta** archivo por archivo sobre lo ya implementado (307 tests en verde, que incluyen el cliente real de Pub/Sub, `cuenta()`/`watch()` HTTP y OAuth con `--con-avisos`). Lo que sale de la PR vuelve a `main` o se borra; lo que sigue no se toca. **#15 no se cierra** (`Refs #15`). El diseño de lo retirado está en el árbol del commit `87e9194` (ver Apéndice) y las decisiones 2 y 20 a 23 y 26 del diseño.

## 1. Forma de los datos

El cambio cruza dos límites: `recibir` ↔ avisos (ya implementado, sin cambios) y `recibir` ↔ conexión real con Google (nuevo en la revisión 3). Estado nuevo persistido: **ninguno**. Estado en memoria: el de `correrContinuo` (`proximaRenovacion`, `proximoRespaldo`, `cuentaPropia`). El cursor y las tablas son de #14/#13.

**Límite 1 · `recibir` ↔ avisos** (sin cambios, diseño «Dos formas consideradas»):
- **A (elegida): `gmail-avisos.ts` es dueño del ciclo y recibe `sincronizar(): Promise<boolean>`.** `correrContinuo(c)` decide cuándo sincronizar, confirmar y renovar. `recibir` solo le pasa cómo sincronizar e informar y la conexión.
- **B (descartada): `recibir` conserva el bucle y consulta `avisos.siguiente(): Promise<{ motivo, confirmar() }>`.** Dos dueños de «una sola sincronización a la vez» y quien llama tendría que acordarse de `confirmar()` en el orden correcto.
- **Motivo:** A deja un solo dueño del ritmo y del `ack`, elimina la concurrencia en vez de protegerla con un candado y obliga a `recibir` a saber menos.

**Límite 2 · `recibir` ↔ conexión real con Google** (revisión 3, diseño decisión 28):
- **A (elegida): una dependencia `crearAvisos(config, cred, señal): ConexionAvisos`** con `ConexionAvisos = { suscriptor: Suscriptor; watch: ClienteWatch }`. El default lanza `AvisosNoConectados`. `recibir` la invoca **antes de abrir la base**, así que la ausencia de conexión sale con 1 sin abrirla y sin una rama especial.
- **B (descartada): dos dependencias opcionales `crearSuscriptor` y `crearWatch`, `null` por defecto.** `recibir` tendría que comprobar las dos y definir qué pasa si hay una sola: un estado inválido representable y dos dueños de «hay conexión».
- **Motivo:** un solo dueño de «hay conexión o no» (la fábrica); `recibir` sabe solo que pide una conexión completa antes de abrir la base. Cuando llegue el cliente real se cambia un default.

| Estado | Dueño | Quién lo lee |
|---|---|---|
| Ritmo del ciclo, orden pull → sync → ack, plazos de renovación y respaldo | `fuentes/gmail-avisos.ts` (`correrContinuo`), solo variables locales | nadie más |
| Cursor `gmail` y tanda | `fuentes/gmail.ts` vía `procesarNuevos` (sin cambios) | `fuentes/gmail.ts` |
| Credenciales de Gmail | archivo o variables de #14; `recibir.ts` las lee una vez | `crearCliente` y `crearAvisos` (que hoy no las usa) |
| Nombres `GMAIL_PUBSUB_*` y su validación | `fuentes/gmail-avisos.ts` (`leerConfigAvisos`) | `recibir.ts` |
| Salida por consola | `recibir.ts` (por `salida` y `error` inyectables) | — |

```mermaid
flowchart LR
  R["recibir.ts"] -->|"leerConfigAvisos"| AV["fuentes/gmail-avisos.ts"]
  R -->|"crearAvisos(config, cred, señal)"| C{{"ConexionAvisos (default: lanza AvisosNoConectados)"}}
  C -. "tests" .-> F["SuscriptorFalso + BuzonFalso"]
  R -->|"correrContinuo({ sincronizar, suscriptor, watch… })"| AV
  AV -->|"watch.cuenta / watch.watch"| C
  AV -->|"pull / ack"| C
  AV -->|"sincronizar()"| R
  R --> S["fuentes/gmail.ts · sincronizar()"] --> ST[(store.ts)]
  S --> H["fuentes/gmail-http.ts (de main)"] --> G[(Gmail API / oauth2)]
```

## 2. Interfaces (congeladas)

Mismas convenciones que #14: clases de error con `override name = '<Clase>'` como campo, sin `enum` ni parameter properties, imports con `.ts` e `import type` para tipos. Sin `console` fuera de `recibir.ts`.

### 2.1 `src/fuentes/gmail-avisos.ts` (nuevo; ya existe, cambia en la revisión 3)

```ts
import { errorInesperado } from '../errores.ts';

export const PULL_MAX = 100;
export const RENOVACION_MS = 24 * 60 * 60 * 1000;
export const PAUSA_VACIO_MS = 1_000;
export const PAUSA_FALLA_MS = 10_000;
export const TOPE_PULL_MS = 30_000;
export const VARIABLES_AVISOS = {
  proyecto: 'GMAIL_PUBSUB_PROYECTO', topic: 'GMAIL_PUBSUB_TOPIC', suscripcion: 'GMAIL_PUBSUB_SUSCRIPCION',
} as const;

export class ConfigAvisosInvalida extends Error { override name = 'ConfigAvisosInvalida'; }
export interface ConfigAvisos { proyecto: string; topic: string; suscripcion: string }
export interface Aviso { emailAddress: string; historyId: string }                 // historyId: solo dígitos

// NUEVO (rev. 3): lo que lanza un Suscriptor. Antes vivía en pubsub-http.ts.
export type CodigoErrorPubSub = 'red' | 'cuota_o_servidor' | 'no_autorizado' | 'permiso' | 'no_existe' | 'http';
export class ErrorPubSub extends Error {
  override name = 'ErrorPubSub';
  codigo: CodigoErrorPubSub;
  estado: number | null;
  transitorio: boolean;                                                            // codigo === 'red' || codigo === 'cuota_o_servidor'
  constructor(codigo: CodigoErrorPubSub, estado: number | null);                   // message = `Pub/Sub: ${codigo}` + (estado === null ? '' : ` (HTTP ${estado})`); sin cause
}
// NUEVO (rev. 3): el default de `crearAvisos`. Mensaje cerrado, sin valores.
export class AvisosNoConectados extends Error {
  override name = 'AvisosNoConectados';
  constructor();                                                                   // message = 'Los avisos de Pub/Sub todavía no están conectados a Google: quitá las variables GMAIL_PUBSUB_* o usá --una-vez.'
}

export interface MensajePubSub { ackId: string; data: string }                     // data: base64 (estándar o URL) de {"emailAddress","historyId"}
export interface Suscriptor {
  pull(max: number, señal: AbortSignal): Promise<MensajePubSub[]>;                 // [] = nada; lanza ErrorPubSub; con señal abortada lanza señal.reason
  ack(ackIds: readonly string[]): Promise<void>;
}
export interface ClienteWatch {
  cuenta(): Promise<string>;                                                       // users.getProfile.emailAddress
  watch(topic: string): Promise<{ expiracion: number }>;                           // users.watch; expiración en epoch ms
}
export interface ConexionAvisos { suscriptor: Suscriptor; watch: ClienteWatch }    // NUEVO (rev. 3)
export interface Continuo {
  topic: string;                                                                   // 'projects/<p>/topics/<t>'
  intervaloMs: number;                                                             // respaldo y reintento de watch
  suscriptor: Suscriptor; watch: ClienteWatch;
  sincronizar(): Promise<boolean>;                                                 // true = tanda guardada; false = falla transitoria ya informada (o corte); lanza = fatal
  ahora(): number; esperar(ms: number, señal: AbortSignal): Promise<void>;
  salida(texto: string): void; error(texto: string): void; señal: AbortSignal;
}

export function leerConfigAvisos(env: NodeJS.ProcessEnv): ConfigAvisos | null;     // null = ninguna variable definida
export function topicCompleto(c: ConfigAvisos): string;                            // `projects/${proyecto}/topics/${topic}`
export function decodificarAviso(data: string): Aviso | null;                      // null = ilegible
export function topeDePull(restoMs: number): number;                               // min(max(restoMs, 1000), TOPE_PULL_MS)
export function correrContinuo(c: Continuo): Promise<void>;                        // vuelve solo al abortar la señal; lanza ante un error fatal
```

`gmail-avisos.ts` no importa nada de `gmail-http.ts`: decide «transitorio» por la propiedad `transitorio: boolean` que tienen `ErrorGmail` y `ErrorPubSub`. Solo `errorInesperado` como import.

### 2.2 `src/recibir.ts` (cambia)

```ts
export interface DependenciasRecibir {
  env: NodeJS.ProcessEnv;
  salida: (texto: string) => void;
  error: (texto: string) => void;
  crearCliente: (cred: Credenciales, señal: AbortSignal) => ClienteGmail;                           // igual que #14 (vuelve de `ClienteGmail & ClienteWatch`)
  crearAvisos: (config: ConfigAvisos, cred: Credenciales, señal: AbortSignal) => ConexionAvisos;     // nuevo; reemplaza a `crearSuscriptor`
  ahora: () => number;                                                                              // nuevo (ya existe)
  esperar: (ms: number, señal: AbortSignal) => Promise<void>;
  señal: AbortSignal;
  abrirStore: (ruta: string) => Store;
}
```
Valores por defecto nuevos: `crearAvisos = () => { throw new AvisosNoConectados(); }` y `ahora = () => Date.now()`. Se quitan los imports de `crearClienteGmail`-con-watch, `crearSuscriptorHttp` y `ErrorPubSub` de `pubsub-http.ts` (el de `ErrorPubSub` pasa a `gmail-avisos.ts`). `USO`, `CORTE`, `ArgumentosRecibir`, `leerArgumentos` y `lineaInforme` no cambian. `mensajeDeError` muestra tal cual el mensaje de `ConfigAvisosInvalida`, `ErrorPubSub` y `AvisosNoConectados` (además de los de #14).

### 2.3 Retirado (vuelve a `main` o se borra)

| Archivo | Acción |
|---|---|
| `src/fuentes/pubsub-http.ts`, `test/pubsub-http.test.ts` | borrar |
| `src/fuentes/gmail-http.ts`, `test/gmail-http.test.ts` | `git checkout main -- …` (se van `pedir()` con POST, `cuenta()`, `watch()` y el test CA-P19) |
| `src/fuentes/oauth.ts`, `src/autorizar-gmail.ts`, `test/oauth.test.ts`, `test/autorizar-gmail.test.ts` | `git checkout main -- …` (se van `SCOPE_PUBSUB`, `SCOPES_AVISOS`, `scopes`, `--con-avisos` y los tres tests CA-P15) |
| `src/fuentes/credenciales.ts`, `test/credenciales.test.ts`, `package.json` | ya idénticos a `main`: no tocar |

`ClienteWatch` pasa a ser una interfaz sin implementación real: solo la cumple `BuzonFalso`.

## 3. Datos y migraciones

- **No hay tablas ni migraciones.** La expiración del watch vive en memoria y en la línea de log. El cursor sigue siendo la fila `cursores('gmail', …)` de #13.
- **Rollback.** El código de esta PR no deja nada que el anterior no entienda. No hay ningún proceso que hable con Google en esta PR, así que no hay watch ni mensajes retenidos que considerar.
- **Reentrega inocua.** Cualquier aviso reentregado (corte, error transitorio, plazo vencido) solo causa una sincronización que no encuentra nada nuevo.

## 4. Algoritmos

### 4.1 `leerConfigAvisos`, `decodificarAviso`, `topeDePull` (ya implementados, sin cambios)

`leerConfigAvisos(env)`:
1. Por cada clave de `VARIABLES_AVISOS`, el valor es `env[nombre]` si es un string no vacío.
2. Si ninguna tiene valor → `null`.
3. Si faltan algunas → `ConfigAvisosInvalida('Faltan variables de los avisos de Gmail (' + faltantes.join(', ') + '): definí las tres o ninguna.')`. `faltantes` son nombres de variable, en el orden de `VARIABLES_AVISOS`.
4. Para `proyecto`, `topic` y `suscripcion`: si no cumple `/^[A-Za-z0-9._~+%-]{1,255}$/` → `ConfigAvisosInvalida(\`La variable ${nombre} no es un nombre válido de Google Cloud.\`)` (nunca el valor). Se chequean en ese orden; la primera inválida corta.
5. Devuelve `{ proyecto, topic, suscripcion }`. `GMAIL_PUBSUB_CREDENCIALES` no se lee: sola no activa los avisos.

`topicCompleto(c)` = `` `projects/${c.proyecto}/topics/${c.topic}` ``. `topeDePull(r) = Math.min(Math.max(r, 1_000), TOPE_PULL_MS)`.

`decodificarAviso(data)`: `''` → `null`; `JSON.parse(Buffer.from(data, 'base64').toString('utf8'))` (el `'base64'` de Node acepta el alfabeto estándar y el de URL), con `try/catch` → `null`; debe ser un objeto no arreglo con `emailAddress` string no vacío y `historyId` string de 1 a 20 dígitos (o entero seguro ≥ 0, que se pasa a string); si no → `null`.

### 4.2 `correrContinuo(c)` (ya implementado, sin cambios)

Helpers locales:
```ts
const segundos = Math.round(c.intervaloMs / 1000);
const transitorio = (e: unknown) => (e as { transitorio?: unknown } | null)?.transitorio === true;
const tiempoAgotado = (e: unknown) => e instanceof DOMException && e.name === 'TimeoutError';
// Solo los errores propios (ErrorGmail, ErrorPubSub: tienen `transitorio: boolean`) tienen mensaje cerrado; de los demás solo name y code.
const texto = (e: unknown) => typeof (e as { transitorio?: unknown } | null)?.transitorio === 'boolean' ? (e as Error).message : errorInesperado(e);
const pausar = async (ms: number) => { try { await c.esperar(ms, c.señal); } catch (e) { if (!c.señal.aborted) throw e; } };
let cuentaPropia: string | null = null;
let proximaRenovacion = 0;
let proximoRespaldo = 0;
```

`renovar(alArrancar)`:
```ts
try {
  cuentaPropia ??= (await c.watch.cuenta()).toLowerCase();
  const { expiracion } = await c.watch.watch(c.topic);
  c.salida(`watch: vigente hasta ${new Date(expiracion).toISOString()}`);
  proximaRenovacion = c.ahora() + RENOVACION_MS;
} catch (e) {
  if (c.señal.aborted) return;
  if (alArrancar && !transitorio(e)) throw e;                         // CA-P3: error de configuración
  c.error(`${texto(e)}; se reintenta en ${segundos} s`);
  proximaRenovacion = c.ahora() + c.intervaloMs;
}
```

`sync()`: `const ok = await c.sincronizar(); proximoRespaldo = c.ahora() + c.intervaloMs; return ok;`.

`confirmar(ids)`:
```ts
if (ids.length === 0) return;
try { await c.suscriptor.ack(ids); }
catch (e) {
  if (c.señal.aborted) return;
  if (!transitorio(e)) throw e;
  c.error(`${texto(e)}; los avisos se reentregarán`);
}
```

Ciclo:
```ts
await renovar(true);
if (c.señal.aborted) return;
await sync();                                                            // sincronización inicial, sin avisos en la mano
for (;;) {
  if (c.señal.aborted) return;
  if (c.ahora() >= proximaRenovacion) { await renovar(false); if (c.señal.aborted) return; }
  let mensajes: MensajePubSub[];
  try {
    const señalPull = AbortSignal.any([c.señal, AbortSignal.timeout(topeDePull(proximoRespaldo - c.ahora()))]);
    mensajes = await c.suscriptor.pull(PULL_MAX, señalPull);
  } catch (e) {
    if (c.señal.aborted) return;
    if (tiempoAgotado(e)) mensajes = [];                                 // el tope del ciclo venció: pull vacío
    else if (transitorio(e)) { c.error(`${texto(e)}; se reintenta en ${PAUSA_FALLA_MS / 1000} s`); await pausar(PAUSA_FALLA_MS); if (c.señal.aborted) return; if (c.ahora() >= proximoRespaldo) await sync(); continue; }   // el respaldo corre aunque Pub/Sub esté caído
    else throw e;
  }
  let propios = 0; let maximo: bigint | null = null; const ignorados = { otra_cuenta: 0, ilegible: 0 };
  for (const m of mensajes) {
    const a = decodificarAviso(m.data);
    if (a === null) ignorados.ilegible += 1;
    else if (cuentaPropia !== null && a.emailAddress.toLowerCase() !== cuentaPropia) ignorados.otra_cuenta += 1;
    else { propios += 1; const h = BigInt(a.historyId); if (maximo === null || h > maximo) maximo = h; }
  }
  if (propios > 0) c.salida(`avisos: ${propios} recibidos (historyId máx ${maximo})`);
  for (const codigo of ['otra_cuenta', 'ilegible'] as const) {
    if (ignorados[codigo] > 0) c.salida(`avisos: ${ignorados[codigo]} ignorados (${codigo})`);
  }
  const enLaMano = mensajes.map((m) => m.ackId);
  if (propios === 0 && c.ahora() < proximoRespaldo) {                    // nada que sincronizar
    if (enLaMano.length === 0) await pausar(PAUSA_VACIO_MS); else await confirmar(enLaMano);
    continue;
  }
  const guardada = await sync();
  if (c.señal.aborted) return;
  if (!guardada) { await pausar(PAUSA_FALLA_MS); continue; }             // sin ack: se reentrega
  await confirmar(enLaMano);                                             // solo lo que ya estaba en la mano al empezar
}
```

Notas: los avisos publicados *durante* `sync()` no están en `enLaMano` (CA-P8); no hay ventana de agrupación (decisión 8); si `cuentaPropia` sigue en `null`, todo aviso legible cuenta como propio (una sincronización de más es inocua); `historyId` solo alimenta el log; una señal abortada vuelve sin confirmar.

### 4.3 `ErrorPubSub` y `AvisosNoConectados`

```ts
constructor(codigo, estado) {
  super(`Pub/Sub: ${codigo}` + (estado === null ? '' : ` (HTTP ${estado})`));
  this.codigo = codigo; this.estado = estado;
  this.transitorio = codigo === 'red' || codigo === 'cuota_o_servidor';
}
```
No se asigna `cause`. `AvisosNoConectados` fija su mensaje en el constructor (sin parámetros): no puede llevar valores.

### 4.4 `recibir(argv, deps)`

Cambios sobre la versión de #14 (el resto, igual). El orden es parte del contrato (CA-P13, CA-P25):
```ts
const ruta = resolverRutaBase(args.base, d.env);                           // 1
const cred = leerCredenciales(args.credenciales, d.env);                   // 2
const config = args.unaVez ? null : leerConfigAvisos(d.env);               // 3 con --una-vez no se lee; lanza ConfigAvisosInvalida
const conexion = config === null ? null : d.crearAvisos(config, cred, d.señal);   // 4 el default lanza AvisosNoConectados: sin abrir la base
const abierto = d.abrirStore(ruta); store = abierto;                       // 5: una vez por proceso
const cliente = d.crearCliente(cred, d.señal);                             // 6
let importar = args.importar;
// Una sincronización + informe. true = tanda guardada; false = falla transitoria informada o corte.
const vuelta = async (): Promise<boolean> => {
  try {
    const inf = await sincronizar(cliente, abierto, importar === undefined ? {} : { importar });
    importar = undefined;
    if (args.unaVez || inf.modo !== 'incremental' || inf.entradas.length > 0) { d.salida(lineaInforme(inf)); d.salida(resumen(reporteDe(abierto))); }
    return true;
  } catch (e) {
    if (d.señal.aborted) return false;
    if (!(e instanceof ErrorGmail && e.transitorio) || args.unaVez) throw e;
    d.error(`${e.message}; se reintenta en ${args.intervalo} s`);
    return false;
  }
};
if (config !== null && conexion !== null) {                                // modo continuo con avisos
  await correrContinuo({
    topic: topicCompleto(config), intervaloMs: args.intervalo * 1000,
    suscriptor: conexion.suscriptor, watch: conexion.watch,
    sincronizar: vuelta, ahora: d.ahora, esperar: d.esperar, salida: d.salida, error: d.error, señal: d.señal,
  });
  return corte();                                                          // solo vuelve al abortar la señal
}
for (;;) { … }                                                             // bucle de #14, intacto salvo el cuerpo de la vuelta
```
(Es el código ya implementado salvo los pasos 3 y 4 y los nombres.) `reporteDe`, `corte`, `finally { store?.cerrar() }` y el `catch` externo (`d.error(mensajeDeError(e))`, `return 1`) no cambian. Con `--una-vez` o sin variables `GMAIL_PUBSUB_*` ni `crearAvisos` ni `ahora` se invocan. Con las tres variables y el default, `crearAvisos` lanza en el paso 4: no hay `store` que cerrar, no se creó el cliente y la salida estándar queda vacía.

## 5. Salida exacta

Líneas del modo continuo, por `salida` (stdout) salvo las marcadas:

| Situación | Línea | Dónde |
|---|---|---|
| watch (arranque y cada renovación exitosa) | `watch: vigente hasta <Date.toISOString()>` | stdout |
| avisos propios en un pull | `avisos: <N> recibidos (historyId máx <H>)` | stdout |
| avisos ignorados en un pull (una línea por código con N > 0; primero `otra_cuenta`, después `ilegible`) | `avisos: <N> ignorados (<código>)` | stdout |
| sincronización (inicial, por avisos o respaldo) | línea de informe y resumen de #14, con su regla | stdout |
| fallo transitorio de watch o de la dirección | `<mensaje del error>; se reintenta en <intervalo> s` | stderr |
| fallo transitorio de la sincronización | `<mensaje del error>; se reintenta en <intervalo> s` | stderr |
| fallo transitorio de Pub/Sub al pedir | `<mensaje del error>; se reintenta en 10 s` | stderr |
| fallo transitorio de Pub/Sub al confirmar | `<mensaje del error>; los avisos se reentregarán` | stderr |
| error fatal (watch al arrancar, Pub/Sub no transitorio, sincronización no transitoria, config) | `mensajeDeError(e)`, código 1 | stderr |
| tres variables y sin conexión de avisos | `Los avisos de Pub/Sub todavía no están conectados a Google: quitá las variables GMAIL_PUBSUB_* o usá --una-vez.`, código 1, stdout vacío | stderr |
| señal | lo ya impreso y `Corte: se guardó hasta la última tanda completa`, código 0 | stdout |

Mensajes cerrados: `Faltan variables de los avisos de Gmail (…): definí las tres o ninguna.`, `La variable <NOMBRE> no es un nombre válido de Google Cloud.`, `Pub/Sub: <código>[ (HTTP <n>)]` y el de `AvisosNoConectados`. Nunca llevan valores, direcciones, `ackId`, nombres de recursos, tokens ni secretos.

## 6. Seguridad y privacidad

- **Sin red nueva.** El código de esta PR no abre sockets ni hace pedidos: no hay cliente real. La superficie de seguridad de hablar con Google (credenciales, scopes, permisos de `legales@`) queda **diferida** con la conexión real (diseño, decisiones 2, 21 a 23 y 26).
- **Falla cerrada.** Con las tres variables y sin conexión, `recibir` sale con 1 en lugar de ignorar las variables (decisión 27); no abre la base.
- **Sin superficie de entrada.** Un aviso es un dato no confiable: se decodifica con parseo defensivo, no se evalúa y su `historyId` solo se usa como dígitos en un log. Un aviso falso no puede hacer más que causar una sincronización inocua.
- **Nombres de recursos** validados con `/^[A-Za-z0-9._~+%-]{1,255}$/`; no se imprimen.
- **Logs:** solo `historyId`, cantidades, vencimiento y códigos (§5). De un error ajeno (sin `transitorio`) solo se muestra nombre y código. CA-P20 lo comprueba de punta a punta con `recibir` real, el Gmail de #14 sobre `fetch` falso, `BuzonFalso` y `SuscriptorFalso`.
- **Reentrega at-least-once:** no se asume orden ni unicidad; la deduplicación por id de mensaje es de #14.

## 7. Sección del README

Dentro de «Recepción desde Gmail (`legales@`)», entre «Correr» y «Códigos de salida y errores», la subsección **`### Avisos por Pub/Sub (modo continuo)`** (ya existe; se reescribe con el estado real). Con encabezados `####`:

1. **Estado** (primero, destacado). El ciclo de avisos está implementado y probado con simulación (suscriptor y cliente de watch falsos); la conexión real con Google (watch real, suscripción real, credenciales de Pub/Sub) está **pendiente** y el issue #15 sigue abierto. Con las tres variables `GMAIL_PUBSUB_*`, `recibir` hoy sale con 1 y `Los avisos de Pub/Sub todavía no están conectados a Google: …`; sin variables o con `--una-vez`, funciona como en «Correr».
2. **Qué hace el ciclo** (con simulación): pull por conexión saliente, **sin endpoint público**; `users.watch` al arrancar y cada 24 h; una sincronización por ráfaga; `ack` después de guardar; respaldo cada `--intervalo`; avisos de otra cuenta o ilegibles se confirman sin sincronizar.
3. **Cuando se conecte** (lo que no depende de código real): bloque de `gcloud` para `gcloud services enable pubsub.googleapis.com`, `gcloud pubsub topics create <topic>`, `gcloud pubsub topics add-iam-policy-binding <topic> --member=serviceAccount:gmail-api-push@system.gserviceaccount.com --role=roles/pubsub.publisher`, `gcloud pubsub subscriptions create <suscripcion> --topic=<topic> --ack-deadline=60 --expiration-period=never`, y `gcloud pubsub subscriptions add-iam-policy-binding <suscripcion> --member=<identidad que lea la suscripción> --role=roles/pubsub.subscriber` **solo sobre la suscripción**, aclarando que cuál es esa identidad y con qué credenciales lee (OAuth de `legales@` o cuenta de servicio) **no está decidido** y que `recibir` hoy no usa credenciales de Pub/Sub. Nada de `--con-avisos`, scopes de Pub/Sub ni `sin_refresh_token`.
4. **Variables.** Tabla de `GMAIL_PUBSUB_PROYECTO`, `GMAIL_PUBSUB_TOPIC` y `GMAIL_PUBSUB_SUSCRIPCION` (nombres cortos). Todas o ninguna; los dos mensajes de configuración.
5. **Salida y `--intervalo`.** Ejemplo con `watch: vigente hasta 2026-12-13T10:00:00.000Z`, `avisos: 1 recibidos (historyId máx 1013)` y la línea de informe de #14, rotulado como salida del ciclo simulado; `--intervalo` es el del respaldo y el del reintento de watch; cómo se corta (sin `users.stop`).
6. **Errores del ciclo.** Tabla de §5 (transitorios y no transitorios, 10 s, reentrega) y los códigos de `ErrorPubSub` (`red`, `cuota_o_servidor` transitorios; `no_autorizado`, `permiso`, `no_existe`, `http`), con la aclaración de que el mapeo desde Google es parte de la conexión real pendiente.
7. **Límites.** Un solo proceso `recibir` por base; sin `users.stop`; si la sincronización tarda más que `--ack-deadline` hay una sincronización extra inocua; los avisos pueden demorarse o perderse (por eso el respaldo); no crea topic, suscripción ni permisos.

Además (volver a `main` lo que la revisión 2 cambió):
- la fila de `autorizar-gmail` de la tabla de comandos, el paso 3 de «Autorizar» y el párrafo sobre `--con-avisos`: como en `main`;
- la línea de «Qué hace» (solo `gmail.googleapis.com` y `oauth2.googleapis.com`) y la viñeta de «Qué pedirle a IT» (`nada de cuenta de servicio ni delegación de dominio: …`): como en `main`;
- «Estado persistente» (`Quedan afuera: Pub/Sub (#15), …`): como en `main`;
- la fila de la tabla de «Códigos de salida y errores» sobre el modo continuo: se mantiene y suma el caso «tres variables y sin conexión → 1»;
- la línea `[#15]` de «Pendiente»: «avisos por Pub/Sub pull y renovación del watch (parcial: el ciclo está implementado y probado con simulación; la conexión real con Google sigue pendiente, ver «Avisos por Pub/Sub (modo continuo)»)». No dice «hecho».
Sin valores de credenciales ni claves, ni siquiera de ejemplo con forma real: nada de `GOCSPX-`, `ya29.`, `.apps.googleusercontent.com`, ni `BEGIN PRIVATE KEY`.

## 8. Archivos (delta sobre lo commiteado, 307 tests)

| Archivo | Delta |
|---|---|
| `src/fuentes/gmail-avisos.ts` | suma `ErrorPubSub`, `CodigoErrorPubSub`, `AvisosNoConectados`, `ConexionAvisos`; comentario de `Suscriptor` ya los nombra (§2.1) |
| `src/recibir.ts` | `crearAvisos` reemplaza a `crearSuscriptor`; `crearCliente: … => ClienteGmail`; pasos 3 y 4 de §4.4; imports; `mensajeDeError` suma `AvisosNoConectados` |
| `src/fuentes/pubsub-http.ts`, `test/pubsub-http.test.ts` | **borrar** |
| `src/fuentes/gmail-http.ts`, `test/gmail-http.test.ts` | volver a `main` |
| `src/fuentes/oauth.ts`, `src/autorizar-gmail.ts`, `test/oauth.test.ts`, `test/autorizar-gmail.test.ts` | volver a `main` |
| `README.md` | §7 |
| `test/suscriptor-falso.ts` | se van `CRED_PRUEBA`, `PedidoPubSub`, `fetchDePubSub` y sus constantes; quedan `CONFIG_PRUEBA`, `TOPIC_PRUEBA`, `AvisoPrueba`, `SuscriptorFalso`, `RelojFalso`, `relojFalso` (§9.1) |
| `test/buzon-falso.ts` | queda `BuzonFalso` con `cuenta()`/`watch()`; se revierte `fetchDeBuzon` (sin `POST …/watch`, perfil como en `main`) (§9.2) |
| `test/gmail-avisos.test.ts` | `ErrorPubSub` se importa de `gmail-avisos.ts`; test nuevo de CA-P18 |
| `test/recibir-avisos.test.ts` | harness con `crearAvisos`; CA-P11 sobre `SuscriptorFalso`; se van los dos CA-P15; test nuevo de CA-P25 |
| `test/privacidad.test.ts` | CA-P16, CA-P20 y CA-P21 adaptados (§10) |
| `test/docs.test.ts` | CA-P23 reescrito (§10) |

No se tocan `src/cli.ts`, `src/intake.ts`, `src/reporte.ts`, `src/resumen.ts`, `src/tipos.ts`, `src/store.ts`, `src/rutas.ts`, `src/errores.ts`, `src/lectores/`, `src/fuentes/gmail.ts`, `src/fuentes/credenciales.ts`, `test/ayudas.ts`, `test/credenciales.test.ts`, `package.json`, `fixtures/`, `.gitignore`, `.github/workflows/` ni `docs/`.

## 9. Restricciones de tests

- `node:test` + `node:assert/strict`. Bases y archivos en `mkdtemp(join(tmpdir(), 'avisos-'))`, borrados en `finally`. Cada test cierra sus stores.
- **Sin red ni sueño.** `recibir` recibe `crearCliente` (`BuzonFalso` o el cliente de Gmail de #14 sobre `fetchDeBuzon`) y `crearAvisos` (`{ suscriptor: SuscriptorFalso, watch: BuzonFalso }`). `esperar` y `ahora` son los del reloj falso: el tiempo avanza a mano y ningún test duerme. El único temporizador real es el `AbortSignal.timeout(topeDePull(…))` de `correrContinuo` (≥ 1 s, sin referencia viva): los fakes responden al instante, así que nunca vence.
- **Fin del ciclo.** Todo test de `correrContinuo` o de `recibir` en modo continuo corta abortando un `AbortController` desde un gancho (`antesDePull`, `alEsperar`, la propia `sincronizar`). El reloj falso lanza `Error('bucle sin fin')` si se llama a `esperar` más de 2000 veces.
- **Datos.** Direcciones solo `@empresa.test`. Los mails de `BuzonFalso` salen de `demo()` o de `correo(id)`. Constantes: `proyecto-de-prueba`, `topic-de-prueba`, `suscripcion-de-prueba`, `ack-de-prueba-<n>`. Las credenciales de Gmail de #14 vienen de `ENV_GMAIL` de `recibir-avisos.test.ts`.
- **Sin credenciales de Pub/Sub, sin claves ni PEM.** No hay tests con `spawnSync` nuevos: todo corre en proceso.
- Igualdad de resultados con `assert.equal(JSON.stringify(a), JSON.stringify(b))`.
- **Sin el default real en los demás tests.** Solo el test de CA-P25 omite `crearAvisos` para ejercer el default.

### 9.1 `test/suscriptor-falso.ts` (queda así)

```ts
export const CONFIG_PRUEBA = { proyecto: 'proyecto-de-prueba', topic: 'topic-de-prueba', suscripcion: 'suscripcion-de-prueba' };
export const TOPIC_PRUEBA = 'projects/proyecto-de-prueba/topics/topic-de-prueba';
export type AvisoPrueba = { historyId: string | number; emailAddress?: string } | { crudo: string };
export class SuscriptorFalso implements Suscriptor { /* sin cambios: antesDePull, maximos, acks, fallas.{pull,ack}, publicar, reentregar, pendientes, pull, ack */ }
export interface RelojFalso { /* sin cambios */ }
export function relojFalso(inicio?: number): RelojFalso;   // sin cambios
```
Se eliminan `CRED_PRUEBA` (y el `import type { Credenciales }`), `PedidoPubSub`, `Falla`, `API`, `URL_TOKEN`, `json` y `fetchDePubSub`.

### 9.2 `test/buzon-falso.ts` (queda así)

```ts
class BuzonFalso implements ClienteGmail, ClienteWatch {
  cuentaPropia = 'legales@empresa.test';
  expiracion = Date.UTC(2026, 11, 13, 10, 0, 0);               // 1797156000000 -> 2026-12-13T10:00:00.000Z
  watches: string[] = [];  cuentas = 0;
  falloWatch: (() => Error) | null = null;
  async cuenta(): Promise<string>;                              // cuentas += 1; devuelve cuentaPropia
  async watch(topic: string): Promise<{ expiracion: number }>;  // watches.push(topic); lanza falloWatch() o devuelve { expiracion }
}
```
`cuenta()` y `watch()` no escriben en `llamadas`. En `fetchDeBuzon` se revierten los dos cambios de la revisión 2: se va el bloque `POST /watch` y el perfil vuelve a responder `emailAddress: 'legales@empresa.test'` literal. El resto de `buzon-falso.ts` (incluido `import { SCOPE }`) ya es el de `main`.

## 10. Criterios de aceptación → tests

Estado entre paréntesis: **igual** = ya existe y no cambia; **cambia** = se adapta; **nuevo**; **se va** = se borra. Total esperado: **295** tests (ver «Cuenta»).

| CA | Tipo | Archivo | Test | Estado |
|---|---|---|---|---|
| CA-P1 | unit | `test/gmail-avisos.test.ts` | `CA-P1: al arrancar lee la cuenta, llama a watch con el topic, imprime el vencimiento y sincroniza antes del primer pull` | igual |
| CA-P1, CA-P4 | E2E en proceso | `test/recibir-avisos.test.ts` | `CA-P1, CA-P4: recibir hace el watch, la sincronización inicial y, ante un aviso, guarda los 12 correos de la demo y recién después confirma` | cambia (harness `crearAvisos`) |
| CA-P2 | unit | `test/gmail-avisos.test.ts` | `CA-P2: renueva el watch a las 24 h y no antes` | igual |
| CA-P3 | unit | `test/gmail-avisos.test.ts` | `CA-P3: un error no transitorio al arrancar corta; los transitorios y las renovaciones fallidas se informan y se reintentan en el intervalo` | igual |
| CA-P3 | unit | `test/gmail-avisos.test.ts` | `CA-P3: un error ajeno en una renovación se informa solo con su nombre, sin su mensaje` | igual |
| CA-P3 | E2E en proceso | `test/recibir-avisos.test.ts` | `CA-P3: un error no transitorio del watch al arrancar sale con 1 sin sincronizar ni pedir avisos` | cambia (harness) |
| CA-P4 | unit | `test/gmail-avisos.test.ts` | `CA-P4: un aviso propio dispara una sincronización y se confirma después de ella` | igual |
| CA-P5 | unit | `test/gmail-avisos.test.ts` | `CA-P5: si la sincronización devuelve false o lanza no se confirma nada` y `CA-P5 y CA-P12: si la señal se aborta durante la sincronización que devuelve true no se confirma el aviso en la mano` | igual |
| CA-P5 | E2E en proceso | `test/recibir-avisos.test.ts` | `CA-P5: si guardar la tanda falla sale con 1 sin confirmar y al volver a arrancar el aviso reentregado se guarda` y `CA-P5: un fallo transitorio de la sincronización no confirma, se informa y la reentrega guarda y confirma` | cambia (harness) |
| CA-P6 | E2E en proceso | `test/recibir-avisos.test.ts` | `CA-P6: avisos repetidos, reentregados y con historyId menor no duplican pedidos` | cambia (harness) |
| CA-P7 | unit | `test/gmail-avisos.test.ts` | `CA-P7: una ráfaga de avisos hace una sola sincronización y se confirman todos` | igual |
| CA-P8 | unit | `test/gmail-avisos.test.ts` | `CA-P8: lo que llega durante la sincronización se atiende en una segunda y nunca hay dos a la vez` | igual |
| CA-P9 | unit | `test/gmail-avisos.test.ts` | `CA-P9: decodificarAviso lee base64 estándar y URL, acepta historyId texto o numérico y rechaza lo ilegible` y `CA-P9: los avisos de otra cuenta o ilegibles no sincronizan, se confirman y se informan con cantidad y código` | igual |
| CA-P10 | unit | `test/gmail-avisos.test.ts` | `CA-P10: sin avisos sincroniza cada intervalo contado desde el fin de la última sincronización y un pull vacío espera 1 s` y `CA-P10: topeDePull acota el pull entre 1 s y 30 s y un pull vencido por tiempo cuenta como vacío` | igual |
| CA-P10 | E2E en proceso | `test/recibir-avisos.test.ts` | `CA-P10: el respaldo corre cada --intervalo (60 por defecto) sin avisos y --intervalo lo cambia` | cambia (harness) |
| CA-P11 | unit | `test/gmail-avisos.test.ts` | `CA-P11: un error transitorio de pull o de ack se informa y sigue; uno no transitorio corta` y `CA-P11: con Pub/Sub caído de forma sostenida el respaldo corre en cada intervalo` | igual (import de `ErrorPubSub`) |
| CA-P11 | E2E en proceso | `test/recibir-avisos.test.ts` | `CA-P11: un error no transitorio de Pub/Sub sale con 1 con su mensaje cerrado` | **cambia**: `p.sus.fallas.pull.push(new ErrorPubSub('permiso', 403))` en lugar del cliente HTTP |
| CA-P12 | unit | `test/gmail-avisos.test.ts` | `CA-P12: la señal corta el ciclo en el pull, durante la sincronización, en el watch y en las pausas sin confirmar` y `CA-P12: si la señal llega durante el ack, que lanza su motivo, el ciclo vuelve sin lanzar ni informar` | igual |
| CA-P12 | E2E en proceso | `test/recibir-avisos.test.ts` | `CA-P12: una señal en modo continuo cierra la base, imprime CORTE y sale con 0` | cambia (harness) |
| CA-P13 | unit | `test/gmail-avisos.test.ts` | `CA-P13: leerConfigAvisos devuelve null sin variables, la config con las tres y lanza nombrando las que faltan o las inválidas` | igual |
| CA-P13 | E2E en proceso | `test/recibir-avisos.test.ts` | `CA-P13: con variables GMAIL_PUBSUB_* incompletas o inválidas sale con 1 antes de abrir la base; con --una-vez no se leen` | cambia (`conexiones` en lugar de `suscriptores`) |
| CA-P14 | E2E en proceso | `test/recibir-avisos.test.ts` | `CA-P14: sin variables GMAIL_PUBSUB_* o con --una-vez recibir no usa avisos ni watch` | cambia (`conexiones`) |
| CA-P14 | existentes | `test/recibir.test.ts` | `CA-G21` a `CA-G26` | igual |
| CA-P15 | — | — | **FUERA DE ESTA PR**: se van `test/oauth.test.ts` (2), `test/autorizar-gmail.test.ts` (1) y los 2 de `recibir-avisos.test.ts` | se van |
| CA-P16 | estático | `test/privacidad.test.ts` | `CA-P16: gmail-avisos.ts y recibir.ts no abren listeners, no importan módulos de servidor ni oauth.ts` | **cambia**: sin `pubsub-http.ts` ni la aserción de `pubsub.googleapis.com` |
| CA-P17 | — | — | **FUERA DE ESTA PR**: se van los 4 tests de `test/pubsub-http.test.ts` | se van |
| CA-P18 | unit | `test/gmail-avisos.test.ts` | `CA-P18: ErrorPubSub tiene un mensaje de código cerrado y solo red y cuota_o_servidor son transitorios` | **nuevo** |
| CA-P18 | — | — | el mapeo desde HTTP: **FUERA DE ESTA PR** (se van los otros 4 de `pubsub-http.test.ts`) | se van |
| CA-P19 | — | — | **FUERA DE ESTA PR**: se va `CA-P19` de `test/gmail-http.test.ts` | se va |
| CA-P20 | E2E | `test/privacidad.test.ts` | `CA-P20: la salida y los errores del modo continuo no contienen contenido, direcciones, ackId, nombres de recursos ni credenciales` | **cambia** (ver detalle) |
| CA-P21 | estático | `test/privacidad.test.ts` | `CA-P21: los tests de avisos usan solo direcciones @empresa.test, no escriben claves privadas y no usan red` | **cambia**: la lista de archivos pierde `pubsub-http.test.ts` |
| CA-P22 | estático | `test/privacidad.test.ts` | `CA-P22: package.json no suma dependencias y src/ no importa SDK de Google ni @google-cloud` | igual |
| CA-P23 | unit | `test/docs.test.ts` | `CA-P23: el README explica topic, suscripción, permisos, variables y el modo continuo con avisos` | **cambia** (ver detalle) |
| CA-P24 | existentes | todos | los 260 tests anteriores a #15 sin cambios, `npm run typecheck` y las verificaciones de §10.1 | — |
| CA-P25 | E2E en proceso | `test/recibir-avisos.test.ts` | `CA-P25: con las tres variables y sin conexión de avisos recibir sale con 1, con el mensaje cerrado y sin abrir la base` | **nuevo** |

**Cuenta.** Partida **307**. Se van: `pubsub-http.test.ts` (8), `CA-P19` de `gmail-http.test.ts` (1), CA-P15 de `oauth.test.ts` (2) y `autorizar-gmail.test.ts` (1), CA-P15 de `recibir-avisos.test.ts` (2): **−14**. Nuevos: CA-P18 en `gmail-avisos.test.ts` y CA-P25 en `recibir-avisos.test.ts`: **+2**. Final: **307 − 14 + 2 = 295** (260 anteriores + 35 de #15: `gmail-avisos` 19, `recibir-avisos` 11, `privacidad` 4, `docs` 1).

Detalle de lo que verifica cada test nuevo o que cambia (`reloj` = `relojFalso()`, `sus` = `SuscriptorFalso`; el resto de los tests «igual» se describe en el propio archivo):

- **Harness de `recibir-avisos.test.ts`.** `Corrida` pasa de `suscriptores` a `conexiones`; `Extra.crearSuscriptor` pasa a `Extra.crearAvisos?: DependenciasRecibir['crearAvisos']` y se agrega `Extra.sinConexion?: boolean`. `recibir` recibe `crearAvisos: (config, cred, señal) => { conexiones += 1; return extra.crearAvisos?.(config, cred, señal) ?? { suscriptor: sus, watch: buzon }; }`, **salvo** con `sinConexion`, que no pasa la clave (así corre el default). `crearCliente` sigue devolviendo `buzon` (`BuzonFalso` es un `ClienteGmail`). Se sacan los imports sin uso (`crearClienteGmail`, `crearSuscriptorHttp`, `fetchDeBuzon`, `CRED_PRUEBA`, `fetchDePubSub`, `URL_TOKEN`, `writeFileSync` si ya no se usa).
- **CA-P11 (E2E):** `p.sus.fallas.pull.push(new ErrorPubSub('permiso', 403))`; `correr([])`: código 1, `error` = `['Pub/Sub: permiso (HTTP 403)']`, `sus.acks` vacío, `[aperturas, cierres]` = `[1, 1]`, y la sincronización inicial corrió (`buzon.watches` = `[TOPIC_PRUEBA]`). Se quita la aserción de `maximos.length === 0` (el suscriptor falso ya registró el pedido antes de fallar).
- **CA-P13 y CA-P14:** `suscriptores` → `conexiones` (los casos con `--una-vez` esperan `[1, 1, 0]` y `[1, 0]`).
- **CA-P18 (unit, nuevo):** `new ErrorPubSub('red', null).message === 'Pub/Sub: red'`; `new ErrorPubSub('permiso', 403).message === 'Pub/Sub: permiso (HTTP 403)'`; `transitorio` es `true` para `red` y `cuota_o_servidor` y `false` para `no_autorizado`, `permiso`, `no_existe` y `http`; `name === 'ErrorPubSub'`, `instanceof Error` y `cause === undefined`.
- **CA-P25 (E2E, nuevo):** `correr([], { sinConexion: true })` con el entorno completo de `conPrueba`: `codigo === 1`, `error` = `['Los avisos de Pub/Sub todavía no están conectados a Google: quitá las variables GMAIL_PUBSUB_* o usá --una-vez.']`, `salida` vacía, `[aperturas, clientes, conexiones]` = `[0, 0, 0]`, `existsSync(p.base) === false`, y el mensaje no contiene `proyecto-de-prueba`, `topic-de-prueba` ni `suscripcion-de-prueba`. Casos de orden: con `INTAKE_BASE` ausente gana el mensaje de la base; sin credenciales de Gmail gana el de credenciales; con una variable faltante gana CA-P13; con `--una-vez` (`sinConexion`) sale con 0 y `conexiones === 0`; sin ninguna variable (`ENV_GMAIL` solo) y `sinConexion`, el bucle de #14 corta con la señal y sale con 0.
- **CA-P16:** los dos archivos (`gmail-avisos.ts`, `recibir.ts`) no contienen `/from 'node:(http|https|http2|net|tls|dgram)'/`, `/\.listen\(/` ni `/from '[^']*oauth\.ts'/`.
- **CA-P20:** igual que antes salvo: (a) `crearCliente = (cred, señal) => crearClienteGmail(cred, { fetch: fetchDeBuzon(buzon, { snippet }), esperar: async () => {}, señal })` para la sincronización (sin cambios); (b) `crearAvisos: () => ({ suscriptor: sus, watch: buzon })` (el mismo `buzon`); (c) el 500 pasa de una `Response` con cuerpo sensible a un `ErrorPubSub('cuota_o_servidor', 500)`: `antesDePull(1)` agrega los mails y publica los 3 avisos (como antes); `antesDePull(2)` hace `sus.fallas.pull.push(new ErrorPubSub('cuota_o_servidor', 500))` (el suscriptor falso lo lanza en esa misma llamada, después del gancho); `antesDePull(3)` aborta. Así el primer pull entrega los avisos, el segundo falla, se informa y se espera 10 s, y el tercero corta; (d) `linea500`, `pubsub` (token de Pub/Sub) y `id-mensaje-de-prueba` se quitan de las listas prohibidas; (e) `error` esperado: `['Pub/Sub: cuota_o_servidor (HTTP 500); se reintenta en 10 s']`; el resto (acks, líneas esperadas, código 0, listas) igual. Se quitan `crearSuscriptor` y `fetchDePubSub` de los imports.
- **CA-P21:** `nuevos = ['gmail-avisos.test.ts', 'recibir-avisos.test.ts', 'suscriptor-falso.ts']`.
- **CA-P23:** el README contiene `Avisos por Pub/Sub`, `GMAIL_PUBSUB_PROYECTO`, `GMAIL_PUBSUB_TOPIC`, `GMAIL_PUBSUB_SUSCRIPCION`, `todavía no están conectados`, `pendiente`, `simulación`, `gmail-api-push@system.gserviceaccount.com`, `roles/pubsub.publisher`, `roles/pubsub.subscriber`, `add-iam-policy-binding`, `gcloud pubsub topics create`, `gcloud pubsub subscriptions create`, `--ack-deadline=60`, `--expiration-period=never`, `users.watch`, `sin endpoint público`, `respaldo`, `watch: vigente hasta`, `avisos:` y `Pub/Sub:`. La línea de `[#15]` en «Pendiente» incluye `parcial` y `pendiente` y **no** incluye `hecho`. No contiene `--con-avisos`, `scope_faltante`, `sin_refresh_token`, `https://www.googleapis.com/auth/pubsub`, `GMAIL_PUBSUB_CREDENCIALES`, `gcloud iam service-accounts`, `GOCSPX-`, `ya29.`, `googleusercontent` ni `PRIVATE KEY` (armados con concatenación para que el test no se encuentre a sí mismo). Se elimina la aserción sobre `Pub/Sub (#15)` en «Estado persistente» (ya vuelve a decirlo, como en `main`). Los tests `CA-S19` y `CA-G32` siguen pasando (no borrar `INTAKE_BASE`, `infraestructura aprobada`, `0600`, `delegación de dominio`, `revocar`, `Desktop app`, `Internal`, `refresh_invalido`, `chmod 600`, etc.).

### 10.1 Verificación global

`cd intake && npm run typecheck && npm test` (**295** tests) y `cd intake && npm start` igual que antes. Además, desde la raíz del repo:
- `git diff --exit-code main -- intake/src/cli.ts intake/src/intake.ts intake/src/reporte.ts intake/src/resumen.ts intake/src/tipos.ts intake/src/store.ts intake/src/rutas.ts intake/src/errores.ts intake/src/lectores intake/src/fuentes/gmail.ts intake/src/fuentes/gmail-http.ts intake/src/fuentes/credenciales.ts intake/src/fuentes/oauth.ts intake/src/autorizar-gmail.ts intake/package.json intake/fixtures intake/test/ayudas.ts intake/test/credenciales.test.ts intake/test/gmail-http.test.ts intake/test/oauth.test.ts intake/test/autorizar-gmail.test.ts .github docs .gitignore` (vacío);
- `test ! -e intake/src/fuentes/pubsub-http.ts && test ! -e intake/test/pubsub-http.test.ts`;
- `git diff main -- intake/test/privacidad.test.ts intake/test/docs.test.ts intake/test/buzon-falso.ts | grep '^-[^-]'` vacío (respecto de `main` solo hay agregados);
- `git diff --stat main -- intake/src` solo muestra `recibir.ts` y `fuentes/gmail-avisos.ts`;
- `grep -rn "console\." intake/src/fuentes` sin resultados; `grep -rln "console\." intake/src` da solo `cli.ts`, `recibir.ts` y `autorizar-gmail.ts`; `grep -rn "node:sqlite" intake/src` solo da `src/store.ts`;
- `grep -rnE "pubsub-http|con-avisos|scope_faltante|SCOPE_PUBSUB|SCOPES_AVISOS|fetchDePubSub|CRED_PRUEBA|CuentaDeServicio|createSign|private_key" intake/src intake/test` solo puede dar líneas de `test/docs.test.ts` (que comprueba que el README no las contiene);
- `git status --porcelain --ignored | grep -E '\.(sqlite|db)|gmail.*\.json|pubsub.*\.json'` sale vacío;
- smoke sin red: `cd intake && INTAKE_BASE=$(mktemp -d)/b.sqlite GMAIL_CLIENT_ID=x GMAIL_CLIENT_SECRET=x GMAIL_REFRESH_TOKEN=x GMAIL_PUBSUB_PROYECTO=p GMAIL_PUBSUB_TOPIC=t GMAIL_PUBSUB_SUSCRIPCION=s npm run recibir` sale con 1 con `Los avisos de Pub/Sub todavía no están conectados a Google: …` y no crea la base; con `GMAIL_PUBSUB_TOPIC=t` solo, nombra `GMAIL_PUBSUB_PROYECTO, GMAIL_PUBSUB_SUSCRIPCION`.

## Apéndice · diseño diferido (no se implementa en esta PR)

Para la PR que conecte con Google: el código y la spec de la revisión 2 están en el árbol del commit `87e9194`:
- `git show 87e9194:intake/src/fuentes/pubsub-http.ts` (cliente REST: `pull`, `acknowledge`, token por refresh con `scope=…/pubsub`, `ErrorPubSub` con `scope_faltante`/`credencial_invalida`) y `…:intake/test/pubsub-http.test.ts`;
- `git show 87e9194:intake/src/fuentes/gmail-http.ts` (`cuenta()` y `watch()` con `pedir('POST', …)`) y su test CA-P19;
- `git show 87e9194:intake/src/fuentes/oauth.ts` y `…:intake/src/autorizar-gmail.ts` (`scopes`, comparación por conjunto, `--con-avisos`);
- `git show 87e9194:.humanlayer/tasks/issue-15-avisos-pubsub/05-spec-tecnica-avisos-pubsub.md` (§2.2, §2.3, §2.7, §4.3 a §4.5, CA-P15, CA-P17 a CA-P19).
Pasos previstos: (1) decidir credenciales (OAuth con el refresh token de `legales@` o cuenta de servicio; decisiones 2, 21 a 23 y 26); (2) reponer esos archivos y tests; (3) cambiar el default de `crearAvisos` por la conexión real (`{ suscriptor: crearSuscriptor(config, cred, { señal }), watch: crearClienteGmail(cred, { señal }) }`) y sumar un test que lo compruebe; (4) retirar CA-P25 o reducirlo a «sin credenciales de Pub/Sub»; (5) validar contra un proyecto real (decisión 20).
- Revisión posterior: 2 tests más (tope del pull y cuenta desconocida) → total final **297**.
