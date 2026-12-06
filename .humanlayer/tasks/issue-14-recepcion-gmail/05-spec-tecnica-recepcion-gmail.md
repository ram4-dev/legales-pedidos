---
task: issue-14-recepcion-gmail
type: spec-tecnica
repo: legales-pedidos
fuentes: 04-spec-funcional-recepcion-gmail.md (CA-G1…CA-G34), 03-design-discussion-recepcion-gmail.md (D1–D18), 02-research-recepcion-gmail.md
---

# Spec técnica: recepción real desde Gmail (`legales@`) por historial (#14)

Rutas relativas a `intake/`. Node local 24.23.0 (`engines` pide `>=26` y no cambia). Sin dependencias nuevas (D1). Hay un prototipo descartable en `/tmp/claude-1001/-home-agents--t3-worktrees-legales-pedidos-agent-issue-14-intake-r-b669c87136f1f374/d4bf80c7-019e-4279-9286-a188ccbf286c/scratchpad/proto/` (`src/fuentes/{gmail,http,autorizar}.ts`, `test/buzon-falso.ts`, `test/*.proto.test.ts`). Puede no existir más. Esta spec es autosuficiente y, donde difiere del prototipo, manda la spec.

## 1. Forma de los datos

Por el límite Gmail ↔ store viaja **una** `Tanda` de #13 por corrida: `{ mensajes, errores, cursores: { gmail: historyId } }`. Hacia el comando sube un `InformeTanda` con IDs y cantidades. El `Reporte` se sigue armando con `armarReporte` sobre lo que devuelve el store.

Dos formas para ese límite (D2):

- **A (elegida): `sincronizar(cliente, destino)` es dueña de la tanda completa.** `fuentes/gmail.ts` lee el cursor, recorre todas las páginas del historial, baja cada mensaje, lo convierte con `leerCorreo` y llama una sola vez a `procesarNuevos` con el `historyId` final. Resuelve el 404 adentro (resincroniza) y lo informa. El comando solo crea el cliente, abre el store y llama a `sincronizar`.
- **B (descartada): la fuente produce tandas por página y el comando las persiste.** `leerNuevos(cliente, desde): AsyncIterable<{ mensajes, errores, cursor }>` y el comando hace `procesarNuevos` por página. El comando tendría que saber qué cursor intermedio es válido y qué hacer con el 404, así que la semántica del cursor quedaría repartida en dos módulos. Además el resultado dependería del orden de llegada: el store ordena por `(recibidoEn, idOrigen)` solo dentro de una tanda (#13 D6). En el prototipo, los 12 correos en orden inverso dieron 12, 11 y 10 pedidos con tandas de 1, 2 y 5, contra 10 de referencia.

**Motivo:** A deja un dueño por estado y obliga al comando a saber menos. La memoria está acotada porque cada `raw` se descarta después de `leerCorreo` (el `MensajeEntrante` guarda sha256 y tamaño, no bytes). El atraso posible está acotado por la vigencia del `historyId`, y pasado eso entra la resincronización con tope.

Dueños:

| Estado | Dueño | Quién lo lee |
|---|---|---|
| Cursor `gmail` (qué `historyId` guardar y cuándo) | `fuentes/gmail.ts`, guardado solo vía `procesarNuevos` | `fuentes/gmail.ts` (`leerCursor`) |
| Tablas SQLite, transacción | `store.ts` (sin cambios de comportamiento) | `recibir.ts` vía `leerResultado` y `leerErroresLectura` |
| Access token | closure de `crearClienteGmail` (`fuentes/gmail-http.ts`), solo en memoria | nadie más |
| Archivo de credenciales (ubicación, permisos, formato) | `fuentes/credenciales.ts` | `recibir.ts` y `autorizar-gmail.ts` vía su API |
| «Ruta dentro del repo» | `rutas.ts` | `store.ts` y `credenciales.ts` |
| Salida por consola | `recibir.ts` y `autorizar-gmail.ts` (por `salida` y `error` inyectables) | — |

```mermaid
flowchart LR
  R["recibir.ts"] -->|crearCliente| H["fuentes/gmail-http.ts"]
  R -->|abrirStore| ST[(store.ts)]
  R --> S["fuentes/gmail.ts · sincronizar()"]
  S -->|ClienteGmail| H
  H -->|fetch| G[(Gmail API / oauth2)]
  S -->|"leerCorreo('gmail:id')"| L[lectores/correo.ts]
  S -->|"leerCursor · procesarNuevos"| ST
  R -->|"leerResultado · leerErroresLectura → armarReporte → resumen"| RP[reporte.ts / resumen.ts]
  A["autorizar-gmail.ts"] --> O["fuentes/oauth.ts"] --> G
  A --> C["fuentes/credenciales.ts"]
  R --> C
  C --> RU["rutas.ts"]
  ST --> RU
```

## 2. Interfaces (congeladas)

Todas las clases de error asignan `override name = '<Clase>'` como campo (igual que `store.ts`). No hay `enum` ni parameter properties (D18). Imports con `.ts` e `import type` para tipos.

### 2.1 `src/rutas.ts` (nuevo, D11)

```ts
export function dentroDelRepo(rutaReal: string): boolean;
// const raiz = realpathSync(fileURLToPath(new URL('../../', import.meta.url)));
// return rutaReal === raiz || rutaReal.startsWith(raiz + sep);
```

`store.ts` reemplaza su cálculo de `raiz` y la comparación `destino === raiz || destino.startsWith(raiz + sep)` por `dentroDelRepo(destino)`. El mensaje y el orden de los chequeos no cambian. Se borran los imports que queden sin uso (`fileURLToPath`, `sep`).

### 2.2 `src/fuentes/credenciales.ts` (nuevo, D8, D9)

```ts
export interface Credenciales { clientId: string; clientSecret: string; refreshToken: string }
export const VARIABLES = {
  clientId: 'GMAIL_CLIENT_ID', clientSecret: 'GMAIL_CLIENT_SECRET',
  refreshToken: 'GMAIL_REFRESH_TOKEN', archivo: 'GMAIL_CREDENCIALES',
} as const;
export class CredencialesInvalidas extends Error { override name = 'CredencialesInvalidas'; }

export function rutaCredenciales(argumento: string | undefined, env: NodeJS.ProcessEnv = process.env): string | undefined;
export function leerCredenciales(argumento: string | undefined, env: NodeJS.ProcessEnv = process.env): Credenciales;
export function leerCliente(argumento: string | undefined, env: NodeJS.ProcessEnv = process.env): Pick<Credenciales, 'clientId' | 'clientSecret'>;
export function comprobarDestino(ruta: string): string;           // devuelve el destino real; lanza CredencialesInvalidas
export function guardarCredenciales(ruta: string, c: Credenciales): void;
```

`Credenciales` vive acá y no en `gmail-http.ts` (diferencia con el diseño): este módulo es el dueño del archivo que la produce, y así `autorizar-gmail` no depende del cliente HTTP. `gmail-http.ts` la importa como tipo.

### 2.3 `src/fuentes/gmail.ts` (nuevo, D2–D6)

```ts
import type { ResultadoEntrada, Store } from '../store.ts';   // solo tipos: no carga node:sqlite

export const FUENTE = 'gmail';
export const TOPE_RECIENTES = 500;
export class HistorialVencido extends Error { override name = 'HistorialVencido'; }
export class ImportacionConCursor extends Error {
  override name = 'ImportacionConCursor';
  constructor() { super('--importar solo vale en la primera corrida: la base ya tiene cursor de gmail.'); }
}
export interface PaginaHistorial { ids: string[]; historyId: string; siguiente?: string }
export interface MensajeRaw { id: string; labelIds: string[]; raw: string }   // raw: base64url, como lo da Gmail
export interface ClienteGmail {
  historyIdActual(): Promise<string>;                                   // users.getProfile
  historial(desde: string, pagina?: string): Promise<PaginaHistorial>;  // users.history.list; 404 => HistorialVencido
  recientes(cota: number): Promise<{ ids: string[]; hayMas: boolean }>; // users.messages.list labelIds=INBOX
  mensajeRaw(id: string): Promise<MensajeRaw | null>;                   // users.messages.get format=raw; 404 => null
}
export type Destino = Pick<Store, 'leerCursor' | 'procesarNuevos'>;
export interface InformeTanda {
  modo: 'inicial' | 'incremental' | 'resincronizacion' | 'importacion';
  desde: string | null;           // cursor leído al empezar
  hasta: string;                  // historyId guardado (o el mismo desde si no se escribió)
  omitidos: number;
  hayMas: boolean;                // la resincronización o importación llegó al tope
  entradas: ResultadoEntrada[];   // las de procesarNuevos; [] si no se escribió
}
export function sincronizar(c: ClienteGmail, d: Destino, op?: { importar?: number }): Promise<InformeTanda>;
```

### 2.4 `src/fuentes/gmail-http.ts` (nuevo, D7)

```ts
import type { Credenciales } from './credenciales.ts';

export const INTENTOS = 5;
export const TIEMPO_MAXIMO_MS = 30_000;
export type CodigoErrorGmail =
  | 'red' | 'cuota_o_servidor' | 'cuota_diaria'          // transitorios
  | 'no_autorizado' | 'refresh_invalido' | 'permiso' | 'http';
export class ErrorGmail extends Error {
  override name = 'ErrorGmail';
  codigo: CodigoErrorGmail;
  estado: number | null;
  transitorio: boolean;
  constructor(codigo: CodigoErrorGmail, estado: number | null);
}
export interface DependenciasHttp {
  fetch?: typeof fetch;                                        // por defecto globalThis.fetch
  esperar?: (ms: number, señal?: AbortSignal) => Promise<void>; // por defecto setTimeout de node:timers/promises con { signal }
  azar?: () => number;                                         // por defecto Math.random
  señal?: AbortSignal;
  intentos?: number;                                           // por defecto INTENTOS
  tiempoMaximo?: number;                                       // ms por pedido; por defecto TIEMPO_MAXIMO_MS (los tests usan uno chico)
}
export function crearClienteGmail(cred: Credenciales, deps?: DependenciasHttp): ClienteGmail;
```

Mensaje de `ErrorGmail`, exacto (CA-G20):
```ts
`Gmail: ${codigo}` + (estado === null ? '' : ` (HTTP ${estado})`) + (codigo === 'refresh_invalido' ? ': volvé a correr npm run autorizar-gmail' : '')
```
`transitorio = codigo === 'red' || codigo === 'cuota_o_servidor' || codigo === 'cuota_diaria'`. No se asigna `cause`.

### 2.5 `src/fuentes/oauth.ts` (nuevo, D10)

```ts
export const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
export const ESPERA_MS = 300_000;
export type CodigoAutorizacion =
  | 'tiempo_agotado' | 'state_distinto' | 'consentimiento_rechazado' | 'error_de_google' | 'sin_codigo'
  | 'red' | 'canje_rechazado' | 'sin_refresh_token' | 'scope_distinto' | 'perfil_fallido' | 'cuenta_distinta';
export class AutorizacionFallida extends Error {
  override name = 'AutorizacionFallida';
  codigo: CodigoAutorizacion;
  constructor(codigo: CodigoAutorizacion);   // message = `Autorización fallida: ${codigo}`
}
export function autorizar(o: {
  clientId: string; clientSecret: string; cuenta: string;
  mostrarUrl: (url: string) => void;
  fetch?: typeof fetch;   // para token y perfil; por defecto globalThis.fetch
  espera?: number;        // ms; por defecto ESPERA_MS
}): Promise<string>;      // devuelve el refresh token; no escribe nada ni imprime nada
```

### 2.6 `src/recibir.ts` (nuevo, D12, D15–D17)

```ts
export const USO = 'Uso: npm run recibir -- [--una-vez] [--intervalo <segundos>] [--base <ruta>] [--credenciales <ruta>] [--importar <n>]';
export const CORTE = 'Corte: se guardó hasta la última tanda completa';
export interface ArgumentosRecibir { unaVez: boolean; intervalo: number; base?: string; credenciales?: string; importar?: number }
export interface DependenciasRecibir {
  env: NodeJS.ProcessEnv;
  salida: (texto: string) => void;
  error: (texto: string) => void;
  crearCliente: (cred: Credenciales, señal: AbortSignal) => ClienteGmail;
  esperar: (ms: number, señal: AbortSignal) => Promise<void>;
  señal: AbortSignal;
  abrirStore: (ruta: string) => Store;
}
export function leerArgumentos(argv: string[]): ArgumentosRecibir | null;
export function lineaInforme(inf: InformeTanda): string;
export function recibir(argv: string[], deps?: Partial<DependenciasRecibir>): Promise<number>;   // código de salida
```

Valores por defecto: `env = process.env`, `salida = (t) => console.log(t)`, `error = (t) => console.error(t)`, `crearCliente = (cred, señal) => crearClienteGmail(cred, { señal })`, `esperar = (ms, señal) => setTimeout(ms, undefined, { signal: señal })` (de `node:timers/promises`) `señal = new AbortController().signal` y `abrirStore` = el de `src/store.ts` (los tests lo envuelven para contar aperturas y cierres). Al final del archivo:

```ts
if (import.meta.main) {
  const corte = new AbortController();
  process.once('SIGINT', () => corte.abort());
  process.once('SIGTERM', () => corte.abort());
  process.exitCode = await recibir(process.argv.slice(2), { señal: corte.signal });
}
```

`process.once` hace que la segunda señal mate el proceso con el comportamiento por defecto (D16).

### 2.7 `src/autorizar-gmail.ts` (nuevo)

```ts
export const USO = 'Uso: npm run autorizar-gmail -- --cuenta <email> [--credenciales <ruta>]';
export interface DependenciasAutorizar {
  env: NodeJS.ProcessEnv;
  salida: (texto: string) => void;
  error: (texto: string) => void;
  fetch: typeof fetch;
  espera: number;   // ms
}
export function autorizarGmail(argv: string[], deps?: Partial<DependenciasAutorizar>): Promise<number>;
// al final: if (import.meta.main) process.exitCode = await autorizarGmail(process.argv.slice(2));
```

### 2.8 `package.json`

Agregar en `scripts`, sin tocar nada más: `"recibir": "node src/recibir.ts"` y `"autorizar-gmail": "node src/autorizar-gmail.ts"`.

## 3. Datos y migraciones

- No hay tablas ni migraciones nuevas. El cursor usa la tabla `cursores` de #13 con la fuente `gmail`. Un rollback del código deja una fila `cursores('gmail', <historyId>)` que el código anterior no lee. La base v1 es compatible en los dos sentidos.
- El archivo de credenciales es JSON con `JSON.stringify({ clientId, clientSecret, refreshToken }, null, 2) + '\n'`.

## 4. Algoritmos

### 4.1 `sincronizar(c, d, op = {})`

```ts
const desde = d.leerCursor(FUENTE);
if (desde !== null && op.importar !== undefined) throw new ImportacionConCursor();   // antes de cualquier pedido
if (desde === null && op.importar === undefined) {                                    // primera corrida (D6)
  const hasta = await c.historyIdActual();
  const entradas = d.procesarNuevos({ mensajes: [], cursores: { [FUENTE]: hasta } });
  return { modo: 'inicial', desde, hasta, omitidos: 0, hayMas: false, entradas };
}
if (desde !== null) {                                                                 // incremental (D2)
  const ids: string[] = []; let hasta = desde; let pagina: string | undefined; let vencido = false;
  try {
    do { const p = await c.historial(desde, pagina); ids.push(...p.ids); hasta = p.historyId; pagina = p.siguiente; }
    while (pagina !== undefined);
  } catch (e) { if (!(e instanceof HistorialVencido)) throw e; vencido = true; }
  if (!vencido) {
    const l = await leerIds(c, ids);
    const nada = l.mensajes.length === 0 && l.errores.length === 0 && hasta === desde;
    const entradas = nada ? [] : d.procesarNuevos({ mensajes: l.mensajes, errores: l.errores, cursores: { [FUENTE]: hasta } });
    return { modo: 'incremental', desde, hasta, omitidos: l.omitidos, hayMas: false, entradas };
  }
}
// resincronización (D5) o importación (D6): el historyId se toma ANTES de listar
const hasta = await c.historyIdActual();
const r = await c.recientes(Math.min(op.importar ?? TOPE_RECIENTES, TOPE_RECIENTES));
const l = await leerIds(c, r.ids);
const entradas = d.procesarNuevos({ mensajes: l.mensajes, errores: l.errores, cursores: { [FUENTE]: hasta } });
return { modo: desde === null ? 'importacion' : 'resincronizacion', desde, hasta, omitidos: l.omitidos, hayMas: r.hayMas, entradas };
```

`leerIds(c, ids)` (local, D3, D4):
```ts
const mensajes: MensajeEntrante[] = []; const errores: ErrorLectura[] = []; let omitidos = 0;
for (const id of new Set(ids)) {                      // sin repetir, en orden de primera aparición
  const m = await c.mensajeRaw(id);                    // en serie
  if (m === null || !m.labelIds.includes('INBOX')) { omitidos += 1; continue; }
  const archivo = `gmail:${m.id}`;
  try { mensajes.push(await leerCorreo(archivo, Buffer.from(m.raw, 'base64url'))); }
  catch (e) { if (!(e instanceof ErrorDeLectura)) throw e; errores.push({ archivo, motivo: e.motivo }); }
}
return { mensajes, errores, omitidos };
```

Solo se captura `HistorialVencido` que viene de `historial`. Cualquier otra excepción sale sin escribir, así que el cursor no se mueve (CA-G16).

### 4.2 Cliente HTTP (`crearClienteGmail`)

Constantes: `API = 'https://gmail.googleapis.com/gmail/v1/users/me'`, `URL_TOKEN = 'https://oauth2.googleapis.com/token'`.

| Método | Pedido | Respuesta usada |
|---|---|---|
| `historyIdActual()` | `GET ${API}/profile` | `historyId` (string) |
| `historial(desde, pagina?)` | `GET ${API}/history?startHistoryId=<desde>&labelId=INBOX&historyTypes=messageAdded&historyTypes=labelAdded&maxResults=500[&pageToken=<pagina>]` (con `URLSearchParams.append` para el parámetro repetido) | `ids` = por cada registro de `history ?? []`: los `messagesAdded[].message.id` y los `labelsAdded[].message.id` cuyo `labelIds` incluye `INBOX`; `historyId`; `siguiente = nextPageToken` |
| `recientes(cota)` | `GET ${API}/messages?labelIds=INBOX&maxResults=<cota>` | `ids = (messages ?? []).map(m => m.id)`, `hayMas = nextPageToken !== undefined` |
| `mensajeRaw(id)` | `GET ${API}/messages/${encodeURIComponent(id)}?format=raw` | `{ id, labelIds: labelIds ?? [], raw }`. `snippet` y el resto se descartan |
| access token | `POST URL_TOKEN`, cuerpo `URLSearchParams({ client_id, client_secret, refresh_token, grant_type: 'refresh_token' })` | `access_token` |

- Cabecera de los GET: `authorization: Bearer <access token>`. El token se pide en el primer GET y se guarda en una variable del closure. Ante un 401 se descarta y se pide otro, **una vez por pedido**. Así también se cubre el vencimiento horario del token en el bucle.
- Cada `fetch` lleva `signal: señal === undefined ? AbortSignal.timeout(tiempoMaximo) : AbortSignal.any([señal, AbortSignal.timeout(tiempoMaximo)])`, con `tiempoMaximo = deps.tiempoMaximo ?? TIEMPO_MAXIMO_MS`. El tiempo vencido se trata como error de red.
- Una respuesta 2xx que no es JSON, o a la que le falta un campo usado (`historyId` o `raw` de tipo string), da `ErrorGmail('http', estado)`.

Decisión por respuesta, para los GET de Gmail (CA-G18, CA-G19):

| Respuesta | Acción | Código si se agota o no se reintenta |
|---|---|---|
| `señal?.aborted` (antes, durante el `fetch` o durante la espera) | relanzar sin reintentar (`señal.reason` o el error de abort) | — |
| `fetch` lanza, incluido el timeout de 30 s | reintentar | `red` (estado `null`) |
| 429; 500, 502, 503, 504; 403 con algún `error.errors[].reason` ∈ {`rateLimitExceeded`, `userRateLimitExceeded`} | reintentar | `cuota_o_servidor` |
| 403 con reason `dailyLimitExceeded` | no | `cuota_diaria` |
| otro 403 | no | `permiso` |
| 401, primera vez en el pedido | pedir otro access token y repetir (no cuenta como intento) | — |
| 401, segunda vez | no | `no_autorizado` |
| 404 | según el método: `historial` lanza `HistorialVencido`, `mensajeRaw` devuelve `null`, `historyIdActual` y `recientes` lanzan `http` | `http` |
| cualquier otro no-2xx | no | `http` |

Para el `POST` de token rige la misma política de reintento para red, 429 y 500/502/503/504. Además:
- 400 o 401 con `error === 'invalid_grant'` → `refresh_invalido`;
- cualquier otro no-2xx, o un 2xx sin `access_token` de tipo string → `no_autorizado`.

Backoff: antes del intento `i + 1` (con `i` desde 0) se espera `2 ** i * 1000 + Math.floor(azar() * 1000)` ms con `esperar(ms, señal)`. Con 5 intentos son 4 esperas como máximo: 1, 2, 4 y 8 s más el jitter. El cuerpo de una respuesta de error solo se lee para extraer `reason` o `error`, y nunca se copia a un mensaje.

### 4.3 Credenciales

`rutaCredenciales(arg, env)`: `const r = arg ?? env.GMAIL_CREDENCIALES; return r === undefined || r === '' ? undefined : r;`

`leerArchivo(ruta, opcional)` (local). Devuelve `Record<string, unknown> | null`:
1. `abs = resolve(ruta)`. `realDir = realpathSync(dirname(abs))`. Si falla con `ENOENT` y `opcional` → `null`. Si falla de otra forma → `No se pudo leer el archivo de credenciales ${ruta}: ${code}`.
2. Si `dentroDelRepo(join(realDir, basename(abs)))` → `El archivo de credenciales ${ruta} queda dentro del repo; usá una ruta fuera de él.`
3. `real = realpathSync(abs)`. Si falla con `ENOENT` y `opcional` → `null`. Si falla de otra forma → «No se pudo leer…» con el código.
4. Si `dentroDelRepo(real)` → el mensaje del paso 2 (cubre un enlace simbólico hacia el repo).
5. Si `!statSync(real).isFile()` → `El archivo de credenciales ${ruta} no es un archivo regular.`
6. Si `(mode & 0o077) !== 0` → `El archivo de credenciales ${ruta} tiene permisos demasiado abiertos (${(mode & 0o777).toString(8).padStart(4, '0')}); usá chmod 600.`
7. `JSON.parse(readFileSync(real, 'utf8'))` dentro de un `try` que **no** propaga el mensaje original, porque V8 incluye un fragmento del texto. Si no es un objeto no nulo, o si alguno de los tres campos está presente con un tipo que no es string → `El archivo de credenciales ${ruta} no es un JSON válido con clientId, clientSecret y refreshToken.`

Todos lanzan `CredencialesInvalidas`.

`leerCredenciales(arg, env)` y `leerCliente(arg, env)`:
1. Por cada clave pedida (las tres, o `clientId` y `clientSecret`), toma `env[VARIABLES[clave]]` si es un string no vacío.
2. Si falta alguna y `ruta = rutaCredenciales(arg, env)` existe, lee el archivo una vez (`opcional` = `false` en `leerCredenciales` y `true` en `leerCliente`) y completa con sus strings no vacíos. Si las variables alcanzan, el archivo no se lee.
3. Si todavía falta alguna: `Faltan credenciales de Gmail (${faltantes.join(', ')}): definilas como variables de entorno o en el archivo de --credenciales o GMAIL_CREDENCIALES (${ruta ?? 'sin archivo'}).` Aquí `faltantes` son los nombres de las variables, en el orden de `VARIABLES`.

`comprobarDestino(ruta)`:
1. `abs = resolve(ruta)`. `realDir = realpathSync(dirname(abs))`. Si falla → `No se pudo guardar el archivo de credenciales ${ruta}: ${code}`.
2. `destino = join(realDir, basename(abs))`. Si `dentroDelRepo(destino)` → mensaje «queda dentro del repo».
3. Si `lstat(destino)` existe y no es `isFile()` (carpeta o enlace simbólico) → «no es un archivo regular».
4. Devuelve `destino`.

`guardarCredenciales(ruta, c)`:
1. `destino = comprobarDestino(ruta)`. `tmp = join(dirname(destino), \`.${basename(destino)}.${process.pid}.${randomBytes(6).toString('hex')}.tmp\`)`.
2. `fd = openSync(tmp, 'wx', 0o600)`. `writeFileSync(fd, json)`. `fsyncSync(fd)`. `closeSync(fd)`. `renameSync(tmp, destino)`.
3. Ante cualquier error: `rmSync(tmp, { force: true })` y `CredencialesInvalidas(\`No se pudo guardar el archivo de credenciales ${ruta}: ${code}\`)`.

### 4.4 `autorizar(o)` (D10)

1. `verifier = randomBytes(48).toString('base64url')` (64 caracteres). `challenge = createHash('sha256').update(verifier).digest('base64url')`. `state = randomBytes(16).toString('base64url')`.
2. `server = createServer()` escuchando en `listen(0, '127.0.0.1')`. `redirect = \`http://127.0.0.1:${port}\``.
3. `mostrarUrl('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id, redirect_uri: redirect, response_type: 'code', scope: SCOPE, code_challenge: challenge, code_challenge_method: 'S256', state, login_hint: cuenta }))`.
4. Espera el primer pedido cuya query tenga `state`, `code` o `error`:
   - a los demás les responde 404 `No encontrado` y los ignora;
   - a ese le responde 200, `content-type: text/plain; charset=utf-8`, `connection: close`, con el texto fijo `La autorización terminó. Podés cerrar esta ventana y volver a la terminal.`;
   - después decide, en este orden: `state` distinto → `state_distinto`; `error=access_denied` → `consentimiento_rechazado`; otro `error` → `error_de_google`; sin `code` → `sin_codigo`.

   Un temporizador de `espera` ms da `tiempo_agotado`.
5. `POST https://oauth2.googleapis.com/token` con `URLSearchParams({ client_id, client_secret, code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: redirect })`:
   - `fetch` lanza → `red`;
   - no-2xx → `canje_rechazado`;
   - sin `refresh_token` string → `sin_refresh_token`;
   - `scope.split(' ').filter(Boolean)` distinto de `[SCOPE]` → `scope_distinto`.
6. `GET https://gmail.googleapis.com/gmail/v1/users/me/profile` con `authorization: Bearer <access_token del canje>`:
   - `fetch` lanza → `red`;
   - no-2xx o sin `emailAddress` → `perfil_fallido`;
   - `emailAddress.toLowerCase() !== cuenta.toLowerCase()` → `cuenta_distinta`.
7. Devuelve el `refresh_token`. En `finally`: `clearTimeout`, `server.closeAllConnections()` y `server.close()`.

### 4.5 `recibir(argv, deps)` (D12, D15, D16)

`leerArgumentos`: `parseArgs({ args: argv, strict: true, allowPositionals: false, options: { 'una-vez': { type: 'boolean' }, intervalo: { type: 'string' }, base: { type: 'string' }, credenciales: { type: 'string' }, importar: { type: 'string' } } })` dentro de un `try` (si lanza, devuelve `null`). También devuelve `null` si:
- algún string es `''`;
- `intervalo` no cumple `/^\d+$/` o está fuera de 10–3600;
- `intervalo` viene junto con `una-vez`;
- `importar` no cumple `/^\d+$/` o está fuera de 1–500.

`intervalo` vale 60 por defecto.

```ts
const d = { ...porDefecto(), ...deps };
const args = leerArgumentos(argv);
if (args === null) { d.error(USO); return 1; }
let store: Store | undefined;
const corte = () => { d.salida(CORTE); return 0; };
try {
  const ruta = resolverRutaBase(args.base, d.env);           // 1. no crea nada
  const cred = leerCredenciales(args.credenciales, d.env);   // 2. antes de crear la base (CA-G22)
  store = d.abrirStore(ruta);                                // 3. una vez por proceso
  const cliente = d.crearCliente(cred, d.señal);             // 4. una vez por proceso
  let importar = args.importar;
  for (;;) {
    if (d.señal.aborted) return corte();
    try {
      const inf = await sincronizar(cliente, store, importar === undefined ? {} : { importar });
      importar = undefined;                                   // solo la primera vuelta exitosa importa (CA-G13)
      if (args.unaVez || inf.modo !== 'incremental' || inf.entradas.length > 0) {
        d.salida(lineaInforme(inf));
        d.salida(resumen(reporteDe(store)));
      }
    } catch (e) {
      if (d.señal.aborted) return corte();
      if (!(e instanceof ErrorGmail && e.transitorio) || args.unaVez) throw e;
      d.error(`${e.message}; se reintenta en ${args.intervalo} s`);
    }
    if (args.unaVez) return 0;
    try { await d.esperar(args.intervalo * 1000, d.señal); }
    catch (e) { if (d.señal.aborted) return corte(); throw e; }
  }
} catch (e) {
  d.error(mensajeDeError(e));
  return 1;
} finally {
  store?.cerrar();
}
```

- `reporteDe(store)`: `const resultado = store.leerResultado(); return armarReporte({ mensajesLeidos: resultado.pedidos.reduce((n, p) => n + p.mensajes.length, 0), erroresLectura: store.leerErroresLectura(), resultado, esperado: null });`
- `mensajeDeError(e)`: si `e` es `RutaBaseInvalida`, `BaseIncompatible`, `CredencialesInvalidas`, `ErrorGmail` o `ImportacionConCursor` → `e.message`. Si no → `errorInesperado(e)` de `src/errores.ts`: `` `Error inesperado: ${e instanceof Error ? e.name : typeof e}` `` más `` ` (${code})` `` si `(e as { code?: unknown }).code` es string.

### 4.6 `autorizarGmail(argv, deps)`

1. `parseArgs` estricto con `cuenta` y `credenciales` de tipo string, sin posicionales. Si falla, si falta `cuenta`, si `cuenta` no incluye `@` o si algún valor es `''` → `error(USO)`, 1.
2. `ruta = rutaCredenciales(args.credenciales, env)`. Si es `undefined` → `error('Falta la ruta del archivo de credenciales: pasala con --credenciales o en GMAIL_CREDENCIALES (fuera del repo).')`, 1.
3. `comprobarDestino(ruta)` y después `cliente = leerCliente(args.credenciales, env)`. Los dos pasan antes de abrir el servidor.
4. `refresh = await autorizar({ ...cliente, cuenta, fetch, espera, mostrarUrl: (url) => { salida(\`Abrí esta URL en el navegador e iniciá sesión con ${cuenta} (espera máxima: 5 minutos):\`); salida(url); } })`.
5. `guardarCredenciales(ruta, { ...cliente, refreshToken: refresh })`.
6. `salida(\`Autorización guardada en ${ruta} (permisos 0600). Ya podés correr npm run recibir.\`)`, 0.

Errores: `CredencialesInvalidas` y `AutorizacionFallida` → `error(e.message)`, 1. Cualquier otro → `errorInesperado(e)` (`Error inesperado: <name>[ (<code>)]`), 1 (igual que `recibir`).

## 5. Salida exacta

`lineaInforme(inf)`:
```ts
const n = (c: ResultadoEntrada['clase']) => inf.entradas.filter((e) => e.clase === c).length;
return `gmail ${inf.modo}: historyId ${inf.desde ?? '-'} -> ${inf.hasta}; ${inf.entradas.length} leídos (${n('procesado')} procesados, ${n('ya_procesado')} ya procesados, ${n('error')} errores), ${inf.omitidos} omitidos`
  + (inf.hayMas ? '; tope alcanzado: puede haber más mensajes sin leer' : '');
```

Ejemplos:
```
gmail inicial: historyId - -> 1000; 0 leídos (0 procesados, 0 ya procesados, 0 errores), 0 omitidos
gmail incremental: historyId 1000 -> 1013; 13 leídos (12 procesados, 0 ya procesados, 1 errores), 0 omitidos
gmail resincronizacion: historyId 1013 -> 1020; 14 leídos (1 procesados, 12 ya procesados, 1 errores), 1 omitidos
gmail importacion: historyId - -> 1003; 2 leídos (2 procesados, 0 ya procesados, 0 errores), 0 omitidos; tope alcanzado: puede haber más mensajes sin leer
```

| Situación | stdout | stderr | Código |
|---|---|---|---|
| uso inválido | — | `USO` | 1 |
| base, credenciales o `ImportacionConCursor` | — | mensaje de la clase | 1 |
| corrida que imprime | línea de informe y después `resumen(...)` | — | — |
| transitorio en bucle | — | `<ErrorGmail.message>; se reintenta en <intervalo> s` | sigue |
| `--una-vez` terminada | informe y resumen | — | 0 |
| error que corta | lo ya impreso | `mensajeDeError(e)` | 1 |
| señal | lo ya impreso y `Corte: se guardó hasta la última tanda completa` | — | 0 |
| `autorizar-gmail` ok | `Abrí esta URL… (espera máxima: 5 minutos):`, la URL, `Autorización guardada en <ruta> (permisos 0600). Ya podés correr npm run recibir.` | — | 0 |
| `autorizar-gmail` falla | lo ya impreso | `Autorización fallida: <código>` o mensaje de `CredencialesInvalidas` | 1 |

## 6. Seguridad y privacidad (D8–D10, D14)

- **Secretos.** El client secret y el refresh token solo están en variables de entorno o en el archivo `0600` fuera del repo. El access token vive solo en el closure del cliente. Ningún secreto se imprime, se pone en un mensaje de error ni va en `cause`. Las URLs de los GET no llevan tokens: el token va en la cabecera.
- **Contenido.** De Gmail solo se usan `id`, `labelIds`, `raw` y `historyId`. El `snippet` se descarta en el cliente. El contenido de `raw` solo llega a `leerCorreo` y de ahí al store, igual que los `.eml` (#13 D15).
- **Mensajes de error** cerrados: `ErrorGmail` (código y estado), `AutorizacionFallida` (código), `CredencialesInvalidas` (rutas, nombres de variables, modo octal y códigos de `fs`). Para un error desconocido solo se muestran `name` y `code`.
- **Scope mínimo.** Si `scope` trae algo más que `gmail.readonly`, se falla cerrado. La cuenta autorizada tiene que coincidir con `--cuenta` (`docs/decisiones.md` prohíbe leer casillas personales).
- **Loopback.** El servidor escucha solo en `127.0.0.1`, con `state` aleatorio y PKCE S256. La página de respuesta es fija. Pasados 5 minutos se cierra.
- **Repo público.** El archivo de credenciales se rechaza dentro del repo (por `realpath`, enlaces incluidos). Un test busca en `src/` y `test/` los prefijos de secretos reales de Google.
- **Sin SQL nuevo.** Todo pasa por la API de #13.

## 7. Sección del README

Nueva sección `## Recepción desde Gmail (\`legales@\`)`, entre «Estado persistente (para conectores)» y «Supuestos a validar con Legales», con estas subsecciones:

1. **Qué hace.** `npm run recibir` lee los mails nuevos de Recibidos de `legales@` (Gmail API, `history.list` + `messages.get` en formato `raw`), los pasa por el mismo lector que los `.eml` y los guarda en la base del Intake. Solo lectura (`gmail.readonly`). No envía contenido a ningún servicio.
2. **Qué pedirle a IT** (una vez):
   - un proyecto de Google Cloud del Workspace con la Gmail API habilitada;
   - en Google Auth platform, Branding/Audience **Internal** y un cliente OAuth de tipo **Desktop app**;
   - scope `https://www.googleapis.com/auth/gmail.readonly`, que es restringido pero no requiere verificación en una app interna;
   - en Admin console > Security > Access and data control > API controls, que `legales@` pueda autorizar apps internas;
   - nada de cuenta de servicio ni delegación de dominio.

   IT entrega el client id y el client secret.
3. **Credenciales.** Crear el archivo fuera del repo con `{ "clientId": "…", "clientSecret": "…" }` y `chmod 600 <archivo>`. Tabla de variables: `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, `GMAIL_CREDENCIALES` (ruta del archivo) e `INTAKE_BASE`. Cada variable gana sobre el archivo y no hay rutas por defecto. Se rechazan el archivo dentro del repo y los permisos abiertos. El archivo es un secreto: quien prefiera variables copia el `refreshToken` a su gestor de secretos.
4. **Autorizar.** `npm run autorizar-gmail -- --cuenta legales@<dominio> --credenciales <ruta>`: abrir la URL que se imprime, entrar como `legales@` y aceptar. Si la cuenta no coincide, no se guarda nada. El refresh token se guarda en el archivo (`0600`) y nunca se imprime.
5. **Correr.**
   - `npm run recibir -- --una-vez [--base <ruta>] [--credenciales <ruta>]`;
   - en bucle: `npm run recibir -- --intervalo 60` (de 10 a 3600 s), que se corta con Ctrl+C o SIGTERM y guarda hasta la última tanda completa;
   - `--importar <n>` (1–500): solo en la primera corrida;
   - qué pasa en la primera corrida: no importa el histórico;
   - que solo se leen Recibidos;
   - la resincronización con tope de 500 si el `historyId` venció;
   - un ejemplo de la línea de informe y qué significa «omitidos».
6. **Códigos de salida y errores.** Tabla de §5. `Gmail: refresh_invalido` significa volver a autorizar. Revocar el acceso: en la cuenta de Google de `legales@` (Seguridad > Apps de terceros con acceso) o borrando el cliente OAuth en Cloud Console.
7. **Privacidad.** La consola y los errores muestran solo IDs, `historyId`, cantidades y códigos. Nunca asuntos, cuerpos, adjuntos ni tokens.

Además:
- en la tabla de «Requisitos y comandos», agregar `npm run autorizar-gmail` y `npm run recibir`;
- en «Estado persistente», cambiar «Quedan afuera: el uso real de cursores y la lectura de Gmail (#14), …» por una referencia a la sección nueva;
- en «Pendiente», marcar #14 como hecho.

## 8. Archivos

| Archivo | Cambio |
|---|---|
| `src/rutas.ts` | crear (§2.1) |
| `src/store.ts` | usar `dentroDelRepo`; sin otro cambio (§2.1) |
| `src/fuentes/credenciales.ts` | crear (§2.2, §4.3) |
| `src/fuentes/gmail.ts` | crear (§2.3, §4.1) |
| `src/fuentes/gmail-http.ts` | crear (§2.4, §4.2) |
| `src/fuentes/oauth.ts` | crear (§2.5, §4.4) |
| `src/recibir.ts` | crear (§2.6, §4.5, §5) |
| `src/autorizar-gmail.ts` | crear (§2.7, §4.6) |
| `src/errores.ts` | crear: `errorInesperado(e: unknown): string`, compartido por `recibir` y `autorizar-gmail` (§4.5, §4.6) |
| `package.json` | 2 scripts (§2.8) |
| `README.md` | §7 |
| `test/buzon-falso.ts` | crear (§9.1): `BuzonFalso`, `fetchDeBuzon`, `envSinGmail` y las ayudas compartidas `demo`, `correo`, `roto`, `navegador` y `fetchGoogle` |
| `test/rutas.test.ts`, `test/credenciales.test.ts`, `test/gmail.test.ts`, `test/gmail-http.test.ts`, `test/gmail.e2e.test.ts`, `test/recibir.test.ts`, `test/oauth.test.ts`, `test/autorizar-gmail.test.ts` | crear |
| `test/privacidad.test.ts`, `test/docs.test.ts` | solo agregar tests (no se modifican los existentes ni `cadenasSensibles`) |

No se tocan `src/cli.ts`, `src/intake.ts`, `src/reporte.ts`, `src/resumen.ts`, `src/tipos.ts`, `src/lectores/`, `test/ayudas.ts`, `fixtures/`, `.gitignore`, `.github/workflows/` ni `docs/`.

## 9. Restricciones de tests

- `node:test` + `node:assert/strict`. Bases y archivos en `mkdtemp(join(tmpdir(), 'gmail-'))`, borrados en `finally`. Cada test cierra sus stores.
- **Sin red.** El cliente HTTP siempre recibe un `fetch` falso. `recibir` recibe `crearCliente` (con `BuzonFalso`, o con `crearClienteGmail` sobre `fetchDeBuzon`). `autorizar` recibe un `fetch` falso para token y perfil. El único `fetch` real es el del «navegador» del test hacia el `redirect_uri` en `127.0.0.1`. `esperar` se inyecta y solo anota los ms: ningún test duerme más que el `espera` corto (≤ 200 ms) del caso `tiempo_agotado`.
- **Spawn.** Los tests con `spawnSync(process.execPath, ['src/recibir.ts' | 'src/autorizar-gmail.ts', …], { cwd: INTAKE, encoding: 'utf8', env })` usan un `env` copiado de `process.env` sin ninguna clave que empiece con `GMAIL_` y sin `INTAKE_BASE`, más lo que el caso defina explícitamente. Todos terminan antes de cualquier pedido HTTP.
- **Datos.** Direcciones solo `@empresa.test`, armadas con `eml()` de `test/ayudas.ts`. Credenciales de prueba: `id-cliente-de-prueba`, `secreto-de-prueba-no-real`, `refresh-de-prueba-no-real`, `acceso-de-prueba-no-real` y `codigo-de-prueba`. El test de CA-G30 arma los prefijos prohibidos por concatenación (por ejemplo `'GOC' + 'SPX-'`) para no encontrarse a sí mismo.
- Los archivos de credenciales de prueba se crean con `writeFileSync(ruta, json, { mode: 0o600 })`, y los de permisos abiertos con `chmodSync(ruta, 0o644)`.
- Igualdad de resultados con `assert.equal(JSON.stringify(a), JSON.stringify(b))`.

### 9.1 `test/buzon-falso.ts`

```ts
export class BuzonFalso implements ClienteGmail {
  porPagina = 100;
  minimoValido = 0;                              // historial(desde) con Number(desde) < minimoValido lanza HistorialVencido
  fallarEn: string | null = null;                // mensajeRaw(fallarEn) lanza this.error()
  error: () => Error = () => new Error('fallo de prueba');
  llamadas: string[] = [];                       // 'profile' | `history ${desde} ${pagina ?? '-'}` | `list ${cota}` | `get ${id}`
  agregar(id: string, contenido: Uint8Array | string, labelIds?: string[], o?: { padding?: boolean }): void; // labelIds por defecto ['INBOX']
  etiquetar(id: string, labelIds: string[]): void;   // nuevo registro de historial para un id existente y reemplaza sus etiquetas
  borrar(id: string): void;                           // mensajeRaw(id) pasa a dar null; recientes ya no lo lista
  // ClienteGmail
}
```

- El `historyId` arranca en `1000`, y cada `agregar` o `etiquetar` suma 1 y crea un registro `{ hid, id }`.
- `historyIdActual()` devuelve el `historyId` actual.
- `historial(desde, pagina)` devuelve los ids de los registros con `hid > Number(desde)`, **sin filtrar por etiqueta** (así se prueba el filtro de `sincronizar`). La paginación es por desplazamiento: `pagina` es el índice en texto. `historyId` es el actual y `siguiente` aparece si quedan registros.
- `recientes(cota)`: ids con `INBOX` no borrados, del más nuevo al más viejo, `slice(0, cota)`, con `hayMas` = total > cota.
- `raw` se guarda como `Buffer.from(contenido).toString('base64url')`. Con `padding: true` se guarda en base64url con `=` final (`toString('base64').replaceAll('+', '-').replaceAll('/', '_')`).

`fetchDeBuzon(b: BuzonFalso, o?: { snippet?: string; fallas?: Response[] }): typeof fetch` traduce a la API real:
- `POST` de token → `200 { access_token: 'acceso-de-prueba-no-real', expires_in: 3599, token_type: 'Bearer' }`.
- `GET …/profile` → `{ emailAddress: 'legales@empresa.test', historyId }`.
- `GET …/history` → `{ history: [{ id, messagesAdded: ids.map((id) => ({ message: { id, threadId: id } })) }], historyId, nextPageToken? }`, o 404 si `historial` lanza `HistorialVencido`.
- `GET …/messages` → `{ messages: [{ id, threadId }], nextPageToken: hayMas ? 'mas' : undefined }`.
- `GET …/messages/<id>?format=raw` → `{ id, threadId: id, labelIds, snippet: o.snippet ?? '', raw }`, o 404 si da `null`.
- Mientras `o.fallas` tenga elementos, cada GET a Gmail devuelve y saca el primero.
- Cualquier otra URL lanza `Error('URL no prevista')`.

`envSinGmail(extra: Record<string, string> = {}): NodeJS.ProcessEnv`: copia `process.env` sin las claves que empiezan con `GMAIL_` ni `INTAKE_BASE`, y le agrega `extra`. Es el único `env` que usan los `spawnSync` de este issue.

Ayudas compartidas por los tests (para no copiarlas entre archivos `.test.ts`):
- `demo()`: los 12 `.eml` de `fixtures/bandeja-demo/correo/` en orden alfabético, como `{ id, contenido }` con el nombre sin extensión como id.
- `correo(id, hora = '10:00', de = 'laura.gomez@empresa.test')`: un pedido de NDA válido armado con `eml()`; `roto`: un mail sin `From` (da `sin_remitente`).
- `navegador(url, cambiar?)`: vuelve al `redirect_uri` en `127.0.0.1` con el `state` de la URL y `code=codigo-de-prueba`; devuelve `{ estado, texto }` y nunca rechaza (un fallo da estado 0).
- `fetchGoogle({ canje?, perfil? })`: `fetch` falso para el canje de token y el perfil que anota cada pedido en `pedidos`; cualquier otra URL lanza `Error('URL no prevista')`.

## 10. Criterios de aceptación → tests

| CA | Tipo | Archivo | Test |
|---|---|---|---|
| CA-G1 | unit (loopback) | `test/oauth.test.ts` | `CA-G1: la URL lleva PKCE S256, state, login_hint, scope gmail.readonly y redirect a 127.0.0.1, y se ignoran pedidos sin parámetros` |
| CA-G1 | unit (loopback) | `test/oauth.test.ts` | `CA-G1: el servidor de loopback escucha solo en 127.0.0.1` (en Linux: conecta por 127.0.0.1 y es rechazado por 127.0.0.2) |
| CA-G2 | unit (loopback) | `test/oauth.test.ts` | `CA-G2: con consentimiento, scope y cuenta correctos devuelve el refresh token y la página no repite parámetros` |
| CA-G2 | E2E en proceso | `test/autorizar-gmail.test.ts` | `CA-G2: autorizar-gmail guarda clientId, clientSecret y refreshToken con modo 0600 e imprime solo la URL y la ruta` |
| CA-G3 | unit (loopback) | `test/oauth.test.ts` | `CA-G3: state distinto, rechazo, error de canje, sin refresh token, scope extra, cuenta distinta o tiempo agotado lanzan AutorizacionFallida` |
| CA-G3 | E2E en proceso | `test/autorizar-gmail.test.ts` | `CA-G3: si la autorización falla no se crea ni cambia el archivo de credenciales` |
| CA-G4 | E2E (spawn + en proceso) | `test/autorizar-gmail.test.ts` | `CA-G4: sin --cuenta, con opciones desconocidas o sin ruta de credenciales sale con 1; un destino inválido o sin client id falla antes de abrir el servidor` |
| CA-G5 | unit | `test/credenciales.test.ts` | `CA-G5: cada valor sale de su variable y, si falta, del archivo de --credenciales o GMAIL_CREDENCIALES; sin ruta ni variables lanza CredencialesInvalidas` |
| CA-G5 | unit | `test/credenciales.test.ts` | `CA-G5: leerCliente acepta un archivo inexistente si las variables alcanzan` |
| CA-G6 | unit | `test/credenciales.test.ts` | `CA-G6: un archivo dentro del repo, que no es regular, con permisos abiertos o con JSON inválido se rechaza sin mostrar su contenido` |
| CA-G7 | unit | `test/credenciales.test.ts` | `CA-G7: guardarCredenciales escribe 0600 por temporal y rename, reemplaza el anterior y rechaza destinos dentro del repo o en carpetas inexistentes` |
| CA-G8 | unit | `test/rutas.test.ts` | `CA-G8: dentroDelRepo reconoce la raíz y sus subcarpetas y rechaza rutas de afuera, también con prefijo parecido` |
| CA-G8 | estático | `test/rutas.test.ts` | `CA-G8: store.ts y credenciales.ts usan dentroDelRepo y no calculan la raíz del repo por su cuenta` |
| CA-G8 | existentes | `test/store.test.ts` | `CA-S2: …` (los dos tests actuales, sin cambios) |
| CA-G9 | unit | `test/gmail.test.ts` | `CA-G9: primera corrida sin cursor guarda el historyId actual y no lee mensajes` |
| CA-G10 | unit | `test/gmail.test.ts` | `CA-G10: con cursor recorre todas las páginas y guarda mensajes y cursor en una sola tanda` |
| CA-G10 | unit | `test/gmail.test.ts` | `CA-G10: sin novedades no escribe; si solo avanzó el historyId guarda el cursor` |
| CA-G11 | unit | `test/gmail.test.ts` | `CA-G11: solo se leen mensajes con INBOX; enviados, spam, papelera y borrados cuentan como omitidos y un id repetido se pide una vez` |
| CA-G11 | unit | `test/gmail-http.test.ts` | `CA-G17: arma los pedidos a Gmail y al endpoint de token, reusa el access token y no propaga snippet` (cubre `labelId=INBOX`, `messageAdded` y `labelAdded`) |
| CA-G12 | unit | `test/gmail.test.ts` | `CA-G12: con el historyId vencido resincroniza los 500 más recientes con el historyId tomado antes de listar` |
| CA-G13 | unit | `test/gmail.test.ts` | `CA-G13: --importar sin cursor lee los n más recientes e informa el tope; con cursor lanza ImportacionConCursor sin llamar a Gmail` |
| CA-G13 | E2E en proceso | `test/recibir.test.ts` | `CA-G13: --importar vale solo en la primera vuelta del bucle` |
| CA-G14 | unit | `test/gmail.test.ts` | `CA-G14: un mail ilegible queda como error gmail:<id> y el cursor avanza; sin Message-ID el idOrigen es eml:gmail:<id>` |
| CA-G15 | unit | `test/gmail.test.ts` | `CA-G15: un mail que vuelve a aparecer da ya_procesado y no cambia el resultado` |
| CA-G16 | unit | `test/gmail.test.ts` | `CA-G16: un fallo a mitad de la tanda no guarda nada ni mueve el cursor y la corrida siguiente guarda todo` |
| CA-G17 | unit | `test/gmail-http.test.ts` | `CA-G17: arma los pedidos a Gmail y al endpoint de token, reusa el access token y no propaga snippet` |
| CA-G18 | unit | `test/gmail-http.test.ts` | `CA-G18: 429, 5xx, 403 por tasa y errores de red se reintentan con backoff 1, 2, 4 y 8 s más jitter, hasta 5 intentos` |
| CA-G18 | unit | `test/gmail-http.test.ts` | `CA-G18: cada pedido lleva su propio tiempo máximo, que vence como error de red sin abortar la señal del proceso` |
| CA-G18 | unit | `test/gmail-http.test.ts` | `CA-G18: una señal abortada corta sin reintentar` |
| CA-G19 | unit | `test/gmail-http.test.ts` | `CA-G19: 401 refresca una vez; invalid_grant da refresh_invalido; cuota diaria, permiso y otros 4xx no se reintentan; 404 según el método` |
| CA-G20 | unit | `test/gmail-http.test.ts` | `CA-G20: los mensajes de ErrorGmail son códigos de una lista cerrada sin cuerpo, token ni credenciales` |
| CA-G21 | E2E (spawn) | `test/recibir.test.ts` | `CA-G21: argumentos inválidos imprimen el uso y salen con 1 sin crear la base` |
| CA-G22 | E2E (spawn + en proceso) | `test/recibir.test.ts` | `CA-G22: sin base o sin credenciales sale con 1, nombra las variables y no crea la base` |
| CA-G23 | E2E en proceso | `test/recibir.test.ts` | `CA-G23: --una-vez imprime la línea de informe y el resumen del estado acumulado` |
| CA-G23 | unit | `test/recibir.test.ts` | `CA-G23: lineaInforme da el formato exacto para los cuatro modos y el tope` |
| CA-G24 | E2E en proceso | `test/recibir.test.ts` | `CA-G24: en bucle espera el intervalo, calla las vueltas sin novedades, reintenta errores transitorios y corta con los demás` |
| CA-G25 | E2E en proceso | `test/recibir.test.ts` | `CA-G25: una señal durante la tanda o la espera corta con 0 sin guardar la tanda a medias` |
| CA-G24, CA-G25 | E2E en proceso | `test/recibir.test.ts` | `CA-G24, CA-G25: la base se abre una sola vez por proceso y se cierra al terminar, al cortar o ante un error` |
| CA-G26 | E2E en proceso | `test/recibir.test.ts` | `CA-G26: con --una-vez un error sale con 1 y solo muestra códigos; --importar con cursor es error de uso` |
| CA-G27 | E2E | `test/gmail.e2e.test.ts` | `CA-G27: cada correo de la demo servido como raw da el mismo MensajeEntrante que leerBandeja, con y sin padding` |
| CA-G27 | E2E | `test/gmail.e2e.test.ts` | `CA-G27: los 12 correos en orden alfabético o inverso y en páginas de 1, 5 o 100 dan el mismo resultado que procesarBandeja y releer da 0 entradas` |
| CA-G28 | E2E | `test/privacidad.test.ts` | `CA-G28: la salida y los errores de recibir no contienen cadenas sensibles, credenciales ni el access token` |
| CA-G29 | E2E | `test/privacidad.test.ts` | `CA-G29: la salida de autorizar-gmail no contiene el refresh token, el código, el client secret ni el access token` |
| CA-G30 | estático | `test/privacidad.test.ts` | `CA-G30: src/ y test/ no tienen prefijos de secretos reales de Google, fuentes/ y rutas.ts no usan console y gmail.ts no carga node:sqlite` |
| CA-G30 | existentes | `test/cli.test.ts` | `CA-S16: intake.ts, cli.ts, reporte.ts y resumen.ts no importan node:sqlite ni store.ts` |
| CA-G31 | estático | `test/privacidad.test.ts` | `CA-G31: los tests de Gmail usan solo direcciones @empresa.test y los spawn no heredan variables GMAIL_` |
| CA-G32 | unit | `test/docs.test.ts` | `CA-G32: el README explica la app interna, qué pedirle a IT, cómo autorizar, las variables y cómo correr recibir` |
| CA-G33 | unit | `test/autorizar-gmail.test.ts` | `CA-G33: package.json define recibir y autorizar-gmail y no suma dependencias` |
| CA-G34 | existentes | todos | los 213 tests actuales sin cambios, `npm run typecheck` y las verificaciones de abajo |

Detalle de lo que verifica cada test que no es obvio por su nombre:
- **CA-G1:** `code_challenge === sha256(verifier).base64url`. El verifier se lee del cuerpo del canje en el `fetch` falso y tiene 64 caracteres. Antes del callback bueno, el «navegador» pide `/favicon.ico` y recibe 404.
- **CA-G3 (oauth):** un caso por fila de la tabla de CA-G3. En `state_distinto` y `consentimiento_rechazado` el `fetch` falso registra 0 llamadas. `tiempo_agotado` usa `espera: 100`.
- **CA-G4:** spawn para el uso (`[]`, `['--cuenta', 'sin-arroba']`, `['--cuenta', 'legales@empresa.test', '--x']`, `['--cuenta', 'legales@empresa.test']` sin `GMAIL_CREDENCIALES`). En proceso para un destino dentro del repo (`fileURLToPath(new URL('../gmail-prueba.json', import.meta.url))`), una carpeta inexistente y la falta de client id. En esos casos `salida` queda vacía (no se imprimió la URL), el `fetch` falso tiene 0 llamadas y no se creó ningún archivo.
- **CA-G10 (una tanda):** el destino es un espía `{ leerCursor: (f) => store.leerCursor(f), procesarNuevos: (t) => { tandas.push(t); return store.procesarNuevos(t); } }`, con `tandas.length === 1`.
- **CA-G12:** `llamadas` tiene `'profile'` antes de `'list 500'`, y el cursor guardado es el `historyId` de ese `'profile'`.
- **CA-G16:** `fallarEn` = id del séptimo. `assert.rejects`. El cursor no cambia, `leerResultado().pedidos.length === 0` y `leerErroresLectura()` queda igual.
- **CA-G18:** con `azar: () => 0`, las esperas son `[1000, 2000]` para 429→503→200, y `[1000, 2000, 4000, 8000]` con 5×500 (mensaje `Gmail: cuota_o_servidor (HTTP 500)`). Con `azar: () => 0.5` la primera espera es 1500. 5 `fetch` que lanzan dan `Gmail: red`. Una `DOMException` de tipo `TimeoutError` se trata como red.
- **CA-G20:** los cuerpos de error del `fetch` falso traen `Asunto: NDA con Acme Logística S.A.`, los valores de las credenciales de prueba y un reason inventado (`motivoRaro`). `message` y `stack` no contienen ninguno. Un 409 con el reason inventado da exactamente `Gmail: http (HTTP 409)`.
- **CA-G23 (resumen):** la salida de la segunda corrida es `[lineaInforme, resumen(armarReporte({ mensajesLeidos: Σ pedido.mensajes.length, erroresLectura: store.leerErroresLectura(), resultado: store.leerResultado(), esperado: null }))]`, calculado después sobre la misma base. Incluye `gmail:roto: sin_remitente`.
- **CA-G24:** `esperar` es un espía que anota los ms y, según el número de llamada, prepara la vuelta siguiente:
  1. agrega el mail A;
  2. agrega el mail B con `fallarEn = 'B'` y `buzon.error = () => new ErrorGmail('red', null)`;
  3. pone `fallarEn = null`;
  4. no hace nada;
  5. aborta el `AbortController`.

  Resultado esperado:
  - stdout tiene informe y resumen para las vueltas 1 (inicial), 2 (A) y 4 (B), nada para la 5, y termina con `CORTE`;
  - stderr es exactamente `['Gmail: red; se reintenta en 60 s']`;
  - las esperas son cinco de `60000`, y con `--intervalo 10`, de `10000`;
  - `crearCliente` se llamó una vez y el código es 0;
  - en otro caso, `ErrorGmail('permiso', 403)` en la vuelta 2 corta con 1.
- **CA-G25:** en un caso, `buzon.error = () => { ac.abort(); return new DOMException('corte', 'AbortError'); }` en el séptimo mail: código 0, la última línea de stdout es `CORTE` y, al reabrir la base, el cursor y los pedidos son los de antes. En el otro caso, el abort ocurre dentro de `esperar`: código 0 y `CORTE`.
- **CA-G26:** con `--una-vez` y `ErrorGmail('red', null)`: código 1, stderr `['Gmail: red']` y el cursor sin cambio. Un `TypeError('Asunto: NDA con Acme Logística S.A.')` lanzado por el buzón da stderr `['Error inesperado: TypeError']`. `--importar 5` con cursor da 1 y el mensaje de `ImportacionConCursor`, con `buzon.llamadas` vacío.
- **CA-G28:**
  - `crearCliente = (cred, señal) => crearClienteGmail(cred, { fetch: fetchDeBuzon(buzon, { snippet: <asunto de m01> }), esperar: async () => {}, señal })`;
  - las variables `GMAIL_*` tienen los valores de prueba;
  - hay tres corridas `--una-vez`: inicial, los 12 correos más uno ilegible (sin `From`, con asunto y cuerpo con texto propio), y una con `fallas` de 5×500 cuyo cuerpo tiene una línea de m01;
  - las listas son `cadenasSensibles(correos, store.leerResultado())` más las líneas del ilegible, el snippet y los 4 valores de prueba.
- **CA-G30:**
  - recorre `src/**/*.ts` y `test/**/*.ts` con `readdirSync(…, { recursive: true })` buscando los 4 prefijos;
  - `src/fuentes/*.ts` y `src/rutas.ts` no matchean `/\bconsole\./`;
  - `src/fuentes/gmail.ts` no contiene `node:sqlite` y toda línea que menciona `store.ts` empieza con `import type`.
- **CA-G31:**
  - En `test/buzon-falso.ts` y `test/{rutas,credenciales,gmail,gmail-http,gmail.e2e,recibir,oauth,autorizar-gmail}.test.ts`, toda dirección que matchea `/[\w.+-]+@[\w-]+(\.[\w-]+)+/g` termina en `@empresa.test`.
  - `envSinGmail()` (§9.1), con `process.env.GMAIL_PRUEBA` definida temporalmente, devuelve un objeto sin esa clave y sin `INTAKE_BASE`.
  - `recibir.test.ts` y `autorizar-gmail.test.ts` contienen `envSinGmail(` y no contienen `process.env` dentro de un `spawnSync`. El chequeo es textual: ninguna línea tiene a la vez `spawnSync` y `process.env`, y no aparece `...process.env`.
- **CA-G32:** el README contiene `Recepción desde Gmail`, `npm run autorizar-gmail`, `npm run recibir`, `--una-vez`, `--intervalo`, `--importar`, `--credenciales`, `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, `GMAIL_CREDENCIALES`, `gmail.readonly`, `Internal`, `Desktop app`, `IT`, `chmod 600`, `Recibidos`, `500`, `refresh_invalido`, `revocar` (sin distinguir mayúsculas) y `delegación de dominio`. No contiene `la lectura de Gmail (#14)`, y la línea de `[#14]` en «Pendiente» dice `hecho`.
- **CA-G33:** `scripts.recibir === 'node src/recibir.ts'`, `scripts['autorizar-gmail'] === 'node src/autorizar-gmail.ts'`, `Object.keys(dependencies)` es `['postal-mime']` y ningún `src/**/*.ts` contiene `googleapis` ni `google-auth-library`.

Verificación global: `cd intake && npm run typecheck && npm test` (213 + los nuevos) y `cd intake && npm start` igual que antes. Además:
- `git diff --exit-code -- intake/src/cli.ts intake/src/intake.ts intake/src/reporte.ts intake/src/resumen.ts intake/src/tipos.ts intake/src/lectores intake/fixtures intake/test/ayudas.ts .github docs .gitignore`;
- `git diff -- intake/test/privacidad.test.ts intake/test/docs.test.ts` solo muestra líneas agregadas;
- `git status --porcelain` solo muestra los archivos de §8, y `git status --porcelain --ignored | grep -E '\.(sqlite|db)|gmail.*\.json'` sale vacío.
