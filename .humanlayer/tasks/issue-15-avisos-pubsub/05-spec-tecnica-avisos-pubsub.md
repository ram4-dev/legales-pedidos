---
task: issue-15-avisos-pubsub
type: spec-tecnica
revision: 2
repo: legales-pedidos
fuentes: 04-spec-funcional-avisos-pubsub.md (CA-P1…CA-P24), 03-design-discussion-avisos-pubsub.md (decisiones 1–26, revisión 2), 02-research-avisos-pubsub.md
---

# Spec técnica: avisos de Gmail por Pub/Sub pull y renovación del watch (#15)

Rutas relativas a `intake/`. Node local 24.23.0 (`engines` pide `>=26` y no cambia). Sin dependencias nuevas (decisión 1). El diseño prototipó el ciclo secuencial con un suscriptor falso y la comparación de scopes por conjunto; esta spec es autosuficiente.

**Revisión 2.** Pub/Sub se lee con el refresh token de `legales@` (scopes `gmail.readonly` + `pubsub`) y no con una cuenta de servicio (diseño, decisión 2). El código commiteado implementa la cuenta de servicio y tiene 303 tests en verde: esta spec describe el **estado final** y §8 lista el **delta** archivo por archivo. Lo que no figura como cambio ya está implementado y no se toca.

Diferencias deliberadas con el diseño (manda la spec):
- `ConfigAvisos` y `VARIABLES_AVISOS` no tienen credenciales: `crearSuscriptor` recibe las `Credenciales` de Gmail que `recibir` ya leyó con `leerCredenciales`. `gmail-avisos.ts` sigue siendo el único dueño de los nombres `GMAIL_PUBSUB_*`.
- `labelFilterBehavior` va como `'INCLUDE'` (el enum de la API de Gmail va en mayúsculas; el diseño lo escribió en minúscula). Si Google lo rechazara, el arranque falla con `Gmail: http (HTTP 400)`: es un riesgo de despliegue (diseño, decisión 20).
- Los tests de «solo `@empresa.test`» y «sin SDK de Google» de #14 (`CA-G31`, `CA-G33`) **no se editan**: el cambio de alcance que pide el diseño (nuevos archivos, `@google-cloud/*`) se cubre con tests nuevos (`CA-P21`, `CA-P22`). Mismo efecto, y los tests existentes quedan intactos.

## 1. Forma de los datos

El cambio cruza tres límites: `recibir` ↔ avisos (ya implementado, sin cambios), `recibir` ↔ cliente de Pub/Sub (de dónde sale el token) y `autorizar-gmail` ↔ `oauth.ts` (qué scopes se piden y se verifican). Estado nuevo persistido: **ninguno** (el archivo de credenciales conserva sus tres campos). Estado en memoria: el de `correrContinuo` (`proximaRenovacion`, `proximoRespaldo`, `cuentaPropia`) y el access token de Pub/Sub. El cursor y las tablas siguen siendo de #14/#13.

**Límite 1 · `recibir` ↔ avisos** (diseño, «Dos formas consideradas»):
- **A (elegida): `gmail-avisos.ts` es dueño del ciclo y recibe `sincronizar(): Promise<boolean>`.** `correrContinuo(c)` decide cuándo sincronizar, confirmar y renovar. `recibir` solo le pasa cómo sincronizar e informar y cómo hablar con Gmail/Pub/Sub.
- **B (descartada): `recibir` conserva el bucle y consulta `avisos.siguiente(): Promise<{ motivo, confirmar() }>`.** Dos dueños de «una sola sincronización a la vez» y quien llama tendría que acordarse de `confirmar()` en el orden correcto.
- **Motivo:** A deja un solo dueño del ritmo y del `ack`, elimina la concurrencia en vez de protegerla con un candado y obliga a `recibir` a saber menos.

**Límite 2 · token de Pub/Sub** (revisión 2; diseño, «Dos formas para el token»):
- **A (elegida): `crearSuscriptor(config, cred, deps)` recibe las `Credenciales` y saca su propio token** con `grant_type=refresh_token` y `scope=…/pubsub`. El access token vive en su closure. `recibir` solo pasa lo que ya tenía.
- **B (descartada): un módulo compartido `crearFuenteDeToken(cred, scope?)`** usado por `gmail-http.ts` y `pubsub-http.ts`. Habría un dueño del protocolo del refresh, pero obliga a sacar `canjear` y sus reintentos de `gmail-http.ts` (que lanza `ErrorGmail`), generalizar el error y tocar código y tests de #14; y `recibir` tendría que armar y repartir las fuentes de token.
- **Motivo:** cada access token tiene un solo dueño (su cliente), quien llama no sabe nada del scope ni del endpoint y #14 no se toca. El costo es ~20 líneas de POST de formulario repetidas.

**Límite 3 · scopes de la autorización** (revisión 2; diseño, «Dos formas para los scopes»):
- **2 (elegida): `autorizar({ scopes })`.** `autorizar-gmail.ts` decide la lista (por defecto `[SCOPE]`; con `--con-avisos`, `SCOPES_AVISOS`); `oauth.ts` la manda y verifica **el mismo valor**: lo pedido es lo que se comprueba y no pueden divergir. `oauth.ts` no sabe qué es «avisos».
- **1 (descartada): `autorizar({ conAvisos })`.** `oauth.ts` traduciría el booleano a una lista y mantendría otra para verificar.

| Estado | Dueño | Quién lo lee |
|---|---|---|
| Ritmo del ciclo, orden pull → sync → ack, plazos de renovación y respaldo | `fuentes/gmail-avisos.ts` (`correrContinuo`), solo variables locales | nadie más |
| Cursor `gmail` y tanda | `fuentes/gmail.ts` vía `procesarNuevos` (sin cambios) | `fuentes/gmail.ts` |
| Refresh token, client id y client secret | archivo o variables de #14; `fuentes/credenciales.ts` (sin cambios); `recibir.ts` los lee una vez | `crearClienteGmail` y `crearSuscriptor` |
| Access token de Gmail (sin `scope`) | closure de `crearClienteGmail` (sin cambios) | nadie más |
| Access token de Pub/Sub (`scope` = pubsub) | closure de `crearSuscriptor` (`fuentes/pubsub-http.ts`), solo en memoria | nadie más |
| Scopes que se piden y se verifican al autorizar | `autorizar-gmail.ts` decide la lista; `oauth.ts` la envía y la compara | nadie más |
| Nombres `GMAIL_PUBSUB_*` y su validación | `fuentes/gmail-avisos.ts` (`leerConfigAvisos`) | `recibir.ts` |
| Salida por consola | `recibir.ts` (por `salida` y `error` inyectables) | — |

```mermaid
flowchart LR
  R["recibir.ts"] -->|"leerConfigAvisos"| AV["fuentes/gmail-avisos.ts"]
  R -->|"crearCliente (ClienteGmail & ClienteWatch)"| H["fuentes/gmail-http.ts"]
  R -->|"crearSuscriptor(config, cred)"| P["fuentes/pubsub-http.ts"]
  R -->|"correrContinuo({ sincronizar, suscriptor, watch… })"| AV
  AV -->|"watch.cuenta / watch.watch"| H
  AV -->|"pull / ack"| P
  AV -->|"sincronizar()"| R
  R --> S["fuentes/gmail.ts · sincronizar()"] --> ST[(store.ts)]
  H -->|"fetch · token sin scope"| G[(Gmail API / oauth2)]
  P -->|"fetch · token con scope pubsub"| PS[(pubsub.googleapis.com / oauth2)]
  AG["autorizar-gmail.ts"] -->|"scopes"| O["fuentes/oauth.ts"] -->|"consentimiento y canje"| GA[(accounts.google.com / oauth2)]
```

## 2. Interfaces (congeladas)

Mismas convenciones que #14: clases de error con `override name = '<Clase>'` como campo, sin `enum` ni parameter properties, imports con `.ts` e `import type` para tipos. Sin `console` fuera de `recibir.ts`.

### 2.1 `src/fuentes/gmail-avisos.ts` (nuevo)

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

export interface MensajePubSub { ackId: string; data: string }                     // data: base64 (estándar o URL) de {"emailAddress","historyId"}
export interface Suscriptor {
  pull(max: number, señal: AbortSignal): Promise<MensajePubSub[]>;                 // [] = nada; lanza ErrorPubSub; con señal abortada lanza señal.reason
  ack(ackIds: readonly string[]): Promise<void>;
}
export interface ClienteWatch {
  cuenta(): Promise<string>;                                                       // users.getProfile.emailAddress
  watch(topic: string): Promise<{ expiracion: number }>;                           // users.watch; expiración en epoch ms
}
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

`gmail-avisos.ts` no importa nada de `gmail-http.ts` ni de `pubsub-http.ts`: decide «transitorio» por la propiedad `transitorio: boolean` que tienen `ErrorGmail` y `ErrorPubSub`.

### 2.2 `src/fuentes/pubsub-http.ts` (nuevo; cambia en el delta)

```ts
import type { Credenciales } from './credenciales.ts';
import type { ConfigAvisos, MensajePubSub, Suscriptor } from './gmail-avisos.ts';

export const TIEMPO_MAXIMO_MS = 45_000;                 // por pedido (mayor que TOPE_PULL_MS)
export type CodigoErrorPubSub =
  | 'red' | 'cuota_o_servidor'                          // transitorios
  | 'no_autorizado' | 'credencial_invalida' | 'scope_faltante' | 'permiso' | 'no_existe' | 'http';
export class ErrorPubSub extends Error {
  override name = 'ErrorPubSub';
  codigo: CodigoErrorPubSub;
  estado: number | null;
  transitorio: boolean;                                 // codigo === 'red' || codigo === 'cuota_o_servidor'
  constructor(codigo: CodigoErrorPubSub, estado: number | null);
  // message = `Pub/Sub: ${codigo}` + (estado === null ? '' : ` (HTTP ${estado})`)
  //           + (codigo === 'scope_faltante' ? ': volvé a correr npm run autorizar-gmail con --con-avisos' : '')
}
export interface DependenciasPubSub {
  fetch?: typeof fetch;            // por defecto globalThis.fetch
  ahora?: () => number;            // epoch ms; por defecto Date.now (vencimiento del token)
  señal?: AbortSignal;             // señal del proceso
  tiempoMaximo?: number;           // ms por pedido; por defecto TIEMPO_MAXIMO_MS
}
export function crearSuscriptor(config: ConfigAvisos, cred: Credenciales, deps?: DependenciasPubSub): Suscriptor;
```
No se asigna `cause`. Sin reintentos internos. No importa `node:crypto`, `oauth.ts` ni `credenciales.ts` más que como tipo (`import type`).

### 2.3 `src/fuentes/gmail-http.ts` (cambia)

```ts
import type { ClienteWatch } from './gmail-avisos.ts';
export function crearClienteGmail(cred: Credenciales, deps?: DependenciasHttp): ClienteGmail & ClienteWatch;
```
Todo lo demás (`ErrorGmail`, `DependenciasHttp`, constantes, el resto de métodos) queda igual. La función local `get(ruta, params)` se generaliza a un pedido autenticado que acepta método y cuerpo JSON (§4.3); los cinco métodos existentes siguen llamando con `GET`.

### 2.4 `src/fuentes/credenciales.ts` (sin cambios respecto de `main`)

Vuelve a la versión de #14: se retiran `CuentaDeServicio`, `leerCuentaDeServicio`, el import de `createPrivateKey`/`KeyObject` y el refactor `leerJson`/`OpcionesJson`, que existía solo para la cuenta de servicio. Procedimiento: `git checkout main -- intake/src/fuentes/credenciales.ts` y comprobar que `git diff main -- intake/src/fuentes/credenciales.ts` queda vacío. `leerCredenciales` ya devuelve lo que necesita `crearSuscriptor`.

### 2.5 `src/recibir.ts` (cambia)

```ts
export interface DependenciasRecibir {
  env: NodeJS.ProcessEnv;
  salida: (texto: string) => void;
  error: (texto: string) => void;
  crearCliente: (cred: Credenciales, señal: AbortSignal) => ClienteGmail & ClienteWatch;   // cambia el tipo de retorno
  crearSuscriptor: (config: ConfigAvisos, cred: Credenciales, señal: AbortSignal) => Suscriptor;   // nuevo; recibe las credenciales de Gmail ya leídas
  ahora: () => number;                                                                     // nuevo
  esperar: (ms: number, señal: AbortSignal) => Promise<void>;
  señal: AbortSignal;
  abrirStore: (ruta: string) => Store;
}
```
Valores por defecto nuevos: `crearSuscriptor = (config, cred, señal) => crearSuscriptorHttp(config, cred, { señal })` (import `crearSuscriptor as crearSuscriptorHttp` de `pubsub-http.ts`) y `ahora = () => Date.now()`. `USO`, `CORTE`, `ArgumentosRecibir`, `leerArgumentos` y `lineaInforme` no cambian. `mensajeDeError` suma `ConfigAvisosInvalida` y `ErrorPubSub` a las clases cuyo `message` se muestra tal cual.

### 2.6 `package.json`

Sin cambios.

### 2.7 `src/fuentes/oauth.ts` y `src/autorizar-gmail.ts` (cambian)

```ts
// oauth.ts
export const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';              // sin cambios
export const SCOPE_PUBSUB = 'https://www.googleapis.com/auth/pubsub';
export const SCOPES_AVISOS: readonly string[] = [SCOPE, SCOPE_PUBSUB];
export async function autorizar(o: {
  clientId: string; clientSecret: string; cuenta: string;
  mostrarUrl: (url: string) => void;
  fetch?: typeof fetch; espera?: number;
  scopes?: readonly string[];                                                        // nuevo; por defecto [SCOPE]
}): Promise<string>;

// autorizar-gmail.ts
export const USO = 'Uso: npm run autorizar-gmail -- --cuenta <email> [--credenciales <ruta>] [--con-avisos]';
```
`CodigoAutorizacion`, `AutorizacionFallida`, `ESPERA_MS` y el resto no cambian: `scope_distinto` cubre «falta uno» y «sobra uno». `SCOPE_PUBSUB` tiene un segundo literal en `pubsub-http.ts` (§4.5): ese módulo no importa `oauth.ts` porque este abre un servidor de loopback (CA-P16). Los dos literales se fijan con tests (CA-P15 y CA-P17).

## 3. Datos y migraciones

- **No hay tablas ni migraciones.** La expiración del watch vive en memoria y en la línea de log. El cursor sigue siendo la fila `cursores('gmail', …)` de #13.
- **Rollback compatible.** Volver al código de #14 no deja nada que no entienda. Mientras tanto, Gmail sigue publicando en el topic hasta que el watch vence (7 días) y los avisos quedan retenidos en la suscripción (7 días por defecto; con `--expiration-period=never` la suscripción no expira): el código anterior no los lee y el respaldo periódico de #14 cubre la demora. Un refresh token reautorizado con `--con-avisos` también sirve al código anterior: solo usa `gmail.readonly`, que sigue otorgado.
- **Reentrega inocua.** Cualquier aviso reentregado (corte, error transitorio, plazo vencido) solo causa una sincronización que no encuentra nada nuevo.

## 4. Algoritmos

### 4.1 `leerConfigAvisos`, `decodificarAviso`, `topeDePull`

`leerConfigAvisos(env)`:
1. Por cada clave de `VARIABLES_AVISOS`, el valor es `env[nombre]` si es un string no vacío.
2. Si ninguna tiene valor → `null`.
3. Si faltan algunas → `ConfigAvisosInvalida('Faltan variables de los avisos de Gmail (' + faltantes.join(', ') + '): definí las tres o ninguna.')`. `faltantes` son nombres de variable, en el orden de `VARIABLES_AVISOS`.
4. Para `proyecto`, `topic` y `suscripcion`: si no cumple `/^[A-Za-z0-9._~+%-]{1,255}$/` → `ConfigAvisosInvalida(\`La variable ${nombre} no es un nombre válido de Google Cloud.\`)` (nunca el valor). Se chequean en ese orden; la primera inválida corta.
5. Devuelve `{ proyecto, topic, suscripcion }`. La variable retirada `GMAIL_PUBSUB_CREDENCIALES` no se lee: sola no activa los avisos.

`topicCompleto(c)` = `` `projects/${c.proyecto}/topics/${c.topic}` ``.

`decodificarAviso(data)`:
```ts
if (data === '') return null;
let j: unknown;
try { j = JSON.parse(Buffer.from(data, 'base64').toString('utf8')); } catch { return null; }   // 'base64' de Node acepta el alfabeto estándar y el de URL
if (typeof j !== 'object' || j === null || Array.isArray(j)) return null;
const { emailAddress, historyId } = j as Record<string, unknown>;
const h = typeof historyId === 'number' && Number.isSafeInteger(historyId) && historyId >= 0 ? String(historyId) : historyId;
if (typeof emailAddress !== 'string' || emailAddress === '' || typeof h !== 'string' || !/^\d{1,20}$/.test(h)) return null;
return { emailAddress, historyId: h };
```
`topeDePull(r) = Math.min(Math.max(r, 1_000), TOPE_PULL_MS)`.

### 4.2 `correrContinuo(c)`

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

`sync()`: `const ok = await c.sincronizar(); proximoRespaldo = c.ahora() + c.intervaloMs; return ok;`. El plazo se reinicia tras cualquier intento (éxito o falla transitoria), y con un `throw` no importa (el proceso corta).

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
    if (tiempoAgotado(e)) mensajes = [];                                 // el tope del cliente venció: pull vacío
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

Notas de diseño:
- Los avisos publicados *durante* `sync()` no están en `enLaMano`: esperan en la suscripción hasta el próximo `pull` (CA-P8). No hace falta ninguna ventana de agrupación (decisión 8).
- Si `cuentaPropia` sigue en `null` (el arranque falló de forma transitoria), todo aviso legible cuenta como propio: una sincronización de más es inocua.
- `historyId` solo alimenta el log; `BigInt` es seguro porque `decodificarAviso` garantiza solo dígitos.
- Cuando un pull entrega solo ignorables y no toca respaldo, se confirman al instante y el ciclo no espera.
- Una señal abortada en cualquier punto vuelve sin confirmar. Con la señal ya abortada, `esperar` del reloj real lanza y `pausar` lo traga.

### 4.3 `crearClienteGmail`: `cuenta()` y `watch()`

El pedido autenticado de `gmail-http.ts` pasa de `get(ruta, params)` a `pedir(metodo: 'GET' | 'POST', ruta, params, cuerpo?: unknown)`: igual política que #14 §4.2 (token en el closure, 401 refresca una vez, reintentos con backoff para red, 429 y 500/502/503/504, 403 por tasa, `cuota_diaria`, `permiso`, timeout por pedido, señal). Para `POST` agrega `content-type: application/json` y `body: JSON.stringify(cuerpo)`. Los GET existentes llaman `pedir('GET', …)` sin cambiar su resultado.

| Método | Pedido | Resultado |
|---|---|---|
| `cuenta()` | `GET ${API}/profile` | `emailAddress` (string no vacío); 404 → `ErrorGmail('http', 404)`; 2xx sin el campo → `ErrorGmail('http', estado)` |
| `watch(topic)` | `POST ${API}/watch` con `{ topicName: topic, labelIds: ['INBOX'], labelFilterBehavior: 'INCLUDE' }` | `{ expiracion: Number(expiration) }`; `expiration` string de dígitos o número entero > 0; si no, `ErrorGmail('http', estado)`; 404 → `ErrorGmail('http', 404)` |

`historyId` de la respuesta de `watch` se descarta. Ningún error copia el cuerpo.

### 4.4 `oauth.ts` y `autorizar-gmail.ts`: scopes por conjunto

`autorizar(o)`:
1. `scopes = o.scopes ?? [SCOPE]`. La URL de consentimiento lleva `scope = scopes.join(' ')` (en vez de `SCOPE`); los demás parámetros no cambian.
2. Tras el canje, la comprobación actual `scopes.length !== 1 || scopes[0] !== SCOPE` pasa a:
   ```ts
   const pedidos = new Set(scopes);
   const otorgados = new Set(typeof token.scope === 'string' ? token.scope.split(' ').filter(Boolean) : []);
   if (otorgados.size !== pedidos.size || [...pedidos].some((s) => !otorgados.has(s))) throw new AutorizacionFallida('scope_distinto');
   ```
   Conjunto exacto (se prototipó en 9 casos): el orden y los repetidos no importan; falta uno, sobra uno o no hay `scope` → `scope_distinto` y no se guarda nada. Va en el mismo lugar que hoy (antes de pedir el perfil). Con el valor por defecto exige lo mismo que antes: solo `gmail.readonly`.
3. El resto (PKCE, state, loopback, perfil, cuenta) no cambia.

`autorizarGmail(argv)`: `leerArgumentos` suma `'con-avisos': { type: 'boolean' }` y devuelve `conAvisos`. Llama a `autorizar({ ...cliente, cuenta, fetch, espera, mostrarUrl, ...(conAvisos ? { scopes: SCOPES_AVISOS } : {}) })`. El archivo que guarda (`clientId`, `clientSecret`, `refreshToken`) y todos los mensajes, incluido el de éxito, no cambian. La opción no lleva valor; con un valor posicional o desconocido, `parseArgs` estricto falla y sale `USO` con código 1.

### 4.5 `crearSuscriptor` (pubsub-http)

Constantes: `API = 'https://pubsub.googleapis.com/v1'`, `URL_TOKEN = 'https://oauth2.googleapis.com/token'`, `SCOPE = 'https://www.googleapis.com/auth/pubsub'` (mismo literal que `SCOPE_PUBSUB` de `oauth.ts`, que este módulo no importa). `base = \`${API}/projects/${encodeURIComponent(proyecto)}/subscriptions/${encodeURIComponent(suscripcion)}\``.

**Token** (en el closure: `acceso: string | null`, `venceEn: number`). Se pide con las `Credenciales` de Gmail que recibe `crearSuscriptor(config, cred, deps)`; sin JWT ni `node:crypto`:
1. `POST URL_TOKEN` con `URLSearchParams({ client_id: cred.clientId, client_secret: cred.clientSecret, refresh_token: cred.refreshToken, grant_type: 'refresh_token', scope: SCOPE })`. El `scope` acota el access token a Pub/Sub. El endpoint es constante.
2. Respuesta no 2xx: `fetch` lanza → `red`; 429, 500, 502, 503, 504 → `cuota_o_servidor`; 400 o 401 → se lee el cuerpo **solo para mirar el campo `error`**: `invalid_scope` o `invalid_grant` → `scope_faltante` (con el estado); cualquier otro valor, o un cuerpo que no es JSON → `credencial_invalida`; si falla la lectura del cuerpo es `red`, como en cualquier pedido; otro no-2xx → `no_autorizado`. El cuerpo nunca se copia al error.
3. Respuesta 2xx: sin `access_token` string no vacío → `no_autorizado`; si trae `scope` (string) y su lista separada por espacios no incluye `SCOPE` → `ErrorPubSub('scope_faltante', null)` (Google ignoró el `scope` pedido y el refresh token no tiene Pub/Sub: se evita esperar un 403 confuso de la API).
4. `venceEn = ahora() + (Number(expires_in) || 3600) * 1000 - 60_000`. El token se reusa mientras `ahora() < venceEn`; es independiente del de Gmail.

**Pedido** `llamar(sufijo: ':pull' | ':acknowledge', cuerpo, señalLlamada?)`:
- Señal de cada `fetch`: `AbortSignal.any([...señalProceso, ...señalLlamada, AbortSignal.timeout(tiempoMaximo)])` (se omiten las ausentes).
- `POST \`${base}${sufijo}\`` con `authorization: Bearer <token>`, `content-type: application/json`, `body: JSON.stringify(cuerpo)`.
- Si `fetch` lanza: si `señalLlamada?.aborted` → relanzar `señalLlamada.reason`; si `señalProceso?.aborted` → relanzar `señalProceso.reason`; si no → `ErrorPubSub('red', null)`. Lo mismo para el pedido de token.
- Respuesta: 2xx → JSON (si no es JSON → `http`); 401 la primera vez en el pedido → descartar el token, pedir otro y repetir (una vez); 401 la segunda → `no_autorizado`; 429, 500, 502, 503, 504 → `cuota_o_servidor`; 403 → `permiso`; 404 → `no_existe`; otro → `http`. El cuerpo de una respuesta de error no se lee.

`pull(max, señal)`: `llamar(':pull', { maxMessages: max }, señal)`; `receivedMessages` (ausente o no lista → `[]`); por cada elemento con `ackId` string no vacío → `{ ackId, data: typeof message.data === 'string' ? message.data : '' }`; el resto (`messageId`, `publishTime`, `attributes`, `deliveryAttempt`) se descarta.

`ack(ids)`: si `ids.length === 0` → no hace nada; si no, `llamar(':acknowledge', { ackIds: [...ids] })` y descarta la respuesta.

### 4.6 `recibir(argv, deps)`

Cambios sobre #14 §4.5 (el resto, igual):
```ts
const ruta = resolverRutaBase(args.base, d.env);                           // 1
const cred = leerCredenciales(args.credenciales, d.env);                   // 2
const avisos = args.unaVez ? null : leerConfigAvisos(d.env);               // 3 (nuevo) con --una-vez no se lee
store = d.abrirStore(ruta);                                                // 4: una vez por proceso
const cliente = d.crearCliente(cred, d.señal);
let importar = args.importar;
// Una sincronización + informe. true = tanda guardada; false = falla transitoria informada o corte.
const vuelta = async (): Promise<boolean> => {
  try {
    const inf = await sincronizar(cliente, store, importar === undefined ? {} : { importar });
    importar = undefined;
    if (args.unaVez || inf.modo !== 'incremental' || inf.entradas.length > 0) { d.salida(lineaInforme(inf)); d.salida(resumen(reporteDe(store))); }
    return true;
  } catch (e) {
    if (d.señal.aborted) return false;
    if (!(e instanceof ErrorGmail && e.transitorio) || args.unaVez) throw e;
    d.error(`${e.message}; se reintenta en ${args.intervalo} s`);
    return false;
  }
};
if (avisos !== null) {                                // modo continuo con avisos
  await correrContinuo({
    topic: topicCompleto(avisos), intervaloMs: args.intervalo * 1000,
    suscriptor: d.crearSuscriptor(avisos, cred, d.señal), watch: cliente,
    sincronizar: vuelta, ahora: d.ahora, esperar: d.esperar, salida: d.salida, error: d.error, señal: d.señal,
  });
  return corte();                                                          // solo vuelve al abortar la señal
}
for (;;) {                                                                 // bucle de #14, intacto salvo el cuerpo de la vuelta
  if (d.señal.aborted) return corte();
  const guardada = await vuelta();
  if (!guardada && d.señal.aborted) return corte();
  if (args.unaVez) return 0;
  try { await d.esperar(args.intervalo * 1000, d.señal); }
  catch (e) { if (d.señal.aborted) return corte(); throw e; }
}
```
(`store` ya no es `undefined` al definir `vuelta`; usar una constante local tras `abrirStore`.) `reporteDe`, `corte`, `finally { store?.cerrar() }` y el `catch` externo (`d.error(mensajeDeError(e))`, `return 1`) no cambian. Con `--una-vez` o sin variables `GMAIL_PUBSUB_*` ni `crearSuscriptor` ni `ahora` se invocan, y el cliente no recibe `cuenta()` ni `watch()`. En modo continuo, `--importar` se aplica a la sincronización inicial (la primera exitosa), igual que hoy a la primera vuelta. Un refresh token sin el scope `pubsub` falla en el primer `pull` (`ErrorPubSub('scope_faltante')`, no transitorio), después del watch y de la sincronización inicial: `correrContinuo` lo relanza y `recibir` sale con 1.

## 5. Salida exacta

Líneas nuevas, por `salida` (stdout) salvo las marcadas:

| Situación | Línea | Dónde |
|---|---|---|
| watch (arranque y cada renovación exitosa) | `watch: vigente hasta <Date.toISOString()>` | stdout |
| avisos propios en un pull | `avisos: <N> recibidos (historyId máx <H>)` | stdout |
| avisos ignorados en un pull (una línea por código con N > 0; primero `otra_cuenta`, después `ilegible`) | `avisos: <N> ignorados (<código>)` | stdout |
| sincronización (inicial, por avisos o respaldo) | línea de informe y resumen de #14, con su regla (solo si hubo entradas o modo no incremental) | stdout |
| fallo transitorio de watch o de la dirección | `<mensaje del error>; se reintenta en <intervalo> s` | stderr |
| fallo transitorio de la sincronización | `<mensaje del error>; se reintenta en <intervalo> s` | stderr |
| fallo transitorio de Pub/Sub al pedir | `<mensaje del error>; se reintenta en 10 s` | stderr |
| fallo transitorio de Pub/Sub al confirmar | `<mensaje del error>; los avisos se reentregarán` | stderr |
| error fatal (watch al arrancar, Pub/Sub no transitorio, sincronización no transitoria, config) | `mensajeDeError(e)`, código 1 | stderr |
| señal | lo ya impreso y `Corte: se guardó hasta la última tanda completa`, código 0 | stdout |

Mensajes cerrados nuevos: `Faltan variables de los avisos de Gmail (…): definí las tres o ninguna.`, `La variable <NOMBRE> no es un nombre válido de Google Cloud.` y `Pub/Sub: <código>[ (HTTP <n>)]` (con `: volvé a correr npm run autorizar-gmail con --con-avisos` si el código es `scope_faltante`). Nunca llevan valores, direcciones, `ackId`, nombres de recursos, tokens ni secretos.

## 6. Seguridad y privacidad

- **Una sola credencial.** Pub/Sub se lee con el refresh token de `legales@` (scopes `gmail.readonly` + `pubsub`); no hay cuenta de servicio ni clave JSON que custodiar. El refresh token sigue en el archivo `0600` fuera del repo (o en variables) de #14 y `recibir` lo lee una sola vez.
- **Mínimo privilegio por IAM y por scope.** El scope `pubsub` solo habilita llamar a la API: lo que `legales@` puede hacer lo decide IAM, y se le da `roles/pubsub.subscriber` **solo sobre la suscripción** (README), sin roles de proyecto. El access token de Pub/Sub se pide con `scope=…/pubsub` (acotado), es distinto del de Gmail y vive solo en memoria; el de Gmail se sigue pidiendo sin `scope` (#14). Costo aceptado (diseño, decisión 2): el refresh token de un buzón compartido pasa a poder obtener tokens de Pub/Sub; protegerlo es lo mismo que en #14 (archivo `0600` fuera del repo, nada en logs).
- **Autorización explícita.** `--con-avisos` es opt-in y la verificación exige el conjunto exacto de scopes: no se guarda un refresh token con más ni con menos de lo pedido.
- **Errores sin secretos.** Del cuerpo de error del endpoint de token solo se lee el campo `error` para decidir; nunca se copia. Los mensajes son cerrados y nunca llevan refresh token, client secret, access token, URL ni nombres de recursos.
- **Nombres de recursos** validados con `/^[A-Za-z0-9._~+%-]{1,255}$/` y con `encodeURIComponent` al armar la URL; no se imprimen.
- **Sin superficie de entrada.** Conexiones solo salientes. Un aviso es un dato no confiable: se decodifica con parseo defensivo, no se evalúa y su `historyId` solo se usa como dígitos en un log. Un aviso falso no puede hacer más que causar una sincronización inocua.
- **Sin contenido a Pub/Sub.** Solo se envían `maxMessages` y `ackIds`.
- **Logs:** solo `historyId`, cantidades, vencimiento y códigos (§5). El caso nuevo de `test/privacidad.test.ts` (CA-P20) lo comprueba de punta a punta con los clientes HTTP reales sobre `fetch` falsos.
- **Reentrega at-least-once:** Pub/Sub puede entregar de nuevo o fuera de orden; no se asume orden ni unicidad. La deduplicación por id de mensaje es de #14.

## 7. Sección del README

Dentro de «Recepción desde Gmail (`legales@`)», entre «Correr» y «Códigos de salida y errores», la subsección **`### Avisos por Pub/Sub (modo continuo)`** (ya existe; se reescribe lo de la cuenta de servicio):

1. **Qué hace.** Pull por conexión saliente (sin endpoint público), `users.watch` al arrancar y cada 24 h, una sincronización por ráfaga de avisos, `ack` después de guardar, respaldo cada `--intervalo`. Sin variables o con `--una-vez` no cambia nada.
2. **Qué pedirle a IT** (una vez, en el proyecto de Google Cloud del cliente OAuth), con `<proyecto>`, `<topic>`, `<suscripcion>` y `<dominio>`:
   - `gcloud services enable pubsub.googleapis.com`;
   - `gcloud pubsub topics create <topic>`;
   - `gcloud pubsub topics add-iam-policy-binding <topic> --member=serviceAccount:gmail-api-push@system.gserviceaccount.com --role=roles/pubsub.publisher`;
   - `gcloud pubsub subscriptions create <suscripcion> --topic=<topic> --ack-deadline=60 --expiration-period=never` (retención por defecto de 7 días);
   - `gcloud pubsub subscriptions add-iam-policy-binding <suscripcion> --member=user:legales@<dominio> --role=roles/pubsub.subscriber`: solo sobre la suscripción, sin rol de proyecto;
   - aclarar que no hay cuenta de servicio ni clave JSON, y que sigue sin usarse delegación de dominio.
3. **Reautorizar `legales@` una vez.** `npm run autorizar-gmail -- --cuenta legales@<dominio> --credenciales /srv/intake/gmail.json --con-avisos` (la sintaxis de «Autorizar» más la opción). El consentimiento pide `gmail.readonly` y Pub/Sub: hay que aceptar ambos. Sin la opción se sigue pidiendo solo `gmail.readonly`. El archivo guardado es el mismo (tres campos). Si sale `sin_refresh_token`, revocar el acceso de la app en la cuenta de `legales@` y repetir. El refresh token vale para Gmail y para Pub/Sub; el access token de Pub/Sub se pide aparte, acotado a Pub/Sub.
4. **Variables.** Tabla de `GMAIL_PUBSUB_PROYECTO`, `GMAIL_PUBSUB_TOPIC` y `GMAIL_PUBSUB_SUSCRIPCION` (nombres cortos). Todas o ninguna. Las credenciales son las de Gmail (variables `GMAIL_CLIENT_*`/`GMAIL_REFRESH_TOKEN` o el archivo): no hay variable ni archivo propios de Pub/Sub.
5. **Correr.** `npm run recibir -- --intervalo 60`. Ejemplo de salida: `watch: vigente hasta 2026-12-13T10:00:00.000Z`, `avisos: 1 recibidos (historyId máx 1013)` y la línea de informe de #14. `--intervalo` es el intervalo del respaldo (y del reintento de watch). Cómo se corta (`Ctrl+C`/`SIGTERM`, sin `users.stop`).
6. **Errores y códigos nuevos.** Tabla de §5 y los códigos `Pub/Sub: red | cuota_o_servidor` (transitorios) y `no_autorizado | credencial_invalida | scope_faltante | permiso | no_existe | http`, con qué hacer en cada caso: `scope_faltante` → reautorizar con `--con-avisos` (o el refresh token se revocó); `credencial_invalida` → client id o secret; `permiso` → falta `roles/pubsub.subscriber` para `legales@` en la suscripción, o la API de Pub/Sub no está habilitada en el proyecto del cliente OAuth; `no_existe` → nombres de proyecto o suscripción; `Gmail: permiso` o `http` al arrancar → permiso de publicación sobre el topic.
7. **Privacidad y red.** Ahora también habla con `pubsub.googleapis.com`; solo envía ids de confirmación; los logs no llevan direcciones ni nombres de recursos.
8. **Límites.** Un solo proceso `recibir` por base; si la sincronización tarda más que `--ack-deadline` hay una sincronización extra inocua; los avisos pueden demorarse o perderse (por eso el respaldo); si la organización aplica el control de sesión de Google Cloud, el refresh token puede caducar y habrá que reautorizar.

Además:
- reemplazar «solo habla con Google (`gmail.googleapis.com` y `oauth2.googleapis.com`)» por una frase que sume `pubsub.googleapis.com` cuando se usan los avisos (ya hecho);
- en «Qué pedirle a IT», reemplazar la frase de la cuenta de servicio por una que diga que no hay cuenta de servicio ni **delegación de dominio** (la cadena la fija `CA-G32`) y remita a «Avisos por Pub/Sub»;
- en «Autorizar», el paso que dice que el acceso concedido sea solo `gmail.readonly` pasa a decir «solo `gmail.readonly` (o `gmail.readonly` y Pub/Sub con `--con-avisos`)» y se menciona la opción; la fila de `autorizar-gmail` de la tabla de comandos suma `[--con-avisos]`;
- en «Límites» del final de la subsección, quitar «la cuenta de servicio» y «Tampoco cambia el scope de `legales@`»;
- «Estado persistente», «Códigos de salida y errores» y «Pendiente»: ya hechos, sin cambios.
Sin valores de credenciales ni claves, ni siquiera de ejemplo con forma real: nada de `GOCSPX-`, `ya29.`, `.apps.googleusercontent.com`, ni `BEGIN PRIVATE KEY`.

## 8. Archivos (delta sobre lo commiteado)

Estado actual: 303 tests, cuenta de servicio. La columna «Delta» es lo que cambia.

| Archivo | Delta |
|---|---|
| `src/fuentes/oauth.ts` | `SCOPE_PUBSUB`, `SCOPES_AVISOS`, `scopes?` en `autorizar`, URL con `scopes.join(' ')` y comparación por conjunto (§2.7, §4.4) |
| `src/autorizar-gmail.ts` | opción `--con-avisos` y `USO` (§2.7, §4.4) |
| `src/fuentes/pubsub-http.ts` | `crearSuscriptor(config, cred, deps)`; token por refresh con `scope`; se va `createSign`/JWT; `scope_faltante` (§2.2, §4.5) |
| `src/fuentes/gmail-avisos.ts` | `VARIABLES_AVISOS` y `ConfigAvisos` sin `credenciales`; mensaje «las tres» (§2.1, §4.1) |
| `src/recibir.ts` | sin `leerCuentaDeServicio` ni `servicio`; `crearSuscriptor(config, cred, señal)` (§2.5, §4.6) |
| `src/fuentes/credenciales.ts` | volver a `main` (§2.4) |
| `README.md` | §7 |
| `test/cuenta-de-servicio.ts` | **eliminar** |
| `test/credenciales.test.ts` | volver a `main` (se va el test `CA-P15` de la cuenta de servicio) |
| `test/suscriptor-falso.ts` | `CRED_PRUEBA`; el token responde con `scope` (§9.1) |
| `test/pubsub-http.test.ts` | adaptar a `CRED_PRUEBA`; el test del JWT pasa a ser el del refresh; filas nuevas de CA-P18 (§10) |
| `test/gmail-avisos.test.ts` | tres variables (§10) |
| `test/recibir-avisos.test.ts` | entorno sin `GMAIL_PUBSUB_CREDENCIALES`; CA-P13 con tres; CA-P15 nuevos (§10) |
| `test/oauth.test.ts`, `test/autorizar-gmail.test.ts` | solo agregar los tests de CA-P15 |
| `test/privacidad.test.ts` | CA-P16 (no importa `oauth.ts`); CA-P20 y CA-P21 sin cuenta de servicio |
| `test/docs.test.ts` | CA-P23 actualizado |
| `src/fuentes/gmail-http.ts`, `src/fuentes/gmail.ts`, `test/buzon-falso.ts`, `test/gmail-http.test.ts` | sin cambios en el delta |

No se tocan `src/cli.ts`, `src/intake.ts`, `src/reporte.ts`, `src/resumen.ts`, `src/tipos.ts`, `src/store.ts`, `src/rutas.ts`, `src/errores.ts`, `src/lectores/`, `src/fuentes/gmail.ts`, `test/ayudas.ts`, `package.json`, `fixtures/`, `.gitignore`, `.github/workflows/` ni `docs/`.

## 9. Restricciones de tests

- `node:test` + `node:assert/strict`. Bases y archivos en `mkdtemp(join(tmpdir(), 'avisos-'))`, borrados en `finally`. Cada test cierra sus stores.
- **Sin red ni sueño.** El cliente de Gmail y el de Pub/Sub siempre reciben un `fetch` falso, o `recibir` recibe `crearCliente` (`BuzonFalso`) y `crearSuscriptor` (`SuscriptorFalso`). `esperar` y `ahora` son los del reloj falso (§9.1): el tiempo avanza a mano y ningún test duerme. El único temporizador real es el `AbortSignal.timeout(topeDePull(…))` de `correrContinuo` (≥ 1 s, sin referencia viva): los fakes responden al instante, así que nunca vence. Un test no puede depender de que venza.
- **Fin del ciclo.** Todo test de `correrContinuo` o de `recibir` en modo continuo corta abortando un `AbortController` desde un gancho (`antesDePull`, `alEsperar`, la propia `sincronizar`). El reloj falso lanza `Error('bucle sin fin')` si se llama a `esperar` más de 2000 veces.
- **Datos.** Direcciones solo `@empresa.test` (buzón `legales@empresa.test`, otra cuenta `sofia.paz@empresa.test`). Los mails de `BuzonFalso` salen de `demo()` (los 12 `.eml` de `fixtures/bandeja-demo/correo/`) o de `correo(id)`. Constantes de prueba: proyecto `proyecto-de-prueba`, topic `topic-de-prueba`, suscripción `suscripcion-de-prueba`, access token de Pub/Sub `acceso-pubsub-de-prueba-no-real`, `ackId` `ack-de-prueba-<n>`, `messageId` `id-mensaje-de-prueba`. Las credenciales de Gmail de #14 se reusan de `recibir.test.ts`.
- **Credenciales.** Las de Gmail de #14 (`CRED_PRUEBA` en `suscriptor-falso.ts`: `id-cliente-de-prueba`, `secreto-de-prueba-no-real`, `refresh-de-prueba-no-real`) alimentan también al cliente de Pub/Sub. No hay claves ni PEM: ningún archivo del repo contiene un PEM (CA-P21).
- **Spawn.** No hay tests con `spawnSync` nuevos: todo corre en proceso. Si algún test los usara, valdría la regla de #14 (`envSinGmail()`).
- Cuando un test necesita `GMAIL_CREDENCIALES`, escribe el archivo en línea: `writeFileSync(ruta, JSON.stringify({ clientId, clientSecret, refreshToken }), { mode: 0o600 })` en un `mkdtemp`.
- Igualdad de resultados con `assert.equal(JSON.stringify(a), JSON.stringify(b))`.

### 9.1 `test/suscriptor-falso.ts` (nuevo; cambia en el delta)

```ts
// suscriptor-falso.ts
export const CONFIG_PRUEBA = { proyecto: 'proyecto-de-prueba', topic: 'topic-de-prueba', suscripcion: 'suscripcion-de-prueba' };
export const TOPIC_PRUEBA = 'projects/proyecto-de-prueba/topics/topic-de-prueba';
export const CRED_PRUEBA: Credenciales = { clientId: 'id-cliente-de-prueba', clientSecret: 'secreto-de-prueba-no-real', refreshToken: 'refresh-de-prueba-no-real' };   // las de Gmail de #14
export type AvisoPrueba = { historyId: string | number; emailAddress?: string } | { crudo: string };   // emailAddress por defecto 'legales@empresa.test'; crudo = `data` tal cual
export class SuscriptorFalso implements Suscriptor {
  constructor(bitacora: string[] = []);                         // la bitácora compartida recibe 'pull' y `ack ${ids.join(',')}` en orden
  antesDePull: ((n: number) => void) | null = null;            // n = número de llamada a pull (desde 1); corre antes de entregar y antes de las fallas
  maximos: number[] = [];                                       // el `max` de cada pull
  acks: string[][] = [];                                        // ids de cada ack exitoso
  fallas: { pull: Error[]; ack: Error[] } = { pull: [], ack: [] };   // la próxima llamada saca el primero y lo lanza
  publicar(a: AvisoPrueba): string;                             // encola y devuelve el ackId (`ack-de-prueba-${n}`)
  reentregar(): void;                                           // lo que está en vuelo sin confirmar vuelve a la cola, con ackId nuevo
  get pendientes(): number;                                     // en cola + en vuelo
  // Suscriptor: pull(max, señal) hace señal.throwIfAborted(), cuenta n, anota 'pull', corre antesDePull(n), lanza fallas.pull.shift() si hay, y entrega hasta `max` de la cola (los deja en vuelo); [] si no hay.
  //             ack(ids) saca de en vuelo.
}
export interface RelojFalso {
  ahora(): number; esperar(ms: number, señal?: AbortSignal): Promise<void>;
  esperas: number[]; alEsperar: ((n: number) => void) | null;   // n = cantidad de esperas hasta ahora
  avanzar(ms: number): void;
}
export function relojFalso(inicio = Date.UTC(2026, 11, 6, 10, 0, 0)): RelojFalso;   // esperar: si la señal está abortada lanza señal.reason; anota ms, suma ms al reloj, llama alEsperar(n)
export interface PedidoPubSub { url: string; metodo: string; cuerpo: unknown; autorizacion: string | null }
export function fetchDePubSub(s: SuscriptorFalso, o?: { fallas?: { token?: (Response | Error)[]; pull?: (Response | Error)[]; ack?: (Response | Error)[] } }): typeof fetch & { pedidos: PedidoPubSub[] };
// fetchDePubSub: POST https://oauth2.googleapis.com/token -> { access_token: 'acceso-pubsub-de-prueba-no-real', expires_in: 3599, scope: 'https://www.googleapis.com/auth/pubsub', token_type: 'Bearer' } (el formulario queda en `pedidos` como `URLSearchParams`);
//   POST …/projects/proyecto-de-prueba/subscriptions/suscripcion-de-prueba:pull -> s.pull(max, init.signal) -> {} o { receivedMessages: [{ ackId, message: { data, messageId: 'id-mensaje-de-prueba', publishTime } }] };
//   :acknowledge -> s.ack(ackIds) -> {}. Mientras queden elementos en `fallas.<token|pull|ack>`, el pedido correspondiente devuelve el primero (un `Error` se lanza, una `Response` se devuelve)
//   sin llegar al suscriptor. El test puede agregar elementos a esos arreglos más tarde (por ejemplo desde `antesDePull`). Otra URL lanza Error('URL no prevista').
```

### 9.2 Cambios a `test/buzon-falso.ts`

```ts
class BuzonFalso {
  // nuevo
  cuentaPropia = 'legales@empresa.test';
  expiracion = Date.UTC(2026, 11, 13, 10, 0, 0);               // 1797156000000 -> 2026-12-13T10:00:00.000Z
  watches: string[] = [];                                       // topic de cada watch()
  cuentas = 0;                                                  // cantidad de llamadas a cuenta()
  falloWatch: (() => Error) | null = null;                      // si está, watch() lanza esto
  async cuenta(): Promise<string>;                              // cuentas += 1; devuelve cuentaPropia
  async watch(topic: string): Promise<{ expiracion: number }>;  // watches.push(topic); lanza falloWatch() o devuelve { expiracion }
}
```
Estos métodos no escriben en `llamadas` (así los tests de #14 que comparan esa lista no cambian). `fetchDeBuzon` suma: `POST ${API}/watch` → `200 { historyId: <actual>, expiration: String(b.expiracion) }` (se atiende antes del chequeo `metodo !== 'GET'`; registra `b.watches.push(JSON.parse(init.body).topicName)`); `GET …/profile` ya devuelve `emailAddress: 'legales@empresa.test'`. Se agrega una opción `cuentaPropia` por consistencia: el perfil usa `b.cuentaPropia`.

## 10. Criterios de aceptación → tests

| CA | Tipo | Archivo | Test |
|---|---|---|---|
| CA-P1 | unit | `test/gmail-avisos.test.ts` | `CA-P1: al arrancar lee la cuenta, llama a watch con el topic, imprime el vencimiento y sincroniza antes del primer pull` |
| CA-P1, CA-P4 | E2E en proceso | `test/recibir-avisos.test.ts` | `CA-P1, CA-P4: recibir hace el watch, la sincronización inicial y, ante un aviso, guarda los 12 correos de la demo y recién después confirma` |
| CA-P2 | unit | `test/gmail-avisos.test.ts` | `CA-P2: renueva el watch a las 24 h y no antes` |
| CA-P3 | unit | `test/gmail-avisos.test.ts` | `CA-P3: un error no transitorio al arrancar corta; los transitorios y las renovaciones fallidas se informan y se reintentan en el intervalo` |
| CA-P3 | E2E en proceso | `test/recibir-avisos.test.ts` | `CA-P3: un error no transitorio del watch al arrancar sale con 1 sin sincronizar ni pedir avisos` |
| CA-P4 | unit | `test/gmail-avisos.test.ts` | `CA-P4: un aviso propio dispara una sincronización y se confirma después de ella` |
| CA-P5 | unit | `test/gmail-avisos.test.ts` | `CA-P5: si la sincronización devuelve false o lanza no se confirma nada` |
| CA-P5 | E2E en proceso | `test/recibir-avisos.test.ts` | `CA-P5: si guardar la tanda falla sale con 1 sin confirmar y al volver a arrancar el aviso reentregado se guarda` |
| CA-P5 | E2E en proceso | `test/recibir-avisos.test.ts` | `CA-P5: un fallo transitorio de la sincronización no confirma, se informa y la reentrega guarda y confirma` |
| CA-P6 | E2E en proceso | `test/recibir-avisos.test.ts` | `CA-P6: avisos repetidos, reentregados y con historyId menor no duplican pedidos` |
| CA-P7 | unit | `test/gmail-avisos.test.ts` | `CA-P7: una ráfaga de avisos hace una sola sincronización y se confirman todos` |
| CA-P8 | unit | `test/gmail-avisos.test.ts` | `CA-P8: lo que llega durante la sincronización se atiende en una segunda y nunca hay dos a la vez` |
| CA-P9 | unit | `test/gmail-avisos.test.ts` | `CA-P9: decodificarAviso lee base64 estándar y URL, acepta historyId texto o numérico y rechaza lo ilegible` |
| CA-P9 | unit | `test/gmail-avisos.test.ts` | `CA-P9: los avisos de otra cuenta o ilegibles no sincronizan, se confirman y se informan con cantidad y código` |
| CA-P10 | unit | `test/gmail-avisos.test.ts` | `CA-P10: sin avisos sincroniza cada intervalo contado desde el fin de la última sincronización y un pull vacío espera 1 s` |
| CA-P10 | unit | `test/gmail-avisos.test.ts` | `CA-P10: topeDePull acota el pull entre 1 s y 30 s y un pull vencido por tiempo cuenta como vacío` |
| CA-P10 | E2E en proceso | `test/recibir-avisos.test.ts` | `CA-P10: el respaldo corre cada --intervalo (60 por defecto) sin avisos y --intervalo lo cambia` |
| CA-P11 | unit | `test/gmail-avisos.test.ts` | `CA-P11: un error transitorio de pull o de ack se informa y sigue; uno no transitorio corta` |
| CA-P11 | unit | `test/gmail-avisos.test.ts` | `CA-P11: con Pub/Sub caído de forma sostenida el respaldo corre en cada intervalo` |
| CA-P11 | E2E en proceso | `test/recibir-avisos.test.ts` | `CA-P11: un error no transitorio de Pub/Sub sale con 1 con su mensaje cerrado` |
| CA-P12 | unit | `test/gmail-avisos.test.ts` | `CA-P12: la señal corta el ciclo en el pull, durante la sincronización, en el watch y en las pausas sin confirmar` |
| CA-P12 | E2E en proceso | `test/recibir-avisos.test.ts` | `CA-P12: una señal en modo continuo cierra la base, imprime CORTE y sale con 0` |
| CA-P13 | unit | `test/gmail-avisos.test.ts` | `CA-P13: leerConfigAvisos devuelve null sin variables, la config con las tres y lanza nombrando las que faltan o las inválidas` |
| CA-P13 | E2E en proceso | `test/recibir-avisos.test.ts` | `CA-P13: con variables GMAIL_PUBSUB_* incompletas o inválidas sale con 1 antes de abrir la base; con --una-vez no se leen` |
| CA-P14 | E2E en proceso | `test/recibir-avisos.test.ts` | `CA-P14: sin variables GMAIL_PUBSUB_* o con --una-vez recibir no usa avisos ni watch` |
| CA-P14 | existentes | `test/recibir.test.ts` | `CA-G21` a `CA-G26` (sin cambios) |
| CA-P15 | unit | `test/oauth.test.ts` | `CA-P15: autorizar con los scopes de avisos pide gmail.readonly y pubsub en la URL y acepta exactamente ese conjunto, en cualquier orden` |
| CA-P15 | unit | `test/oauth.test.ts` | `CA-P15: con los scopes de avisos, un acceso sin pubsub, con un scope de más, solo gmail o sin scope da scope_distinto; sin scopes sigue exigiendo solo gmail.readonly` |
| CA-P15 | E2E en proceso | `test/autorizar-gmail.test.ts` | `CA-P15: --con-avisos guarda los mismos tres campos con 0600 y un acceso parcial no guarda nada` |
| CA-P15 | E2E en proceso | `test/recibir-avisos.test.ts` | `CA-P15: recibir usa las credenciales de Gmail del archivo también para Pub/Sub, con un token propio y scope acotado` |
| CA-P15 | E2E en proceso | `test/recibir-avisos.test.ts` | `CA-P15: un refresh token sin scope pubsub hace salir a recibir con 1 y la instrucción de reautorizar, después del watch y de la sincronización inicial y sin confirmar` |
| CA-P16 | estático | `test/privacidad.test.ts` | `CA-P16: gmail-avisos.ts, pubsub-http.ts y recibir.ts no abren listeners, no importan módulos de servidor ni oauth.ts` |
| CA-P17 | unit | `test/pubsub-http.test.ts` | `CA-P17: pull y ack arman los pedidos REST, escapan los nombres y reusan el token hasta 60 s antes de vencer` |
| CA-P17 | unit | `test/pubsub-http.test.ts` | `CA-P17: el token se pide con grant_type=refresh_token, las credenciales de Gmail y scope pubsub, sin JWT` |
| CA-P17 | unit | `test/pubsub-http.test.ts` | `CA-P17: pull devuelve [] con {} y solo ackId y data; ack sin ids no hace pedidos` |
| CA-P17 | unit | `test/pubsub-http.test.ts` | `CA-P17: un 401 renueva el token una vez` |
| CA-P18 | unit | `test/pubsub-http.test.ts` | `CA-P18: los errores son códigos de una lista cerrada sin cuerpo, token, secreto ni nombres de recursos` |
| CA-P18 | unit | `test/pubsub-http.test.ts` | `CA-P18: una señal abortada relanza su motivo y no es error de red` |
| CA-P18 | unit | `test/pubsub-http.test.ts` | `CA-P18: un corte de red a mitad del cuerpo de un 2xx es un error de red transitorio en token, pull y ack` (sin cambios) |
| CA-P18 | unit | `test/pubsub-http.test.ts` | `CA-P18: si el tiempo máximo vence mientras se lee el cuerpo de un 2xx es un error de red y no corta el proceso` (sin cambios) |
| CA-P19 | unit | `test/gmail-http.test.ts` | `CA-P19: cuenta() y watch() arman los pedidos, reusan token y reintentos y dan errores de código cerrado` |
| CA-P20 | E2E | `test/privacidad.test.ts` | `CA-P20: la salida y los errores del modo continuo no contienen contenido, direcciones, ackId, nombres de recursos ni credenciales` |
| CA-P21 | estático | `test/privacidad.test.ts` | `CA-P21: los tests de avisos usan solo direcciones @empresa.test, no escriben claves privadas y no usan red` |
| CA-P22 | estático | `test/privacidad.test.ts` | `CA-P22: package.json no suma dependencias y src/ no importa SDK de Google ni @google-cloud` |
| CA-P23 | unit | `test/docs.test.ts` | `CA-P23: el README explica topic, suscripción, permisos, variables y el modo continuo con avisos` |
| CA-P24 | existentes | todos | los 260 tests anteriores a #15 sin cambios, `npm run typecheck` y las verificaciones de abajo |

Detalle de lo que verifica cada test que no es obvio por su nombre (`reloj` = `relojFalso()`, `sus` = `SuscriptorFalso`; `correr` arma un `Continuo` con `sincronizar` espía, `watch` = `BuzonFalso`, `salida`/`error` que juntan líneas):

- **CA-P1 (unit):** `bitacora` compartida entre `sus`, el `sincronizar` espía (anota `sync`), `BuzonFalso` (vía una envoltura que anota `cuenta` y `watch`) y `salida` (anota `salida: …`). Orden: `cuenta`, `watch`, `salida: watch: vigente hasta 2026-12-13T10:00:00.000Z`, `sync`, `pull`. `buzon.watches` es `[TOPIC_PRUEBA]` y la expiración sale de `buzon.expiracion`.
- **CA-P1/CA-P4 (E2E):** la sincronización inicial (sin cursor) guarda `1000` y su línea es `gmail inicial: historyId - -> 1000; 0 leídos (0 procesados, 0 ya procesados, 0 errores), 0 omitidos`; `antesDePull(1)` agrega los 12 mails de `demo()` con `buzon.agregar` y publica un aviso `{ historyId: '1012' }`; `antesDePull(2)` aborta. Verifica: salida contiene `watch: vigente hasta 2026-12-13T10:00:00.000Z`, `avisos: 1 recibidos (historyId máx 1012)` y `gmail incremental: historyId 1000 -> 1012; 12 leídos (12 procesados, 0 ya procesados, 0 errores), 0 omitidos`; `sus.acks` es `[['ack-de-prueba-1']]`; la bitácora (con un store envuelto que anota `guardar` en `procesarNuevos`) tiene `guardar` antes que `ack ack-de-prueba-1`; el resultado de la base es `JSON.stringify(procesarBandeja(correos de la demo))`; código 0 y última línea `CORTE`.
- **CA-P2:** `intervaloMs = 60_000`. `reloj.alEsperar` avanza 23 h 59 min en la espera 1: no hay segundo `watch` (`buzon.watches.length === 1`); avanza 2 min más en la espera 2: el ciclo vuelve a llamar a `watch` antes del siguiente `pull`, imprime una segunda línea `watch: vigente hasta …` y `watches.length === 2`; la cuenta se pide una sola vez (`cuentas === 1`).
- **CA-P3:** (a) `falloWatch = () => new ErrorGmail('permiso', 403)` al arrancar: `assert.rejects` con ese error, `sincronizar` 0 veces, `sus` sin `pull`; (b) `falloWatch = () => new ErrorGmail('red', null)` solo en la primera llamada: `error` = `['Gmail: red; se reintenta en 60 s']`, la sincronización inicial corre, el ciclo sigue y el `watch` se reintenta cuando el reloj pasa 60 s; (c) renovación a las 24 h con error no transitorio (`permiso`): se informa `Gmail: permiso (HTTP 403); se reintenta en 60 s`, no lanza y se reintenta a los 60 s.
- **CA-P4:** un aviso publicado en `antesDePull(1)`; `sincronizar` espía anota `sync` en la bitácora; `bitacora` = `[…, 'pull', 'sync', 'ack ack-de-prueba-1', 'pull']` (la `sync` inicial va antes) y `sus.acks` = `[['ack-de-prueba-1']]`.
- **CA-P5:** (a) `sincronizar` devuelve `false` para el aviso: `sus.acks` vacío, `reloj.esperas` contiene `10000`, `sus.pendientes === 1`; tras `sus.reentregar()` y con `sincronizar` en `true`, se confirma el nuevo `ackId`; (b) `sincronizar` lanza `new Error('fallo de prueba')` en esa corrida: `assert.rejects`, `sus.acks` vacío.
- **CA-P5 (E2E 1):** el `abrirStore` envuelto hace que el primer `procesarNuevos` con mensajes lance `new Error('fallo de prueba')`; código 1, `error` = `['Error inesperado: Error']`, `sus.acks` vacío, el cursor sigue en el valor anterior; segunda `correr` sobre la misma base con `sus.reentregar()`: guarda los mails y confirma.
- **CA-P5 (E2E 2):** `buzon.fallarEn = <un id>` con `buzon.error = () => new ErrorGmail('red', null)`: `error` = `['Gmail: red; se reintenta en 60 s']`, ningún ack, `reloj.esperas` incluye `10000`; en `alEsperar` se hace `buzon.fallarEn = null` y `sus.reentregar()`; la sincronización siguiente guarda y confirma.
- **CA-P6:** con 3 mails agregados (`correo('a')`, `correo('b', '10:05')`, `correo('c', '10:10')`), se publican `{ historyId: '1013' }` dos veces seguidas y luego `{ historyId: '1010' }`; después de confirmados, en otra espera se vuelve a publicar `{ historyId: '1013' }`. `JSON.stringify(leerResultado())` es igual antes y después de los reenvíos, la salida solo tiene una línea de informe de modo `incremental` con 3 procesados, y las otras sincronizaciones no imprimen informe (además de la línea `inicial` de la sincronización de arranque).
- **CA-P7:** 3 avisos con `historyId` 1005, 1009 y 1007 antes del `pull` 1: una sola llamada a `sincronizar` (además de la inicial), salida `avisos: 3 recibidos (historyId máx 1009)`, `sus.acks` = `[['ack-de-prueba-1','ack-de-prueba-2','ack-de-prueba-3']]` y `sus.maximos` empieza con `100`. Con 130 avisos publicados: el primer `pull` entrega 100 y el segundo 30, con una sincronización cada uno.
- **CA-P8:** `sincronizar` espía: sube `enCurso`, registra `maxEnCurso`, hace `await Promise.resolve()` varias veces, publica 2 avisos más (solo en su segunda invocación, la primera disparada por un aviso) y baja `enCurso`. Resultado: `maxEnCurso === 1`; los 2 avisos nuevos no están en el primer `ack`; hay un segundo `ack` con ambos; dos sincronizaciones por avisos en total.
- **CA-P9 (decodificar):** `Buffer.from(JSON.stringify({ emailAddress: 'legales@empresa.test', historyId: '1013' })).toString('base64')` y `'base64url'` dan el mismo `Aviso`; `historyId: 1013` (número) da `'1013'`; ilegibles: `''`, `'!!!no-base64!!!'`, JSON `[]`, `{}`, `{ emailAddress: 'legales@empresa.test' }`, `{ historyId: 'abc', emailAddress: … }`, `historyId: -1`, `historyId: 1.5`, `emailAddress: ''` → `null`.
- **CA-P9 (ciclo):** un pull con `{ historyId: '1013', emailAddress: 'Legales@Empresa.test' }` (propio, sin importar mayúsculas), uno de `sofia.paz@empresa.test`, y uno `{ crudo: '!!!' }`: una sincronización, un `ack` con los 3 `ackId`, salida `avisos: 1 recibidos (historyId máx 1013)`, `avisos: 1 ignorados (otra_cuenta)`, `avisos: 1 ignorados (ilegible)`. Aparte, solo ignorables (y respaldo no vencido): 0 sincronizaciones nuevas, `ack` inmediato, `reloj.esperas` sin pausa de 1 s para ese pull.
- **CA-P10 (intervalo):** `intervaloMs = 60_000`, sin avisos: `reloj.alEsperar` aborta tras 130 esperas. La primera sincronización (la inicial) va en `t0`; la siguiente cuando `reloj.ahora() - t0 >= 60_000`; cada `pull` vacío va seguido de una espera de `1000`. Con `sincronizar` que hace `reloj.avanzar(5000)` (la sync «tarda»), el plazo se cuenta desde su fin: la siguiente sync empieza `≥ 60_000` ms después del fin de la anterior, nunca antes.
- **CA-P10 (tope):** `topeDePull(0) === 1000`, `topeDePull(5000) === 5000`, `topeDePull(60_000) === 30_000`, `topeDePull(-5) === 1000`. Un `sus.fallas.pull` con `new DOMException('tiempo', 'TimeoutError')` (la señal del proceso no abortada) no imprime nada en `error`, no corta y el ciclo espera 1 s y sigue.
- **CA-P10 (E2E):** `correr(['--intervalo', '10'])` sin avisos: `reloj.esperas` son esperas de `1000` y las sincronizaciones ocurren cada ≥ 10 s de reloj; `correr([])` usa 60 s. Cada sincronización sin novedades no imprime nada.
- **CA-P11 (unit):** `sus.fallas.pull = [new ErrorPubSub('red', null)]`: `error` = `['Pub/Sub: red; se reintenta en 10 s']`, espera de `10000`, el ciclo sigue. `sus.fallas.ack = [new ErrorPubSub('cuota_o_servidor', 503)]` tras una sync buena: `error` = `['Pub/Sub: cuota_o_servidor (HTTP 503); los avisos se reentregarán']`, sigue. `new ErrorPubSub('permiso', 403)` en `pull` o `ack`: `assert.rejects` con ese error. Con `antesDePull` lanzando `ErrorPubSub('red', null)` en cada pedido, `intervaloMs = 60_000` y corte a ~600 s de reloj: al menos 10 sincronizaciones (la inicial y una por intervalo) y ningún ack.
- **CA-P11 (E2E):** `crearSuscriptor` real (`crearSuscriptor` de `pubsub-http.ts` con `fetchDePubSub` y `fallas: { pull: [new Response('', { status: 403 })] }`): código 1 y `error` = `['Pub/Sub: permiso (HTTP 403)']`, sin confirmar.
- **CA-P12 (unit):** cuatro casos, cada uno con su señal: (1) `antesDePull(1)` aborta y `pull` lanza `señal.reason`: `correrContinuo` resuelve sin error ni `ack`; (2) `sincronizar` aborta y devuelve `false` con un aviso en la mano: resuelve sin `ack` ni pausa; (3) `falloWatch` hace abortar durante `watch()` al arrancar: resuelve sin sincronizar; (4) `reloj.alEsperar` aborta durante una pausa: `esperar` lanza `señal.reason` y `correrContinuo` resuelve.
- **CA-P12 (E2E):** `ac.abort()` durante `esperar`: código 0, última línea de salida `CORTE`, `aperturas === 1` y `cierres === 1`.
- **CA-P13 (unit):** `{}` y todas vacías (`''`) → `null`; las tres → `{ proyecto: 'proyecto-de-prueba', topic: 'topic-de-prueba', suscripcion: 'suscripcion-de-prueba' }`; solo `GMAIL_PUBSUB_CREDENCIALES` (la variable retirada) → `null`; solo `GMAIL_PUBSUB_TOPIC` → mensaje con `GMAIL_PUBSUB_PROYECTO, GMAIL_PUBSUB_SUSCRIPCION` y `definí las tres o ninguna`; `GMAIL_PUBSUB_TOPIC = 'a/b'` o `'x'.repeat(256)` → `La variable GMAIL_PUBSUB_TOPIC no es un nombre válido de Google Cloud.`, sin el valor. `topicCompleto` da `TOPIC_PRUEBA`.
- **CA-P13 (E2E):** con una sola variable `GMAIL_PUBSUB_TOPIC`: código 1, `error` nombra las otras dos, `aperturas === 0`, `clientes === 0`; con un topic inválido: nombra la variable y no el valor; con `--una-vez` y las variables incompletas: código 0, no se lee ninguna. Con la base mal (`INTAKE_BASE` ausente) y avisos incompletos, gana el mensaje de la base.
- **CA-P14:** sin variables, en bucle con el patrón de `CA-G24` (esperar espía, abort en la 3.ª): `crearSuscriptor` espía con 0 llamadas, `buzon.cuentas === 0`, `buzon.watches` vacío, salida sin `watch:` ni `avisos:`. Lo mismo con `--una-vez` y las tres variables válidas.
- **CA-P15 (oauth, unit):** (a) `autorizar({ …CLIENTE, scopes: SCOPES_AVISOS, fetch: fetchGoogle({ canje: { cuerpo: { access_token, refresh_token, scope: \`${SCOPE_PUBSUB} ${SCOPE}\`, token_type: 'Bearer' } } }) })` devuelve el refresh token; la URL tiene `scope === \`${SCOPE} ${SCOPE_PUBSUB}\``; `SCOPE_PUBSUB === 'https://www.googleapis.com/auth/pubsub'`; con un `scope` otorgado con repetidos y otro orden también acepta. (b) con `scopes: SCOPES_AVISOS` falla con `AutorizacionFallida('scope_distinto')` (mensaje `Autorización fallida: scope_distinto`) cuando el canje otorga solo `SCOPE`, solo `SCOPE_PUBSUB`, ambos más `https://www.googleapis.com/auth/gmail.send`, o no trae `scope`; sin `scopes`, la URL pide solo `SCOPE` y otorgar `${SCOPE} ${SCOPE_PUBSUB}` también es `scope_distinto`. Los tests de #14 (CA-G1, CA-G3) no se tocan.
- **CA-P15 (autorizar-gmail, E2E en proceso):** con el `correr` local de `autorizar-gmail.test.ts`, `correr([...CUENTA, '--credenciales', ruta, '--con-avisos'], ENV_CLIENTE, { canje: <otorga ambos scopes> })`: código 0; la URL (`salida[1]`) lleva `scope` con los dos; el archivo es `0600` y contiene exactamente `{ clientId, clientSecret, refreshToken }`; la salida tiene las mismas 3 líneas que CA-G2 (la última, `Autorización guardada en <ruta> (permisos 0600). Ya podés correr npm run recibir.`). Con un canje que otorga solo `gmail.readonly`: código 1, `error` = `['Autorización fallida: scope_distinto']` y el archivo previo (escrito antes con esos tres campos) queda byte a byte igual y sin temporales. `USO` incluye `--con-avisos`; `['--con-avisos', 'x']` → `USO` y código 1.
- **CA-P15 (recibir, credenciales compartidas):** el entorno no tiene `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET` ni `GMAIL_REFRESH_TOKEN` y sí `GMAIL_CREDENCIALES` apuntando a un archivo `0600` en `mkdtemp` con los tres campos de prueba. `crearCliente = crearClienteGmail(cred, { fetch: <fetchDeBuzon envuelto en un fetch local que anota el cuerpo de los POST a `https://oauth2.googleapis.com/token`>, … })` y `crearSuscriptor = crearSuscriptor(config, cred, { fetch: fetchDePubSub(sus), ahora: reloj.ahora, señal })` con las `cred` que `recibir` les pasa. Resultado: dos pedidos de token; el de Gmail con `refresh_token` del archivo y **sin** `scope`; el de Pub/Sub con el mismo `refresh_token`, `client_id`, `client_secret`, `grant_type=refresh_token` y `scope=https://www.googleapis.com/auth/pubsub`; ninguna variable ni archivo propios de Pub/Sub; código 0 al cortar.
- **CA-P15 (recibir, sin scope):** `crearSuscriptor` real sobre `fetchDePubSub` con `fallas: { token: [new Response(JSON.stringify({ error: 'invalid_scope', error_description: 'texto sensible' }), { status: 400 })] }`: código 1; `error` = `['Pub/Sub: scope_faltante (HTTP 400): volvé a correr npm run autorizar-gmail con --con-avisos']`; `buzon.watches` = `[TOPIC_PRUEBA]` y la sincronización inicial corrió (hay una llamada a `historyIdActual`); `sus.acks` vacío; `aperturas === 1` y `cierres === 1`; ni la salida ni los errores contienen `texto sensible`.
- **CA-P16:** los tres archivos no contienen `/from 'node:(http|https|http2|net|tls|dgram)'/` ni `/\.listen\(/` ni `/from '[^']*oauth\.ts'/`, y `pubsub-http.ts` contiene `pubsub.googleapis.com`.
- **CA-P17:** `fetchDePubSub(sus)` sobre `SuscriptorFalso`; `ahora` del reloj falso; `crearSuscriptor(config, CRED_PRUEBA, …)`. Pedidos: el token (`pedidos[0]`) es `POST https://oauth2.googleapis.com/token` con el formulario exacto `client_id`, `client_secret`, `refresh_token`, `grant_type=refresh_token` y `scope=https://www.googleapis.com/auth/pubsub` (sin `assertion`, sin JWT: el cuerpo no tiene otras claves); `pull` es `POST https://pubsub.googleapis.com/v1/projects/proyecto-de-prueba/subscriptions/suscripcion-de-prueba:pull` con cuerpo `{ maxMessages: 100 }` y `authorization: Bearer acceso-pubsub-de-prueba-no-real`; `ack` es `…:acknowledge` con `{ ackIds: [...] }`; un solo pedido de token para pull + ack; con `ahora` avanzado 3600 s se pide otro; los nombres `a/b?c` y `a b` van escapados (con `config` armada a mano). **Vacío y mapeo:** `{}` → `[]`; un mensaje con `messageId`, `publishTime` y `attributes` devuelve exactamente `{ ackId, data }`; un `receivedMessage` sin `ackId` se descarta; `ack([])` no hace pedidos. **401:** el primer `:pull` responde 401 (vía `fallas.pull`) y el segundo 200: dos pedidos de token en total y el `pull` devuelve lo esperado; dos 401 seguidos → `Pub/Sub: no_autorizado (HTTP 401)`.
- **CA-P18:** una fila por cada fila de la tabla de CA-P18, con `fallas.pull`, `fallas.ack` y `fallas.token`: `fetch` que lanza → `Pub/Sub: red`; 429, 500, 502, 503, 504 → `Pub/Sub: cuota_o_servidor (HTTP n)` y `transitorio === true`; 403 → `permiso`; 404 → `no_existe`; 409 y 200 con cuerpo no JSON → `http`; token 400 o 401 con `{ error: 'invalid_scope' }` o `{ error: 'invalid_grant' }` → `scope_faltante` (mensaje con `(HTTP 400)` y `volvé a correr npm run autorizar-gmail con --con-avisos`, `transitorio === false`), token 400 o 401 con `{ error: 'invalid_client' }`, otro JSON o un cuerpo que no es JSON → `credencial_invalida`, token 200 con `scope` sin pubsub (solo `gmail.readonly`) → `scope_faltante` sin estado (`Pub/Sub: scope_faltante: volvé a correr …`), token 200 con `scope` que incluye pubsub → funciona, token 403 → `no_autorizado`, token 200 sin `access_token` → `no_autorizado`, token 429/503 → `cuota_o_servidor`. Los cuerpos de error traen una dirección, `Asunto: NDA con Acme Logística S.A.`, el access token, el refresh token y el client secret de prueba, el nombre del proyecto y un reason inventado (`motivoRaro`); ni `message` ni `stack` los contienen y no hay `cause`. **Señal:** con `AbortSignal.abort()` (motivo `AbortError`) pasado a `pull`, el `fetch` falso rechaza con el motivo de la señal: el error que sale es ese motivo (`name === 'AbortError'`), no un `ErrorPubSub`; con `AbortSignal.abort(new DOMException('tiempo', 'TimeoutError'))` sale ese `TimeoutError`; con la señal del proceso abortada sale su motivo; con un `fetch` que lanza `TypeError` sin señales abortadas sale `Pub/Sub: red`; con `tiempoMaximo` de 20 ms y un `fetch` que no responde hasta que se aborta su señal sale `Pub/Sub: red`, sin abortar la señal del proceso.
- **CA-P19:** con `fetchDeBuzon` y un `BuzonFalso` (o un `fetch` falso propio): `cuenta()` → `'legales@empresa.test'`; `watch(TOPIC_PRUEBA)` → `{ expiracion: 1797156000000 }` y `buzon.watches` = `[TOPIC_PRUEBA]`; el `fetch` ve `POST …/users/me/watch` con `content-type: application/json` y cuerpo `{ topicName: TOPIC_PRUEBA, labelIds: ['INBOX'], labelFilterBehavior: 'INCLUDE' }`, `authorization: Bearer acceso-de-prueba-no-real`, y el token se reusa entre `cuenta()` y `watch()` (un solo pedido de token). Reintentos: 503 → 200 espera `[1000]` (con `azar: () => 0`); 403 con reason de tasa se reintenta; 403 `permiso` → `Gmail: permiso (HTTP 403)` sin reintento; 401 renueva el token una vez; 400 → `Gmail: http (HTTP 400)`; respuesta 200 sin `expiration` o con `expiration: 'x'` → `Gmail: http (HTTP 200)`; `cuenta()` con 200 sin `emailAddress` → `Gmail: http (HTTP 200)`. Los tests de #14 de los otros cuatro métodos siguen en verde.
- **CA-P20:** (se arma como CA-G28) `recibir([ '--intervalo', '10' ], …)` con `env = { INTAKE_BASE, GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN, GMAIL_PUBSUB_PROYECTO, GMAIL_PUBSUB_TOPIC, GMAIL_PUBSUB_SUSCRIPCION }`. `crearCliente = (cred, señal) => crearClienteGmail(cred, { fetch: fetchDeBuzon(buzon, { snippet }), esperar: async () => {}, señal })`; `crearSuscriptor = (config, cred, señal) => crearSuscriptor(config, cred, { fetch: fetchDePubSub(sus, { fallas: […] }), ahora: reloj.ahora, señal })`. Guion: la sincronización inicial no tiene mails; `antesDePull(1)` agrega los 12 de `demo()` más uno ilegible, publica un aviso propio, uno de `sofia.paz@empresa.test` y uno `{ crudo: '!!!' }`, y agrega a `fallas.pull` (el objeto que se pasó a `fetchDePubSub`) una `Response` 500 con cuerpo `{"error":{"message":"<línea de m01> sofia.paz@empresa.test"}}`. El primer `:pull` entrega los 3 avisos, se sincroniza y se confirma. El segundo `:pull` recibe el 500 (no llega al suscriptor, no cuenta para `n`): el ciclo informa y espera 10 s. El tercer `:pull` es la llamada 2 de `SuscriptorFalso.pull`, donde `antesDePull(2)` aborta. Se juntan todas las líneas de `salida` y `error`. Listas: `cadenasSensibles(correos, resultado)` más las líneas del ilegible, el snippet, las dos direcciones, `ack-de-prueba-`, `id-mensaje-de-prueba`, `proyecto-de-prueba`, `topic-de-prueba`, `suscripcion-de-prueba`, los valores de prueba de Gmail y de Pub/Sub (ninguno debe aparecer). Líneas esperadas: ver CA-P20. Código 0.
- **CA-P21:** (a) en `test/gmail-avisos.test.ts`, `pubsub-http.test.ts`, `recibir-avisos.test.ts` y `suscriptor-falso.ts` toda dirección que matchea `/[\w.+-]+@[\w-]+(\.[\w-]+)+/g` termina (en minúsculas) en `@empresa.test`; (b) ningún `.ts` de `src/` ni de `test/` contiene `PRIVATE KEY-----` (el test arma la cadena como `['PRIVATE', 'KEY-----'].join(' ')` para no encontrarse a sí mismo); (c) esos cuatro archivos no importan `node:http`, `node:https`, `node:net` y no llaman a `fetch(` global (regex `(^|[^\w.])fetch\(`); (d) `recibir-avisos.test.ts` contiene `demo(` y `buzon-falso.ts`.
- **CA-P22:** igual que `CA-G33` sin editarlo: `Object.keys(dependencies)` es `['postal-mime']`; `scripts` tiene `recibir` y `autorizar-gmail` con los valores de #14; ningún `src/**/*.ts` matchea `/['"](googleapis|google-auth-library|@google-cloud\/[^'"]*)(\/[^'"]*)?['"]/`.
- **CA-P23:** el README contiene `Avisos por Pub/Sub`, `GMAIL_PUBSUB_PROYECTO`, `GMAIL_PUBSUB_TOPIC`, `GMAIL_PUBSUB_SUSCRIPCION`, `gmail-api-push@system.gserviceaccount.com`, `roles/pubsub.publisher`, `roles/pubsub.subscriber`, `add-iam-policy-binding`, `--con-avisos`, `https://www.googleapis.com/auth/pubsub`, `scope_faltante`, `sin_refresh_token`, `gcloud pubsub topics create`, `gcloud pubsub subscriptions create`, `--ack-deadline=60`, `--expiration-period=never`, `pubsub.googleapis.com`, `users.watch`, `sin endpoint público`, `respaldo`, `chmod 600`, `delegación de dominio`, `watch: vigente hasta`, `avisos:` y `Pub/Sub:`. La línea de `[#15]` en «Pendiente» dice `hecho`. «Estado persistente» ya no contiene `Pub/Sub (#15)`. No contiene `GOCSPX-`, `ya29.`, `googleusercontent`, `PRIVATE KEY`, `GMAIL_PUBSUB_CREDENCIALES` ni `gcloud iam service-accounts`. Los tests existentes `CA-S19` y `CA-G32` siguen pasando (no borrar `INTAKE_BASE`, `infraestructura aprobada`, `0600`, `delegación de dominio`, `Desktop app`, etc.).

Verificación global (delta): `cd intake && npm run typecheck && npm test` (303 − 1 + 4 = **306** tests) y `cd intake && npm start` igual que antes. Además:
- `git diff --exit-code main -- intake/src/cli.ts intake/src/intake.ts intake/src/reporte.ts intake/src/resumen.ts intake/src/tipos.ts intake/src/store.ts intake/src/rutas.ts intake/src/errores.ts intake/src/lectores intake/src/fuentes/gmail.ts intake/src/fuentes/credenciales.ts intake/package.json intake/fixtures intake/test/ayudas.ts intake/test/credenciales.test.ts .github docs .gitignore` (`credenciales.ts` y `credenciales.test.ts` vuelven a ser idénticos a `main`);
- `git diff main -- intake/test/credenciales.test.ts intake/test/gmail-http.test.ts intake/test/oauth.test.ts intake/test/autorizar-gmail.test.ts intake/test/privacidad.test.ts intake/test/docs.test.ts intake/test/buzon-falso.ts | grep '^-[^-]'` vacío (respecto de `main` solo hay agregados);
- `git diff main -- intake/src/fuentes/oauth.ts intake/src/autorizar-gmail.ts` muestra solo el delta de §2.7 y §4.4;
- `git status --porcelain` solo muestra los archivos de §8, y `git status --porcelain --ignored | grep -E '\.(sqlite|db)|gmail.*\.json|pubsub.*\.json'` sale vacío;
- `grep -rn "console\." intake/src/fuentes` sin resultados; `grep -rln "console\." intake/src` da solo `cli.ts`, `recibir.ts` y `autorizar-gmail.ts`;
- `grep -rnE "CuentaDeServicio|createSign|private_key|cuenta-de-servicio|cuentaDePrueba|escribirCuentaDeServicio|GMAIL_PUBSUB_CREDENCIALES" intake/src intake/test` solo puede dar las líneas del test de CA-P13 (variable retirada) y del de CA-P23 (README sin ella).
