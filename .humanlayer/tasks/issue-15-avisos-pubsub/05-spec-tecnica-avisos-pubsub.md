---
task: issue-15-avisos-pubsub
type: spec-tecnica
repo: legales-pedidos
fuentes: 04-spec-funcional-avisos-pubsub.md (CA-P1…CA-P24), 03-design-discussion-avisos-pubsub.md (decisiones 1–20), 02-research-avisos-pubsub.md
---

# Spec técnica: avisos de Gmail por Pub/Sub pull y renovación del watch (#15)

Rutas relativas a `intake/`. Node local 24.23.0 (`engines` pide `>=26` y no cambia). Sin dependencias nuevas (decisión 1). El diseño prototipó la firma RS256 con `node:crypto` y el ciclo secuencial con un suscriptor falso; esta spec es autosuficiente. Base: 260 tests existentes en verde.

Diferencias deliberadas con el diseño (manda la spec):
- `leerCuentaDeServicio(ruta)` recibe la **ruta**, no el `env`: `gmail-avisos.ts` es el único dueño de los nombres `GMAIL_PUBSUB_*` (incluida la de las credenciales) y `credenciales.ts` solo sabe leer archivos protegidos.
- `labelFilterBehavior` va como `'INCLUDE'` (el enum de la API de Gmail va en mayúsculas; el diseño lo escribió en minúscula). Si Google lo rechazara, el arranque falla con `Gmail: http (HTTP 400)`: es un riesgo de despliegue (diseño, decisión 20).
- Los tests de «solo `@empresa.test`» y «sin SDK de Google» de #14 (`CA-G31`, `CA-G33`) **no se editan**: el cambio de alcance que pide el diseño (nuevos archivos, `@google-cloud/*`) se cubre con tests nuevos (`CA-P21`, `CA-P22`). Mismo efecto, y los tests existentes quedan intactos.

## 1. Forma de los datos

El cambio cruza el límite `recibir` ↔ avisos. Estado nuevo persistido: **ninguno**. Estado en memoria de `correrContinuo`: `proximaRenovacion`, `proximoRespaldo`, `cuentaPropia`. El cursor y las tablas siguen siendo de #14/#13.

Dos formas para ese límite (diseño, «Dos formas consideradas»):

- **A (elegida): `gmail-avisos.ts` es dueño del ciclo y recibe `sincronizar(): Promise<boolean>`.** `correrContinuo(c)` decide cuándo sincronizar, cuándo confirmar y cuándo renovar. `recibir` solo le pasa cómo sincronizar e informar (lo que ya sabía hacer) y cómo hablar con Gmail/Pub/Sub.
- **B (descartada): `recibir` conserva el bucle y consulta `avisos.siguiente(): Promise<{ motivo, confirmar() }>`.** Habría dos dueños de «una sola sincronización a la vez» (el bucle y la cola interna) y quien llama tendría que acordarse de llamar `confirmar()` después de guardar y en el orden correcto.

**Motivo:** A deja un solo dueño del ritmo y del `ack`, elimina la concurrencia en vez de protegerla con un candado (el ciclo es secuencial por construcción) y obliga a `recibir` a saber menos (no conoce el protocolo de confirmación). `sincronizar` de `gmail.ts` no cambia.

| Estado | Dueño | Quién lo lee |
|---|---|---|
| Ritmo del ciclo, orden pull → sync → ack, plazos de renovación y respaldo | `fuentes/gmail-avisos.ts` (`correrContinuo`), solo en variables locales | nadie más |
| Cursor `gmail` y tanda | `fuentes/gmail.ts` vía `procesarNuevos` (sin cambios) | `fuentes/gmail.ts` |
| Access token de Pub/Sub | closure de `crearSuscriptor` (`fuentes/pubsub-http.ts`), solo en memoria | nadie más |
| Clave de la cuenta de servicio (archivo, permisos, parseo a `KeyObject`) | `fuentes/credenciales.ts` (`leerCuentaDeServicio`) | `recibir.ts` y `pubsub-http.ts` vía `CuentaDeServicio` |
| Nombres `GMAIL_PUBSUB_*` y su validación | `fuentes/gmail-avisos.ts` (`leerConfigAvisos`) | `recibir.ts` |
| Salida por consola | `recibir.ts` (por `salida` y `error` inyectables, que pasan a `correrContinuo`) | — |

```mermaid
flowchart LR
  R["recibir.ts"] -->|"leerConfigAvisos"| AV["fuentes/gmail-avisos.ts"]
  R -->|"leerCuentaDeServicio"| C["fuentes/credenciales.ts"]
  R -->|"crearCliente (ClienteGmail & ClienteWatch)"| H["fuentes/gmail-http.ts"]
  R -->|"crearSuscriptor"| P["fuentes/pubsub-http.ts"]
  R -->|"correrContinuo({ sincronizar, suscriptor, watch… })"| AV
  AV -->|"watch.cuenta / watch.watch"| H
  AV -->|"pull / ack"| P
  AV -->|"sincronizar()"| R
  R --> S["fuentes/gmail.ts · sincronizar()"] --> ST[(store.ts)]
  H -->|fetch| G[(Gmail API / oauth2)]
  P -->|fetch| PS[(pubsub.googleapis.com / oauth2)]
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
  proyecto: 'GMAIL_PUBSUB_PROYECTO', topic: 'GMAIL_PUBSUB_TOPIC',
  suscripcion: 'GMAIL_PUBSUB_SUSCRIPCION', credenciales: 'GMAIL_PUBSUB_CREDENCIALES',
} as const;

export class ConfigAvisosInvalida extends Error { override name = 'ConfigAvisosInvalida'; }
export interface ConfigAvisos { proyecto: string; topic: string; suscripcion: string; credenciales: string }  // credenciales = ruta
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

### 2.2 `src/fuentes/pubsub-http.ts` (nuevo)

```ts
import type { ConfigAvisos, MensajePubSub, Suscriptor } from './gmail-avisos.ts';
import type { CuentaDeServicio } from './credenciales.ts';

export const TIEMPO_MAXIMO_MS = 45_000;                 // por pedido (mayor que TOPE_PULL_MS)
export type CodigoErrorPubSub =
  | 'red' | 'cuota_o_servidor'                          // transitorios
  | 'no_autorizado' | 'credencial_invalida' | 'permiso' | 'no_existe' | 'http';
export class ErrorPubSub extends Error {
  override name = 'ErrorPubSub';
  codigo: CodigoErrorPubSub;
  estado: number | null;
  transitorio: boolean;                                 // codigo === 'red' || codigo === 'cuota_o_servidor'
  constructor(codigo: CodigoErrorPubSub, estado: number | null);   // message = `Pub/Sub: ${codigo}` + (estado === null ? '' : ` (HTTP ${estado})`)
}
export interface DependenciasPubSub {
  fetch?: typeof fetch;            // por defecto globalThis.fetch
  ahora?: () => number;            // epoch ms; por defecto Date.now (iat/exp del JWT y vencimiento del token)
  señal?: AbortSignal;             // señal del proceso
  tiempoMaximo?: number;           // ms por pedido; por defecto TIEMPO_MAXIMO_MS
}
export function crearSuscriptor(config: ConfigAvisos, cuenta: CuentaDeServicio, deps?: DependenciasPubSub): Suscriptor;
```
No se asigna `cause`. Sin reintentos internos.

### 2.3 `src/fuentes/gmail-http.ts` (cambia)

```ts
import type { ClienteWatch } from './gmail-avisos.ts';
export function crearClienteGmail(cred: Credenciales, deps?: DependenciasHttp): ClienteGmail & ClienteWatch;
```
Todo lo demás (`ErrorGmail`, `DependenciasHttp`, constantes, el resto de métodos) queda igual. La función local `get(ruta, params)` se generaliza a un pedido autenticado que acepta método y cuerpo JSON (§4.3); los cinco métodos existentes siguen llamando con `GET`.

### 2.4 `src/fuentes/credenciales.ts` (cambia)

```ts
import type { KeyObject } from 'node:crypto';
export interface CuentaDeServicio { email: string; clave: KeyObject }   // clave RSA privada ya parseada
export function leerCuentaDeServicio(ruta: string): CuentaDeServicio;    // lanza CredencialesInvalidas
```
Refactor interno sin cambiar un solo mensaje de #14: `leerArchivo(ruta, opcional)` se parte en `leerJson(ruta, { opcional, rotulo, forma, valido })` (pasos 1 a 7 de #14 §4.3) y `leerArchivo` lo llama con `rotulo: 'credenciales'`, `forma: 'clientId, clientSecret y refreshToken'` y el chequeo de tipos de los tres campos como `valido`. Los mensajes se arman como `El archivo de ${rotulo} ${ruta} …` (con `rotulo: 'credenciales'` dan exactamente los de hoy). Ver §4.4.

### 2.5 `src/recibir.ts` (cambia)

```ts
export interface DependenciasRecibir {
  env: NodeJS.ProcessEnv;
  salida: (texto: string) => void;
  error: (texto: string) => void;
  crearCliente: (cred: Credenciales, señal: AbortSignal) => ClienteGmail & ClienteWatch;   // cambia el tipo de retorno
  crearSuscriptor: (config: ConfigAvisos, cuenta: CuentaDeServicio, señal: AbortSignal) => Suscriptor;   // nuevo
  ahora: () => number;                                                                     // nuevo
  esperar: (ms: number, señal: AbortSignal) => Promise<void>;
  señal: AbortSignal;
  abrirStore: (ruta: string) => Store;
}
```
Valores por defecto nuevos: `crearSuscriptor = (config, cuenta, señal) => crearSuscriptorHttp(config, cuenta, { señal })` (import `crearSuscriptor as crearSuscriptorHttp` de `pubsub-http.ts`) y `ahora = () => Date.now()`. `USO`, `CORTE`, `ArgumentosRecibir`, `leerArgumentos` y `lineaInforme` no cambian. `mensajeDeError` suma `ConfigAvisosInvalida` y `ErrorPubSub` a las clases cuyo `message` se muestra tal cual.

### 2.6 `package.json`

Sin cambios.

## 3. Datos y migraciones

- **No hay tablas ni migraciones.** La expiración del watch vive en memoria y en la línea de log. El cursor sigue siendo la fila `cursores('gmail', …)` de #13.
- **Rollback compatible.** Volver al código de #14 no deja nada que no entienda. Mientras tanto, Gmail sigue publicando en el topic hasta que el watch vence (7 días) y los avisos quedan retenidos en la suscripción (7 días por defecto; con `--expiration-period=never` la suscripción no expira): el código anterior no los lee y el respaldo periódico de #14 cubre la demora.
- **Reentrega inocua.** Cualquier aviso reentregado (corte, error transitorio, plazo vencido) solo causa una sincronización que no encuentra nada nuevo.

## 4. Algoritmos

### 4.1 `leerConfigAvisos`, `decodificarAviso`, `topeDePull`

`leerConfigAvisos(env)`:
1. Por cada clave de `VARIABLES_AVISOS`, el valor es `env[nombre]` si es un string no vacío.
2. Si ninguna tiene valor → `null`.
3. Si faltan algunas → `ConfigAvisosInvalida('Faltan variables de los avisos de Gmail (' + faltantes.join(', ') + '): definí las cuatro o ninguna.')`. `faltantes` son nombres de variable, en el orden de `VARIABLES_AVISOS`.
4. Para `proyecto`, `topic` y `suscripcion`: si no cumple `/^[A-Za-z0-9._~+%-]{1,255}$/` → `ConfigAvisosInvalida(\`La variable ${nombre} no es un nombre válido de Google Cloud.\`)` (nunca el valor). Se chequean en ese orden; la primera inválida corta.
5. Devuelve `{ proyecto, topic, suscripcion, credenciales }`. La ruta no se valida acá (lo hace `leerCuentaDeServicio`).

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
    else if (transitorio(e)) { c.error(`${texto(e)}; se reintenta en ${PAUSA_FALLA_MS / 1000} s`); await pausar(PAUSA_FALLA_MS); continue; }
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

### 4.4 `leerCuentaDeServicio(ruta)` y refactor de `credenciales.ts`

`leerJson(ruta, { opcional, rotulo, forma, valido })` ejecuta los pasos 1 a 7 de #14 §4.3 sustituyendo los textos por:
- dentro del repo: `El archivo de ${rotulo} ${ruta} queda dentro del repo; usá una ruta fuera de él.`
- no regular: `El archivo de ${rotulo} ${ruta} no es un archivo regular.`
- permisos: `El archivo de ${rotulo} ${ruta} tiene permisos demasiado abiertos (${modo}); usá chmod 600.`
- no se pudo leer: `No se pudo leer el archivo de ${rotulo} ${ruta}: ${code}`
- JSON inválido, o no es un objeto, o `valido(obj)` es `false`: `El archivo de ${rotulo} ${ruta} no es un JSON válido con ${forma}.`

El paso 7 sigue sin propagar el mensaje de `JSON.parse`. `leerArchivo` (Gmail) = `leerJson(ruta, { opcional, rotulo: 'credenciales', forma: 'clientId, clientSecret y refreshToken', valido: (o) => CLAVES.every((k) => o[k] === undefined || typeof o[k] === 'string') })`. Los textos de `comprobarDestino` no cambian.

`leerCuentaDeServicio(ruta)`:
```ts
const o = leerJson(ruta, { opcional: false, rotulo: 'la cuenta de servicio', forma: 'client_email y private_key (clave RSA)',
  valido: (x) => typeof x.client_email === 'string' && x.client_email !== '' && typeof x.private_key === 'string' && x.private_key !== '' });
if (o === null) throw …;   // no ocurre: opcional es false
let clave: KeyObject;
try { clave = createPrivateKey(o.private_key as string); if (clave.asymmetricKeyType !== 'rsa') throw 0; }
catch { throw new CredencialesInvalidas(`El archivo de la cuenta de servicio ${ruta} no es un JSON válido con client_email y private_key (clave RSA).`); }
return { email: o.client_email as string, clave };
```
El `catch` no propaga el error de OpenSSL (puede traer fragmentos de la clave). Se ignoran `token_uri` y cualquier otro campo.

### 4.5 `crearSuscriptor` (pubsub-http)

Constantes: `API = 'https://pubsub.googleapis.com/v1'`, `URL_TOKEN = 'https://oauth2.googleapis.com/token'`, `SCOPE = 'https://www.googleapis.com/auth/pubsub'`. `base = \`${API}/projects/${encodeURIComponent(proyecto)}/subscriptions/${encodeURIComponent(suscripcion)}\``.

**Token** (en el closure: `acceso: string | null`, `venceEn: number`):
1. `iat = Math.floor(ahora() / 1000)`. `cabecera = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))`. `claims = b64url(JSON.stringify({ iss: cuenta.email, scope: SCOPE, aud: URL_TOKEN, iat, exp: iat + 3600 }))`. `firma = createSign('RSA-SHA256').update(\`${cabecera}.${claims}\`).sign(cuenta.clave).toString('base64url')`. `assertion = \`${cabecera}.${claims}.${firma}\``. `b64url(s) = Buffer.from(s).toString('base64url')`.
2. `POST URL_TOKEN` con `URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion })`. El endpoint es constante: no se usa `token_uri` del archivo.
3. Respuesta: `fetch` lanza → `red`; 429, 500, 502, 503, 504 → `cuota_o_servidor`; 400 o 401 → `credencial_invalida`; otro no-2xx → `no_autorizado`; 2xx sin `access_token` string no vacío → `no_autorizado`.
4. `venceEn = ahora() + (Number(expires_in) || 3600) * 1000 - 60_000`. El token se reusa mientras `ahora() < venceEn`.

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
const servicio = avisos === null ? null : leerCuentaDeServicio(avisos.credenciales);   // 4 (nuevo)
store = d.abrirStore(ruta);                                                // 5: una vez por proceso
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
if (avisos !== null && servicio !== null) {                                // modo continuo con avisos
  await correrContinuo({
    topic: topicCompleto(avisos), intervaloMs: args.intervalo * 1000,
    suscriptor: d.crearSuscriptor(avisos, servicio, d.señal), watch: cliente,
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
(`store` ya no es `undefined` al definir `vuelta`; usar una constante local tras `abrirStore`.) `reporteDe`, `corte`, `finally { store?.cerrar() }` y el `catch` externo (`d.error(mensajeDeError(e))`, `return 1`) no cambian. Con `--una-vez` o sin variables `GMAIL_PUBSUB_*` ni `crearSuscriptor` ni `ahora` se invocan, y el cliente no recibe `cuenta()` ni `watch()`. En modo continuo, `--importar` se aplica a la sincronización inicial (la primera exitosa), igual que hoy a la primera vuelta.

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

Mensajes cerrados nuevos: `Faltan variables de los avisos de Gmail (…): definí las cuatro o ninguna.`, `La variable <NOMBRE> no es un nombre válido de Google Cloud.`, `El archivo de la cuenta de servicio <ruta> …` (§4.4) y `Pub/Sub: <código>[ (HTTP <n>)]`. Nunca llevan valores, direcciones, `ackId`, nombres de recursos ni fragmentos de archivos.

## 6. Seguridad y privacidad

- **Mínimo privilegio.** La cuenta de servicio solo recibe `roles/pubsub.subscriber` sobre la suscripción; no tiene acceso al buzón. El refresh token de `legales@` (único scope `gmail.readonly`, sin cambios en `oauth.ts`) se usa solo para `users.getProfile` y `users.watch`, que `gmail.readonly` permite. Ningún cambio de scope ni de permisos de Gmail.
- **Clave privada.** Vive en un archivo `0600` fuera del repo (mismas comprobaciones que el de credenciales, incluido enlace simbólico). Se parsea una vez a `KeyObject`; el PEM no se guarda ni se imprime ni va en un error. Ningún test escribe una clave en el repo: se genera con `generateKeyPairSync`.
- **Token de Pub/Sub** solo en memoria, en el closure. El JWT no se loguea. El endpoint de token es constante (no se usa `token_uri` del archivo).
- **Nombres de recursos** validados con `/^[A-Za-z0-9._~+%-]{1,255}$/` y con `encodeURIComponent` al armar la URL; no se imprimen.
- **Sin superficie de entrada.** Conexiones solo salientes. Un aviso es un dato no confiable: se decodifica con parseo defensivo, no se evalúa y su `historyId` solo se usa como dígitos en un log. Un aviso falso no puede hacer más que causar una sincronización inocua.
- **Sin contenido a Pub/Sub.** Solo se envían `maxMessages` y `ackIds`.
- **Logs:** solo `historyId`, cantidades, vencimiento y códigos (§5). El caso nuevo de `test/privacidad.test.ts` (CA-P20) lo comprueba de punta a punta con los clientes HTTP reales sobre `fetch` falsos.
- **Reentrega at-least-once:** Pub/Sub puede entregar de nuevo o fuera de orden; no se asume orden ni unicidad. La deduplicación por id de mensaje es de #14.

## 7. Sección del README

Dentro de «Recepción desde Gmail (`legales@`)», entre «Correr» y «Códigos de salida y errores», nueva subsección **`### Avisos por Pub/Sub (modo continuo)`**:

1. **Qué hace.** Pull por conexión saliente (sin endpoint público), `users.watch` al arrancar y cada 24 h, una sincronización por ráfaga de avisos, `ack` después de guardar, respaldo cada `--intervalo`. Sin variables o con `--una-vez` no cambia nada.
2. **Qué pedirle a IT** (una vez, en el proyecto de Google Cloud del Workspace), con comandos de ejemplo con `<proyecto>`, `<topic>`, `<suscripcion>`:
   - `gcloud pubsub topics create <topic>`;
   - `gcloud pubsub topics add-iam-policy-binding <topic> --member=serviceAccount:gmail-api-push@system.gserviceaccount.com --role=roles/pubsub.publisher`;
   - `gcloud pubsub subscriptions create <suscripcion> --topic=<topic> --ack-deadline=60 --expiration-period=never` (retención por defecto de 7 días);
   - una cuenta de servicio con clave JSON (`gcloud iam service-accounts create …`, `gcloud iam service-accounts keys create /srv/intake/pubsub.json --iam-account=…`) y `gcloud pubsub subscriptions add-iam-policy-binding <suscripcion> --member=serviceAccount:<cuenta> --role=roles/pubsub.subscriber`;
   - aclarar que la cuenta de servicio no tiene acceso al buzón y que la política de la organización tiene que permitir crear claves.
3. **Variables.** Tabla de `GMAIL_PUBSUB_PROYECTO`, `GMAIL_PUBSUB_TOPIC`, `GMAIL_PUBSUB_SUSCRIPCION` (nombres cortos) y `GMAIL_PUBSUB_CREDENCIALES` (ruta del JSON; fuera del repo, `chmod 600`, es un secreto). Todas o ninguna.
4. **Correr.** `npm run recibir -- --intervalo 60`. Ejemplo de salida: `watch: vigente hasta 2026-12-13T10:00:00.000Z`, `avisos: 1 recibidos (historyId máx 1013)` y la línea de informe de #14. `--intervalo` es el intervalo del respaldo (y del reintento de watch). Cómo se corta (`Ctrl+C`/`SIGTERM`, sin `users.stop`).
5. **Errores y códigos nuevos.** Tabla de §5 y de los códigos `Pub/Sub: red | cuota_o_servidor` (transitorios) y `no_autorizado | credencial_invalida | permiso | no_existe | http`; qué hacer con cada uno (por ejemplo `permiso` → revisar `roles/pubsub.subscriber`; `no_existe` → nombres de suscripción; `Gmail: permiso` o `http` al arrancar → permiso de publicación sobre el topic).
6. **Privacidad y red.** Ahora también habla con `pubsub.googleapis.com`; solo envía ids de confirmación; los logs no llevan direcciones ni nombres de recursos.
7. **Límites.** Un solo proceso `recibir` por base; si la sincronización tarda más que `--ack-deadline` hay una sincronización extra inocua; los avisos pueden demorarse o perderse (por eso el respaldo).

Además:
- reemplazar «solo habla con Google (`gmail.googleapis.com` y `oauth2.googleapis.com`)» por una frase que sume `pubsub.googleapis.com` cuando se usan los avisos;
- en «Qué pedirle a IT», reemplazar «nada de cuenta de servicio ni delegación de dominio: …» por una frase que conserve «delegación de dominio» y aclare que la única cuenta de servicio es la de Pub/Sub (opcional, ver «Avisos por Pub/Sub»);
- en «Estado persistente (para conectores)», quitar «Pub/Sub (#15)» de la lista de «Quedan afuera»;
- en «Códigos de salida y errores», agregar a la tabla las filas del modo continuo (o referirse a la subsección);
- en «Pendiente», marcar #15 como hecho (la línea que contiene `[#15]` debe incluir `hecho`).
Sin valores de credenciales ni claves, ni siquiera de ejemplo con forma real: nada de `GOCSPX-`, `ya29.`, `.apps.googleusercontent.com`, ni `BEGIN PRIVATE KEY`.

## 8. Archivos

| Archivo | Cambio |
|---|---|
| `src/fuentes/gmail-avisos.ts` | crear (§2.1, §4.1, §4.2) |
| `src/fuentes/pubsub-http.ts` | crear (§2.2, §4.5) |
| `src/fuentes/gmail-http.ts` | `cuenta()`, `watch()`, tipo de retorno, pedido autenticado con método (§2.3, §4.3) |
| `src/fuentes/credenciales.ts` | `CuentaDeServicio`, `leerCuentaDeServicio`, refactor `leerJson` (§2.4, §4.4) |
| `src/recibir.ts` | modo continuo con avisos (§2.5, §4.6) |
| `README.md` | §7 |
| `test/gmail-avisos.test.ts`, `test/pubsub-http.test.ts`, `test/recibir-avisos.test.ts` | crear |
| `test/suscriptor-falso.ts`, `test/cuenta-de-servicio.ts` | crear (§9) |
| `test/buzon-falso.ts` | agregar a `BuzonFalso` `cuenta()`, `watch()` y su estado, y a `fetchDeBuzon` la ruta `POST …/watch` (§9.2); sin tocar nada existente |
| `test/credenciales.test.ts`, `test/gmail-http.test.ts`, `test/privacidad.test.ts`, `test/docs.test.ts` | solo agregar tests (no se modifican los existentes) |

No se tocan `src/cli.ts`, `src/intake.ts`, `src/reporte.ts`, `src/resumen.ts`, `src/tipos.ts`, `src/store.ts`, `src/rutas.ts`, `src/errores.ts`, `src/lectores/`, `src/fuentes/gmail.ts`, `src/fuentes/oauth.ts`, `src/autorizar-gmail.ts`, `test/ayudas.ts`, `package.json`, `fixtures/`, `.gitignore`, `.github/workflows/` ni `docs/`.

## 9. Restricciones de tests

- `node:test` + `node:assert/strict`. Bases y archivos en `mkdtemp(join(tmpdir(), 'avisos-'))`, borrados en `finally`. Cada test cierra sus stores.
- **Sin red ni sueño.** El cliente de Gmail y el de Pub/Sub siempre reciben un `fetch` falso, o `recibir` recibe `crearCliente` (`BuzonFalso`) y `crearSuscriptor` (`SuscriptorFalso`). `esperar` y `ahora` son los del reloj falso (§9.1): el tiempo avanza a mano y ningún test duerme. El único temporizador real es el `AbortSignal.timeout(topeDePull(…))` de `correrContinuo` (≥ 1 s, sin referencia viva): los fakes responden al instante, así que nunca vence. Un test no puede depender de que venza.
- **Fin del ciclo.** Todo test de `correrContinuo` o de `recibir` en modo continuo corta abortando un `AbortController` desde un gancho (`antesDePull`, `alEsperar`, la propia `sincronizar`). El reloj falso lanza `Error('bucle sin fin')` si se llama a `esperar` más de 2000 veces.
- **Datos.** Direcciones solo `@empresa.test` (buzón `legales@empresa.test`, otra cuenta `sofia.paz@empresa.test`, servicio `cuenta-avisos@empresa.test`). Los mails de `BuzonFalso` salen de `demo()` (los 12 `.eml` de `fixtures/bandeja-demo/correo/`) o de `correo(id)`. Constantes de prueba: proyecto `proyecto-de-prueba`, topic `topic-de-prueba`, suscripción `suscripcion-de-prueba`, access token de Pub/Sub `acceso-pubsub-de-prueba-no-real`, `ackId` `ack-de-prueba-<n>`, `messageId` `id-mensaje-de-prueba`. Las credenciales de Gmail de #14 se reusan de `recibir.test.ts`.
- **Claves.** Se generan con `generateKeyPairSync('rsa', { modulusLength: 2048 })` una vez por proceso de test (memoizado en `cuenta-de-servicio.ts`). Ningún archivo del repo contiene un PEM (CA-P21).
- **Spawn.** No hay tests con `spawnSync` nuevos: todo corre en proceso. Si algún test los usara, valdría la regla de #14 (`envSinGmail()`).
- Los archivos de la cuenta de servicio de prueba se escriben con `writeFileSync(ruta, json, { mode: 0o600 })`, y los de permisos abiertos con `chmodSync(ruta, 0o644)`.
- Igualdad de resultados con `assert.equal(JSON.stringify(a), JSON.stringify(b))`.

### 9.1 `test/suscriptor-falso.ts` y `test/cuenta-de-servicio.ts` (nuevos)

```ts
// suscriptor-falso.ts
export const CONFIG_PRUEBA = { proyecto: 'proyecto-de-prueba', topic: 'topic-de-prueba', suscripcion: 'suscripcion-de-prueba' };
export const TOPIC_PRUEBA = 'projects/proyecto-de-prueba/topics/topic-de-prueba';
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
// fetchDePubSub: POST https://oauth2.googleapis.com/token -> { access_token: 'acceso-pubsub-de-prueba-no-real', expires_in: 3599, token_type: 'Bearer' };
//   POST …/projects/proyecto-de-prueba/subscriptions/suscripcion-de-prueba:pull -> s.pull(max, init.signal) -> {} o { receivedMessages: [{ ackId, message: { data, messageId: 'id-mensaje-de-prueba', publishTime } }] };
//   :acknowledge -> s.ack(ackIds) -> {}. Mientras queden elementos en `fallas.<token|pull|ack>`, el pedido correspondiente devuelve el primero (un `Error` se lanza, una `Response` se devuelve)
//   sin llegar al suscriptor. El test puede agregar elementos a esos arreglos más tarde (por ejemplo desde `antesDePull`). Otra URL lanza Error('URL no prevista').

// cuenta-de-servicio.ts
export const EMAIL_SERVICIO = 'cuenta-avisos@empresa.test';
export interface CuentaDePrueba { cuenta: CuentaDeServicio; publica: KeyObject; json: Record<string, unknown> }
export function cuentaDePrueba(): CuentaDePrueba;               // memoizado; json = { type: 'service_account', project_id, client_email: EMAIL_SERVICIO, private_key: <PEM pkcs8 exportado>, token_uri: 'https://ejemplo.empresa.test/token' }
export function escribirCuentaDeServicio(carpeta: string, nombre?: string, cambiar?: (o: Record<string, unknown>) => Record<string, unknown>): string;   // escribe 0600, devuelve la ruta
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
| CA-P11 | E2E en proceso | `test/recibir-avisos.test.ts` | `CA-P11: un error no transitorio de Pub/Sub sale con 1 con su mensaje cerrado` |
| CA-P12 | unit | `test/gmail-avisos.test.ts` | `CA-P12: la señal corta el ciclo en el pull, durante la sincronización, en el watch y en las pausas sin confirmar` |
| CA-P12 | E2E en proceso | `test/recibir-avisos.test.ts` | `CA-P12: una señal en modo continuo cierra la base, imprime CORTE y sale con 0` |
| CA-P13 | unit | `test/gmail-avisos.test.ts` | `CA-P13: leerConfigAvisos devuelve null sin variables, la config con las cuatro y lanza nombrando las que faltan o las inválidas` |
| CA-P13 | E2E en proceso | `test/recibir-avisos.test.ts` | `CA-P13: con variables GMAIL_PUBSUB_* incompletas o inválidas sale con 1 antes de abrir la base; con --una-vez no se leen` |
| CA-P14 | E2E en proceso | `test/recibir-avisos.test.ts` | `CA-P14: sin variables GMAIL_PUBSUB_* o con --una-vez recibir no usa avisos ni watch` |
| CA-P14 | existentes | `test/recibir.test.ts` | `CA-G21` a `CA-G26` (sin cambios) |
| CA-P15 | unit | `test/credenciales.test.ts` | `CA-P15: leerCuentaDeServicio devuelve email y clave de un archivo 0600 fuera del repo y rechaza lo inseguro o roto sin mostrar su contenido` |
| CA-P15 | E2E en proceso | `test/recibir-avisos.test.ts` | `CA-P15: un archivo de cuenta de servicio inseguro hace salir a recibir con 1 antes de abrir la base` |
| CA-P16 | estático | `test/privacidad.test.ts` | `CA-P16: gmail-avisos.ts, pubsub-http.ts y recibir.ts no abren listeners ni importan módulos de servidor` |
| CA-P17 | unit | `test/pubsub-http.test.ts` | `CA-P17: pull y ack arman los pedidos REST, escapan los nombres y reusan el token hasta 60 s antes de vencer` |
| CA-P17 | unit | `test/pubsub-http.test.ts` | `CA-P17: el token se pide con un JWT RS256 firmado con la clave de la cuenta de servicio` |
| CA-P17 | unit | `test/pubsub-http.test.ts` | `CA-P17: pull devuelve [] con {} y solo ackId y data; ack sin ids no hace pedidos` |
| CA-P17 | unit | `test/pubsub-http.test.ts` | `CA-P17: un 401 renueva el token una vez` |
| CA-P18 | unit | `test/pubsub-http.test.ts` | `CA-P18: los errores son códigos de una lista cerrada sin cuerpo, token, clave ni nombres de recursos` |
| CA-P18 | unit | `test/pubsub-http.test.ts` | `CA-P18: una señal abortada relanza su motivo y no es error de red` |
| CA-P19 | unit | `test/gmail-http.test.ts` | `CA-P19: cuenta() y watch() arman los pedidos, reusan token y reintentos y dan errores de código cerrado` |
| CA-P20 | E2E | `test/privacidad.test.ts` | `CA-P20: la salida y los errores del modo continuo no contienen contenido, direcciones, ackId, nombres de recursos ni credenciales` |
| CA-P21 | estático | `test/privacidad.test.ts` | `CA-P21: los tests de avisos usan solo direcciones @empresa.test, no escriben claves privadas y no usan red` |
| CA-P22 | estático | `test/privacidad.test.ts` | `CA-P22: package.json no suma dependencias y src/ no importa SDK de Google ni @google-cloud` |
| CA-P23 | unit | `test/docs.test.ts` | `CA-P23: el README explica topic, suscripción, permisos, variables y el modo continuo con avisos` |
| CA-P24 | existentes | todos | los 260 tests actuales sin cambios, `npm run typecheck` y las verificaciones de abajo |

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
- **CA-P11 (unit):** `sus.fallas.pull = [new ErrorPubSub('red', null)]`: `error` = `['Pub/Sub: red; se reintenta en 10 s']`, espera de `10000`, el ciclo sigue. `sus.fallas.ack = [new ErrorPubSub('cuota_o_servidor', 503)]` tras una sync buena: `error` = `['Pub/Sub: cuota_o_servidor (HTTP 503); los avisos se reentregarán']`, sigue. `new ErrorPubSub('permiso', 403)` en `pull` o `ack`: `assert.rejects` con ese error.
- **CA-P11 (E2E):** `crearSuscriptor` real (`crearSuscriptor` de `pubsub-http.ts` con `fetchDePubSub` y `fallas: { pull: [new Response('', { status: 403 })] }`): código 1 y `error` = `['Pub/Sub: permiso (HTTP 403)']`, sin confirmar.
- **CA-P12 (unit):** cuatro casos, cada uno con su señal: (1) `antesDePull(1)` aborta y `pull` lanza `señal.reason`: `correrContinuo` resuelve sin error ni `ack`; (2) `sincronizar` aborta y devuelve `false` con un aviso en la mano: resuelve sin `ack` ni pausa; (3) `falloWatch` hace abortar durante `watch()` al arrancar: resuelve sin sincronizar; (4) `reloj.alEsperar` aborta durante una pausa: `esperar` lanza `señal.reason` y `correrContinuo` resuelve.
- **CA-P12 (E2E):** `ac.abort()` durante `esperar`: código 0, última línea de salida `CORTE`, `aperturas === 1` y `cierres === 1`.
- **CA-P13 (unit):** `{}` y todas vacías (`''`) → `null`; las cuatro → `{ proyecto: 'proyecto-de-prueba', topic: 'topic-de-prueba', suscripcion: 'suscripcion-de-prueba', credenciales: '/x/pubsub.json' }`; solo `GMAIL_PUBSUB_TOPIC` → mensaje con `GMAIL_PUBSUB_PROYECTO, GMAIL_PUBSUB_SUSCRIPCION, GMAIL_PUBSUB_CREDENCIALES`; `GMAIL_PUBSUB_TOPIC = 'a/b'` o `'x'.repeat(256)` → `La variable GMAIL_PUBSUB_TOPIC no es un nombre válido de Google Cloud.`, sin el valor. `topicCompleto` da `TOPIC_PRUEBA`.
- **CA-P13 (E2E):** con una sola variable `GMAIL_PUBSUB_TOPIC`: código 1, `error` nombra las otras tres, `aperturas === 0`, `clientes === 0`; con un topic inválido: nombra la variable y no el valor; con `--una-vez` y las variables incompletas: código 0, no se lee ninguna. Con la base mal (`INTAKE_BASE` ausente) y avisos incompletos, gana el mensaje de la base.
- **CA-P14:** sin variables, en bucle con el patrón de `CA-G24` (esperar espía, abort en la 3.ª): `crearSuscriptor` espía con 0 llamadas, `buzon.cuentas === 0`, `buzon.watches` vacío, salida sin `watch:` ni `avisos:`. Lo mismo con `--una-vez` y las cuatro variables válidas (archivo de cuenta de servicio real en `mkdtemp`).
- **CA-P15 (unit):** archivo 0600 de `escribirCuentaDeServicio` → `{ email: EMAIL_SERVICIO, clave }` con `clave.asymmetricKeyType === 'rsa'` y que firma/verifica con la pública de `cuentaDePrueba()`; rechaza (con la ruta, sin el PEM ni el email en el mensaje): un archivo dentro del repo (`fileURLToPath(new URL('../pubsub-prueba.json', import.meta.url))`, que no se crea), un enlace simbólico en tmp hacia `intake/package.json`, una carpeta, `chmodSync(…, 0o644)` (mensaje con `0644` y `chmod 600`), un archivo inexistente, texto `{"private_key": "…` roto (el mensaje no contiene el texto), `[]`, un objeto sin `client_email`, uno con `private_key: 'no-es-una-clave'`, y uno con una clave EC (`generateKeyPairSync('ec', …)`).
- **CA-P15 (E2E):** `GMAIL_PUBSUB_CREDENCIALES` apunta a un archivo `0644`: código 1, `error` con `chmod 600`, `aperturas === 0`.
- **CA-P16:** los tres archivos no contienen `/from 'node:(http|https|http2|net|tls|dgram)'/` ni `/\.listen\(/`, y `pubsub-http.ts` contiene `pubsub.googleapis.com`.
- **CA-P17:** `fetchDePubSub(sus)` sobre `SuscriptorFalso`; `ahora` del reloj falso. Pedidos: el token (`pedidos[0]`) es `POST https://oauth2.googleapis.com/token` con `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer`; `pull` es `POST https://pubsub.googleapis.com/v1/projects/proyecto-de-prueba/subscriptions/suscripcion-de-prueba:pull` con cuerpo `{ maxMessages: 100 }` y `authorization: Bearer acceso-pubsub-de-prueba-no-real`; `ack` es `…:acknowledge` con `{ ackIds: [...] }`; un solo pedido de token para pull + ack; con `ahora` avanzado 3600 s se pide otro; los nombres `a/b?c` y `a b` van escapados (con `config` armada a mano). **JWT:** el `assertion` tiene 3 partes; la cabecera decodificada es `{ alg: 'RS256', typ: 'JWT' }`; los claims tienen `iss === EMAIL_SERVICIO`, `scope === 'https://www.googleapis.com/auth/pubsub'`, `aud === 'https://oauth2.googleapis.com/token'`, `exp - iat === 3600` e `iat === floor(reloj.ahora() / 1000)`; `createVerify('RSA-SHA256')` con `publica` valida la firma de `cabecera.claims`. El `token_uri` del archivo no se usa (todos los pedidos de token van a `oauth2.googleapis.com`). **Vacío y mapeo:** `{}` → `[]`; un mensaje con `messageId`, `publishTime` y `attributes` devuelve exactamente `{ ackId, data }`; un `receivedMessage` sin `ackId` se descarta; `ack([])` no hace pedidos. **401:** el primer `:pull` responde 401 (vía `fallas.pull`) y el segundo 200: dos pedidos de token en total y el `pull` devuelve lo esperado; dos 401 seguidos → `Pub/Sub: no_autorizado (HTTP 401)`.
- **CA-P18:** una fila por cada fila de la tabla de CA-P18, con `fallas.pull`, `fallas.ack` y `fallas.token`: `fetch` que lanza → `Pub/Sub: red`; 429, 500, 502, 503, 504 → `Pub/Sub: cuota_o_servidor (HTTP n)` y `transitorio === true`; 403 → `permiso`; 404 → `no_existe`; 409 y 200 con cuerpo no JSON → `http`; token 400 y 401 → `credencial_invalida`, token 403 → `no_autorizado`, token 200 sin `access_token` → `no_autorizado`, token 429/503 → `cuota_o_servidor`. Los cuerpos de error traen una dirección, `Asunto: NDA con Acme Logística S.A.`, el access token de prueba, el nombre del proyecto y un reason inventado (`motivoRaro`); ni `message` ni `stack` los contienen y no hay `cause`. **Señal:** con `AbortSignal.abort()` (motivo `AbortError`) pasado a `pull`, el `fetch` falso rechaza con el motivo de la señal: el error que sale es ese motivo (`name === 'AbortError'`), no un `ErrorPubSub`; con `AbortSignal.abort(new DOMException('tiempo', 'TimeoutError'))` sale ese `TimeoutError`; con la señal del proceso abortada sale su motivo; con un `fetch` que lanza `TypeError` sin señales abortadas sale `Pub/Sub: red`; con `tiempoMaximo` de 20 ms y un `fetch` que no responde hasta que se aborta su señal sale `Pub/Sub: red`, sin abortar la señal del proceso.
- **CA-P19:** con `fetchDeBuzon` y un `BuzonFalso` (o un `fetch` falso propio): `cuenta()` → `'legales@empresa.test'`; `watch(TOPIC_PRUEBA)` → `{ expiracion: 1797156000000 }` y `buzon.watches` = `[TOPIC_PRUEBA]`; el `fetch` ve `POST …/users/me/watch` con `content-type: application/json` y cuerpo `{ topicName: TOPIC_PRUEBA, labelIds: ['INBOX'], labelFilterBehavior: 'INCLUDE' }`, `authorization: Bearer acceso-de-prueba-no-real`, y el token se reusa entre `cuenta()` y `watch()` (un solo pedido de token). Reintentos: 503 → 200 espera `[1000]` (con `azar: () => 0`); 403 con reason de tasa se reintenta; 403 `permiso` → `Gmail: permiso (HTTP 403)` sin reintento; 401 renueva el token una vez; 400 → `Gmail: http (HTTP 400)`; respuesta 200 sin `expiration` o con `expiration: 'x'` → `Gmail: http (HTTP 200)`; `cuenta()` con 200 sin `emailAddress` → `Gmail: http (HTTP 200)`. Los tests de #14 de los otros cuatro métodos siguen en verde.
- **CA-P20:** (se arma como CA-G28) `recibir([ '--intervalo', '10' ], …)` con `env = { INTAKE_BASE, GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN, GMAIL_PUBSUB_PROYECTO, GMAIL_PUBSUB_TOPIC, GMAIL_PUBSUB_SUSCRIPCION, GMAIL_PUBSUB_CREDENCIALES }` (archivo en `mkdtemp`, 0600). `crearCliente = (cred, señal) => crearClienteGmail(cred, { fetch: fetchDeBuzon(buzon, { snippet }), esperar: async () => {}, señal })`; `crearSuscriptor = (config, cuenta, señal) => crearSuscriptor(config, cuenta, { fetch: fetchDePubSub(sus, { fallas: […] }), ahora: reloj.ahora, señal })`. Guion: la sincronización inicial no tiene mails; `antesDePull(1)` agrega los 12 de `demo()` más uno ilegible, publica un aviso propio, uno de `sofia.paz@empresa.test` y uno `{ crudo: '!!!' }`, y agrega a `fallas.pull` (el objeto que se pasó a `fetchDePubSub`) una `Response` 500 con cuerpo `{"error":{"message":"<línea de m01> sofia.paz@empresa.test"}}`. El primer `:pull` entrega los 3 avisos, se sincroniza y se confirma. El segundo `:pull` recibe el 500 (no llega al suscriptor, no cuenta para `n`): el ciclo informa y espera 10 s. El tercer `:pull` es la llamada 2 de `SuscriptorFalso.pull`, donde `antesDePull(2)` aborta. Se juntan todas las líneas de `salida` y `error`. Listas: `cadenasSensibles(correos, resultado)` más las líneas del ilegible, el snippet, las tres direcciones, `ack-de-prueba-`, `id-mensaje-de-prueba`, `proyecto-de-prueba`, `topic-de-prueba`, `suscripcion-de-prueba`, los valores de prueba de Gmail y de Pub/Sub y las primeras 40 letras del cuerpo del PEM de la clave (ninguno debe aparecer). Líneas esperadas: ver CA-P20. Código 0.
- **CA-P21:** (a) en `test/gmail-avisos.test.ts`, `pubsub-http.test.ts`, `recibir-avisos.test.ts`, `suscriptor-falso.ts` y `cuenta-de-servicio.ts` toda dirección que matchea `/[\w.+-]+@[\w-]+(\.[\w-]+)+/g` termina (en minúsculas) en `@empresa.test`; (b) ningún `.ts` de `src/` ni de `test/` contiene `PRIVATE KEY-----` (el test arma la cadena como `['PRIVATE', 'KEY-----'].join(' ')` para no encontrarse a sí mismo); (c) esos cinco archivos no importan `node:http`, `node:https`, `node:net` y no llaman a `fetch(` global (regex `(^|[^\w.])fetch\(`); (d) `recibir-avisos.test.ts` contiene `demo(` y `buzon-falso.ts`.
- **CA-P22:** igual que `CA-G33` sin editarlo: `Object.keys(dependencies)` es `['postal-mime']`; `scripts` tiene `recibir` y `autorizar-gmail` con los valores de #14; ningún `src/**/*.ts` matchea `/['"](googleapis|google-auth-library|@google-cloud\/[^'"]*)(\/[^'"]*)?['"]/`.
- **CA-P23:** el README contiene `Avisos por Pub/Sub`, `GMAIL_PUBSUB_PROYECTO`, `GMAIL_PUBSUB_TOPIC`, `GMAIL_PUBSUB_SUSCRIPCION`, `GMAIL_PUBSUB_CREDENCIALES`, `gmail-api-push@system.gserviceaccount.com`, `roles/pubsub.publisher`, `roles/pubsub.subscriber`, `gcloud pubsub topics create`, `gcloud pubsub subscriptions create`, `--ack-deadline=60`, `--expiration-period=never`, `pubsub.googleapis.com`, `users.watch`, `sin endpoint público`, `respaldo`, `chmod 600`, `delegación de dominio`, `watch: vigente hasta`, `avisos:` y `Pub/Sub:`. La línea de `[#15]` en «Pendiente» dice `hecho`. «Estado persistente» ya no contiene `Pub/Sub (#15)`. No contiene `GOCSPX-`, `ya29.`, `googleusercontent` ni `PRIVATE KEY`. Los tests existentes `CA-S19` y `CA-G32` siguen pasando (no borrar `INTAKE_BASE`, `infraestructura aprobada`, `0600`, `delegación de dominio`, `Desktop app`, etc.).

Verificación global: `cd intake && npm run typecheck && npm test` (260 + los nuevos) y `cd intake && npm start` igual que antes. Además:
- `git diff --exit-code -- intake/src/cli.ts intake/src/intake.ts intake/src/reporte.ts intake/src/resumen.ts intake/src/tipos.ts intake/src/store.ts intake/src/rutas.ts intake/src/errores.ts intake/src/lectores intake/src/fuentes/gmail.ts intake/src/fuentes/oauth.ts intake/src/autorizar-gmail.ts intake/package.json intake/fixtures intake/test/ayudas.ts .github docs .gitignore`;
- `git diff -- intake/test/credenciales.test.ts intake/test/gmail-http.test.ts intake/test/privacidad.test.ts intake/test/docs.test.ts intake/test/buzon-falso.ts | grep '^-[^-]'` vacío (solo agregados);
- `git status --porcelain` solo muestra los archivos de §8, y `git status --porcelain --ignored | grep -E '\.(sqlite|db)|gmail.*\.json|pubsub.*\.json'` sale vacío;
- `grep -rn "console\." intake/src/fuentes` sin resultados; `grep -rln "console\." intake/src` da solo `cli.ts`, `recibir.ts` y `autorizar-gmail.ts`.
