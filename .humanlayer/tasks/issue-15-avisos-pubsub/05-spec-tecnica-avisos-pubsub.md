---
task: issue-15-avisos-pubsub
type: spec-tecnica
revision: 4
repo: legales-pedidos
fuentes: 04-spec-funcional-avisos-pubsub.md (CA-P1…CA-P25), 03-design-discussion-avisos-pubsub.md (decisiones 1–38, revisión 4), 02-research-avisos-pubsub.md
---

# Spec técnica: ciclo de avisos de Gmail por Pub/Sub pull (#15)

Rutas relativas a `intake/`. Node local 24.23.0 (`engines` pide `>=26` y no cambia). Sin dependencias nuevas (decisión 1).

**Revisión 4 (sin ninguna conexión).** Esta spec describe el **estado final** de la PR: solo el ciclo `correrContinuo` de `src/fuentes/gmail-avisos.ts`, sus dobles y sus tests. §8 lista el **delta** archivo por archivo sobre lo commiteado (HEAD `f510a67`, **297** tests en verde, que incluye el cableado en `recibir`). El resultado esperado es **291** tests. **`src/recibir.ts` vuelve idéntico a `main`.** **#15 no se cierra** (`Refs #15`). El cableado retirado (variables, `crearAvisos`, falla cerrada, README) está en el árbol de `f510a67`; el cliente real y OAuth, en el de `87e9194` (ver Apéndice).

## 1. Forma de los datos

El cambio cruza **un solo límite**: quien llama (`Continuo`) ↔ `correrContinuo`. En esta PR quien llama son los tests; el límite con `recibir` y el de la conexión real con Google desaparecen (decisión 33). Estado nuevo persistido: **ninguno**. Estado en memoria: el de `correrContinuo` (`proximaRenovacion`, `proximoRespaldo`, `cuentaPropia`). El cursor y las tablas son de #14/#13.

**Límite 1 · quien llama ↔ ciclo** (sin cambios, diseño «Dos formas consideradas»):
- **A (elegida): `gmail-avisos.ts` es dueño del ciclo y recibe `sincronizar(): Promise<boolean>`.** `correrContinuo(c)` decide cuándo sincronizar, confirmar y renovar. Quien llama solo le pasa cómo sincronizar e informar, el suscriptor y el cliente de watch.
- **B (descartada): quien llama conserva el bucle y consulta `avisos.siguiente(): Promise<{ motivo, confirmar() }>`.** Dos dueños de «una sola sincronización a la vez»; quien llama tendría que acordarse de `confirmar()` en el orden correcto.
- **Motivo:** A deja un solo dueño del ritmo y del `ack`, elimina la concurrencia en vez de protegerla con un candado y obliga a quien llama a saber menos.

**Forma del `topic` (revisión 4, decisión 34):**
- **A (elegida): `Continuo.topic: string` opaco**, que el ciclo pasa tal cual a `ClienteWatch.watch`. Cero cambios en el ciclo y en los tests de watch.
- **B (descartada por ahora): `ClienteWatch.watch()` sin argumento**, con el topic dentro del cliente. Un dueño menos del topic, pero cambia la interfaz, `BuzonFalso.watch` (`watches: string[]`) y tres tests.
- **Motivo:** el ciclo no interpreta el topic: no hay estado ni formato compartido. Quien arme el `Continuo` lo arma.

| Estado | Dueño | Quién lo lee |
|---|---|---|
| Ritmo del ciclo, orden pull → sync → ack, plazos de renovación y respaldo | `fuentes/gmail-avisos.ts` (`correrContinuo`), solo variables locales | nadie más |
| Cursor `gmail` y tanda | `fuentes/gmail.ts` vía `procesarNuevos` (sin cambios) | `fuentes/gmail.ts` |
| Topic | quien arma el `Continuo` (en esta PR, los tests, con `TOPIC_PRUEBA`) | `ClienteWatch.watch` |
| Salida por consola | quien llama (por `salida` y `error` inyectables) | — |

```mermaid
flowchart LR
  T["tests (quien llama)"] -->|"correrContinuo({ topic, sincronizar, suscriptor, watch… })"| AV["fuentes/gmail-avisos.ts"]
  AV -->|"watch.cuenta / watch.watch"| BF["BuzonFalso"]
  AV -->|"pull / ack"| SF["SuscriptorFalso"]
  AV -->|"sincronizar()"| V["test/vuelta-de-prueba.ts"]
  V --> S["fuentes/gmail.ts · sincronizar()"] --> ST[("store.ts real")]
  S --> C["BuzonFalso o crearClienteGmail sobre fetchDeBuzon"]
```

`recibir.ts` no aparece: no usa el ciclo.

## 2. Interfaces (congeladas)

Mismas convenciones que #14: clases de error con `override name = '<Clase>'` como campo, sin `enum` ni parameter properties, imports con `.ts` e `import type` para tipos. Sin `console` fuera de `recibir.ts`.

### 2.1 `src/fuentes/gmail-avisos.ts` (ya existe; el delta es solo borrar)

Queda así:

```ts
import { errorInesperado } from '../errores.ts';

export const PULL_MAX = 100;
export const RENOVACION_MS = 24 * 60 * 60 * 1000;
export const PAUSA_VACIO_MS = 1_000;
export const PAUSA_FALLA_MS = 10_000;
export const TOPE_PULL_MS = 30_000;

export interface Aviso { emailAddress: string; historyId: string }                 // historyId: solo dígitos

export type CodigoErrorPubSub = 'red' | 'cuota_o_servidor' | 'no_autorizado' | 'permiso' | 'no_existe' | 'http';
export class ErrorPubSub extends Error {
  override name = 'ErrorPubSub';
  codigo: CodigoErrorPubSub;
  estado: number | null;
  transitorio: boolean;                                                            // codigo === 'red' || codigo === 'cuota_o_servidor'
  constructor(codigo: CodigoErrorPubSub, estado: number | null);                   // message = `Pub/Sub: ${codigo}` + (estado === null ? '' : ` (HTTP ${estado})`); sin cause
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
export interface Continuo {
  topic: string;                                                                   // opaco: se pasa tal cual a watch.watch (p. ej. 'projects/<p>/topics/<t>')
  intervaloMs: number;                                                             // respaldo y reintento de watch
  suscriptor: Suscriptor; watch: ClienteWatch;
  sincronizar(): Promise<boolean>;                                                 // true = tanda guardada; false = falla transitoria ya informada (o corte); lanza = fatal
  ahora(): number; esperar(ms: number, señal: AbortSignal): Promise<void>;
  salida(texto: string): void; error(texto: string): void; señal: AbortSignal;
}

export function decodificarAviso(data: string): Aviso | null;                      // null = ilegible
export function topeDePull(restoMs: number): number;                               // min(max(restoMs, 1000), TOPE_PULL_MS)
export function correrContinuo(c: Continuo): Promise<void>;                        // vuelve solo al abortar la señal; lanza ante un error fatal
```

Se **borran** de este archivo: `VARIABLES_AVISOS`, `ConfigAvisosInvalida`, `ConfigAvisos`, `leerConfigAvisos`, `topicCompleto`, la constante `NOMBRE_VALIDO`, `AvisosNoConectados` y `ConexionAvisos`. Todo lo demás (cuerpos de `decodificarAviso`, `topeDePull`, `correrContinuo`, `ErrorPubSub`) **no cambia**.

`gmail-avisos.ts` no importa nada de `gmail-http.ts`: decide «transitorio» por la propiedad `transitorio: boolean` que tienen `ErrorGmail` y `ErrorPubSub`. Solo `errorInesperado` como import.

### 2.2 `src/recibir.ts`

**Sin cambios: idéntico a `main`** (`git restore --source=main -- intake/src/recibir.ts`). No importa nada de `gmail-avisos.ts`, no lee `GMAIL_PUBSUB_*`, no tiene `crearAvisos` ni `ahora`. Sus exportaciones (`USO`, `CORTE`, `lineaInforme`, `leerArgumentos`, `recibir`, `DependenciasRecibir` de #14) no cambian. `lineaInforme` es la única que usan los tests nuevos.

### 2.3 Retirado respecto de HEAD `f510a67`

| Archivo | Acción |
|---|---|
| `src/recibir.ts` | `git restore --source=main` |
| `test/recibir-avisos.test.ts` | borrar (11 tests; ver §10) |
| `README.md` | `git restore --source=main` y una línea de «Pendiente» (§7) |

Los archivos del cliente real (`pubsub-http.ts`, `gmail-http.ts`, `oauth.ts`, `autorizar-gmail.ts` y sus tests) ya volvieron a `main` en la revisión 3: no se tocan.

## 3. Datos y migraciones

- **No hay tablas ni migraciones.** La expiración del watch vive en memoria y en la línea de log. El cursor sigue siendo la fila `cursores('gmail', …)` de #13.
- **Rollback.** El código de esta PR no ejecuta nada en producción: solo un módulo que ningún comando importa. No hay watch ni mensajes retenidos que considerar.
- **Reentrega inocua.** Cualquier aviso reentregado (corte, error transitorio, plazo vencido) solo causa una sincronización que no encuentra nada nuevo.

## 4. Algoritmos

### 4.1 `decodificarAviso` y `topeDePull` (ya implementados, sin cambios)

`decodificarAviso(data)`: `''` → `null`; `JSON.parse(Buffer.from(data, 'base64').toString('utf8'))` (el `'base64'` de Node acepta el alfabeto estándar y el de URL), con `try/catch` → `null`; debe ser un objeto no arreglo con `emailAddress` string no vacío y `historyId` string de 1 a 20 dígitos (o entero seguro ≥ 0, que se pasa a string); si no → `null`. `topeDePull(r) = Math.min(Math.max(r, 1_000), TOPE_PULL_MS)`.

### 4.2 `correrContinuo(c)` (ya implementado, sin cambios)

Resumen del comportamiento que fija el código commiteado (la fuente de verdad es `src/fuentes/gmail-avisos.ts`):

1. `renovar(alArrancar = true)`: lee `cuenta()` una sola vez (en minúsculas), llama a `watch(c.topic)`, informa `watch: vigente hasta <ISO>` y fija la próxima renovación en `ahora() + 24 h`. Si falla: con la señal abortada vuelve; si es al arrancar y no es transitorio, **lanza**; si no, informa `<mensaje>; se reintenta en <seg> s` y reintenta en `intervaloMs`.
2. `sync()`: `c.sincronizar()` y luego `proximoRespaldo = ahora() + intervaloMs`.
3. Sincronización inicial; después, para siempre hasta abortar la señal: renovar si toca; `pull(100, señal propia con tope)`; un error transitorio de pull se informa (`; se reintenta en 10 s`), espera 10 s y, si venció el respaldo, sincroniza; un `TimeoutError` es pull vacío; otro error lanza.
4. Clasifica los mensajes (`decodificarAviso`; otra cuenta solo si `cuentaPropia !== null`), informa `avisos: N recibidos (historyId máx H)` y `avisos: N ignorados (código)` (primero `otra_cuenta`, después `ilegible`).
5. Sin propios y sin respaldo vencido: pull vacío → pausa 1 s; solo ignorables → los confirma. Si no, sincroniza; con la señal abortada vuelve; con `false` espera 10 s y sigue sin confirmar; con `true` confirma **solo** los `ackId` que ya tenía en la mano. `ack` transitorio se informa (`; los avisos se reentregarán`); no transitorio lanza.

### 4.3 `ErrorPubSub`

```ts
constructor(codigo, estado) {
  super(`Pub/Sub: ${codigo}` + (estado === null ? '' : ` (HTTP ${estado})`));
  this.codigo = codigo; this.estado = estado;
  this.transitorio = codigo === 'red' || codigo === 'cuota_o_servidor';
}
```
No se asigna `cause`.

## 5. Salida exacta

Líneas que el ciclo escribe en `Continuo.salida` (stdout cuando haya `recibir`) y en `Continuo.error` (stderr):

| Situación | Línea | Canal |
|---|---|---|
| watch (arranque y cada renovación exitosa) | `watch: vigente hasta <Date.toISOString()>` | salida |
| avisos propios en un pull | `avisos: <N> recibidos (historyId máx <H>)` | salida |
| avisos ignorados en un pull (una línea por código con N > 0; primero `otra_cuenta`, después `ilegible`) | `avisos: <N> ignorados (<código>)` | salida |
| fallo transitorio de watch o de la dirección; renovación fallida de cualquier tipo | `<mensaje>; se reintenta en <intervalo> s` (error ajeno: `Error inesperado: <name>[ (<code>)]`) | error |
| fallo transitorio de Pub/Sub al pedir | `<mensaje>; se reintenta en 10 s` | error |
| fallo transitorio de Pub/Sub al confirmar | `<mensaje>; los avisos se reentregarán` | error |
| errores fatales (watch al arrancar, Pub/Sub no transitorio, sincronización que lanza) | no se informan: **la promesa rechaza** y quien llama decide | — |

La línea de informe de cada sincronización la imprime quien llama (en los tests, `vuelta-de-prueba.ts`, con `lineaInforme`). Nunca se imprimen direcciones, `ackId`, nombres de recursos, tokens ni secretos.

## 6. Seguridad y privacidad

- **Sin red.** El código de esta PR no abre sockets ni hace pedidos y ningún comando lo ejecuta. La superficie de seguridad de hablar con Google (credenciales, scopes, permisos de `legales@`) queda **diferida** con la conexión real (diseño, decisiones 2, 21 a 23 y 26).
- **Sin superficie de entrada.** Un aviso es un dato no confiable: se decodifica con parseo defensivo, no se evalúa y su `historyId` solo se usa como dígitos en un log. Un aviso falso no puede hacer más que causar una sincronización inocua.
- **Logs:** solo `historyId`, cantidades, vencimiento y códigos (§5). De un error ajeno (sin `transitorio`) solo se muestra nombre y código. CA-P20 lo comprueba llamando a `correrContinuo` directo con el cliente de Gmail de #14 sobre `fetch` falso, `BuzonFalso`, `SuscriptorFalso` y una base temporal.
- **Reentrega at-least-once:** no se asume orden ni unicidad; la deduplicación por id de mensaje es de #14.
- **Sin secretos en el repo:** ningún valor de credencial real, ninguna clave PEM, ningún prefijo de secreto de Google (CA-P21, CA-G30).

## 7. README

Respecto de `main`, **una sola línea** cambia (la de `[#15]` en «Pendiente»). Procedimiento: `git restore --source=main -- intake/README.md` y reemplazar:

```
  [#15](https://github.com/ram4-dev/legales-pedidos/issues/15) avisos por Pub/Sub pull. La bandeja de demo sigue siendo la base de los tests: ningún test usa mails reales.
```
por
```
  [#15](https://github.com/ram4-dev/legales-pedidos/issues/15) avisos por Pub/Sub pull y renovación del watch (parcial: ciclo de avisos simulado en `src/fuentes/gmail-avisos.ts`, sin conexión a Google ni integración en `recibir`; sigue abierto). La bandeja de demo sigue siendo la base de los tests: ningún test usa mails reales.
```
No dice «hecho». No hay subsección de avisos, variables, `gcloud`, mensajes ni códigos de `recibir` (todo eso es de la PR de conexión). «Qué hace», «Qué pedirle a IT», «Estado persistente» y la tabla de comandos son los de `main`. Verificación: `git diff --stat main -- intake/README.md` da `1 insertion(+), 1 deletion(-)`.

## 8. Archivos (delta sobre HEAD `f510a67`, 297 tests)

| Archivo | Delta |
|---|---|
| `src/fuentes/gmail-avisos.ts` | borrar `VARIABLES_AVISOS`, `ConfigAvisosInvalida`, `ConfigAvisos`, `leerConfigAvisos`, `topicCompleto`, `NOMBRE_VALIDO`, `AvisosNoConectados`, `ConexionAvisos` (§2.1). Comentario de `Continuo.topic` |
| `src/recibir.ts` | `git restore --source=main` |
| `test/recibir-avisos.test.ts` | **borrar** (−11) |
| `test/gmail-avisos.e2e.test.ts` | **nuevo** (+6, §9.2) |
| `test/vuelta-de-prueba.ts` | **nuevo** (helper, §9.3) |
| `test/gmail-avisos.test.ts` | borrar `ENV`, `rechaza` y el test `CA-P13: leerConfigAvisos …` (−1); sacar `ConfigAvisosInvalida`, `leerConfigAvisos` y `topicCompleto` de los imports |
| `test/suscriptor-falso.ts` | borrar `CONFIG_PRUEBA`; quedan `TOPIC_PRUEBA`, `AvisoPrueba`, `SuscriptorFalso`, `RelojFalso`, `relojFalso` |
| `test/privacidad.test.ts` | CA-P16, CA-P20 y CA-P21 adaptados (§10) |
| `test/docs.test.ts` | CA-P23 reescrito (§10) |
| `README.md` | §7 |
| `test/buzon-falso.ts` | **sin cambios** (queda con `cuenta()`/`watch()`) |

Idénticos a `main` (incluidos): `src/recibir.ts`, `test/recibir.test.ts`, `src/cli.ts`, `src/intake.ts`, `src/reporte.ts`, `src/resumen.ts`, `src/tipos.ts`, `src/store.ts`, `src/rutas.ts`, `src/errores.ts`, `src/lectores/`, `src/fuentes/gmail.ts`, `src/fuentes/gmail-http.ts`, `src/fuentes/credenciales.ts`, `src/fuentes/oauth.ts`, `src/autorizar-gmail.ts`, `test/ayudas.ts`, `test/credenciales.test.ts`, `test/gmail-http.test.ts`, `test/oauth.test.ts`, `test/autorizar-gmail.test.ts`, `package.json`, `fixtures/`, `.gitignore`, `.github/workflows/`, `docs/`.

## 9. Restricciones de tests

- `node:test` + `node:assert/strict`. Bases y archivos en `mkdtemp(join(tmpdir(), 'avisos-'))`, borrados en `finally`. Cada corrida cierra su store.
- **Sin red ni sueño.** `correrContinuo` recibe `suscriptor` (`SuscriptorFalso`), `watch` (`BuzonFalso`), `ahora` y `esperar` del reloj falso: el tiempo avanza a mano y ningún test duerme. El único temporizador real es el `AbortSignal.timeout(topeDePull(…))` de `correrContinuo` (≥ 1 s, sin referencia viva): los dobles responden al instante, así que nunca vence.
- **Fin del ciclo.** Todo test que corre `correrContinuo` corta abortando un `AbortController` desde un gancho (`antesDePull`, `alEsperar`, `alGuardar`). El reloj falso y el suscriptor falso lanzan `Error('bucle sin fin')` pasadas 2000 llamadas.
- **Datos.** Direcciones solo `@empresa.test`. Los mails de `BuzonFalso` salen de `demo()` o de `correo(id)`. Constantes: `TOPIC_PRUEBA`, `ack-de-prueba-<n>`. En CA-P20, las credenciales de Gmail de prueba (`id-cliente-de-prueba`, `secreto-de-prueba-no-real`, `refresh-de-prueba-no-real`; el access token de prueba lo devuelve `fetchDeBuzon`).
- **Sin variables de entorno de Pub/Sub, sin credenciales de Pub/Sub, sin claves ni PEM.** Ningún test nuevo usa `spawnSync` ni `process.env`.
- Igualdad de resultados con `assert.equal(JSON.stringify(a), JSON.stringify(b))`.

### 9.1 `test/suscriptor-falso.ts` (queda así)

Se borra solo `CONFIG_PRUEBA`. Quedan `TOPIC_PRUEBA = 'projects/proyecto-de-prueba/topics/topic-de-prueba'`, `AvisoPrueba`, `SuscriptorFalso` (`antesDePull`, `maximos`, `señales`, `acks`, `fallas.{pull,ack}`, `publicar`, `reentregar`, `pendientes`, `pull`, `ack`), `RelojFalso` y `relojFalso`.

### 9.2 `test/gmail-avisos.e2e.test.ts` (nuevo)

Prueba de integración del ciclo con la base real. Importa `correrContinuo`, `abrirStore`, `leerBandeja`, `procesarBandeja`, `FUENTE`, `BuzonFalso`, `correo`, `demo`, `SuscriptorFalso`, `relojFalso`, `TOPIC_PRUEBA`, `crearVuelta`.

Harness `conCiclo(fn)`:

```ts
interface Corrida { salida: string[]; error: string[]; rechazo: unknown }          // rechazo: lo que lanzó correrContinuo (undefined si volvió)
interface Ciclo {
  base: string; buzon: BuzonFalso; sus: SuscriptorFalso; reloj: RelojFalso; bitacora: string[];
  ac: AbortController;                                                             // reasignable entre corridas
  correr(o?: { alGuardar?: () => void }): Promise<Corrida>;
}
```

`correr` abre `abrirStore(base)`; envuelve `store.procesarNuevos` para que, si la tanda trae mensajes, haga `bitacora.push('guardar')` y llame a `alGuardar` (antes de guardar); arma el `Continuo` con `topic: TOPIC_PRUEBA`, `intervaloMs: 60_000`, `suscriptor: sus`, `watch: buzon`, `sincronizar: crearVuelta({ cliente: buzon, destino: store, salida, error, señal: ac.signal, segundos: 60 })`, `ahora`/`esperar` del reloj, `salida`/`error` que juntan líneas y `señal: ac.signal`; captura el rechazo en `try/catch` y cierra el store en `finally`. `SuscriptorFalso` recibe `bitacora` para dejar `'pull'` y `'ack …'`. Helpers: `cursor(base)` (`leerCursor(FUENTE)`), `pedidos(base)` (`leerResultado().pedidos.length`), `resultado(base)` (`JSON.stringify(leerResultado())`), cada uno abriendo y cerrando su store.

### 9.3 `test/vuelta-de-prueba.ts` (nuevo)

```ts
import { ErrorGmail } from '../src/fuentes/gmail-http.ts';
import { sincronizar } from '../src/fuentes/gmail.ts';
import type { ClienteGmail, Destino } from '../src/fuentes/gmail.ts';
import { lineaInforme } from '../src/recibir.ts';

export interface OpcionesVuelta {
  cliente: ClienteGmail; destino: Destino; señal: AbortSignal; segundos: number;     // segundos: el del texto «se reintenta en N s»
  salida(texto: string): void; error(texto: string): void;
}
// Copia de prueba de la «vuelta» de recibir: una sincronización + informe. true = tanda guardada; false = falla transitoria informada o corte.
export function crearVuelta(o: OpcionesVuelta): () => Promise<boolean> {
  return async () => {
    try {
      const inf = await sincronizar(o.cliente, o.destino);
      if (inf.modo !== 'incremental' || inf.entradas.length > 0) o.salida(lineaInforme(inf));
      return true;
    } catch (e) {
      if (o.señal.aborted) return false;
      if (!(e instanceof ErrorGmail && e.transitorio)) throw e;
      o.error(`${e.message}; se reintenta en ${o.segundos} s`);
      return false;
    }
  };
}
```

Es el único lugar de `test/` que importa `recibir.ts` además de los tests de `recibir`; solo usa `lineaInforme`. No imprime el resumen (`resumen(reporteDe(...))`): su privacidad ya la cubre CA-G28.

## 10. Criterios de aceptación → tests

Estado entre paréntesis: **igual** = ya existe y no cambia; **cambia** = se adapta; **nuevo**; **se va** = se borra. Total esperado: **291** tests (ver «Cuenta»).

| CA | Tipo | Archivo | Test | Estado |
|---|---|---|---|---|
| CA-P1 | unit | `test/gmail-avisos.test.ts` | `CA-P1: al arrancar lee la cuenta, llama a watch con el topic, imprime el vencimiento y sincroniza antes del primer pull` | igual |
| CA-P1, CA-P4 | integración | `test/gmail-avisos.e2e.test.ts` | `CA-P1, CA-P4: el ciclo hace el watch, la sincronización inicial y, ante un aviso, guarda los 12 correos de la demo y recién después confirma` | **nuevo** (reubica el de `recibir-avisos`) |
| CA-P2 | unit | `test/gmail-avisos.test.ts` | `CA-P2: renueva el watch a las 24 h y no antes` | igual |
| CA-P3 | unit | `test/gmail-avisos.test.ts` | `CA-P3: un error no transitorio al arrancar corta; …`, `CA-P3: si cuenta() falló al arrancar, …`, `CA-P3: un error ajeno en una renovación …` | igual |
| CA-P4 | unit | `test/gmail-avisos.test.ts` | `CA-P4: un aviso propio dispara una sincronización y se confirma después de ella` | igual |
| CA-P5 | unit | `test/gmail-avisos.test.ts` | `CA-P5: si la sincronización devuelve false o lanza no se confirma nada` y `CA-P5 y CA-P12: si la señal se aborta durante la sincronización que devuelve true no se confirma el aviso en la mano` | igual |
| CA-P5 | integración | `test/gmail-avisos.e2e.test.ts` | `CA-P5: si guardar la tanda falla el ciclo rechaza sin confirmar y al volver a correrlo el aviso reentregado se guarda` y `CA-P5: un fallo transitorio de la sincronización no confirma, se informa y la reentrega guarda y confirma` | **nuevo** |
| CA-P5, CA-P12 | integración | `test/gmail-avisos.e2e.test.ts` | `CA-P5, CA-P12: si la señal llega durante la sincronización que guarda, no se confirma y la reentrega no duplica` | **nuevo** |
| CA-P6 | integración | `test/gmail-avisos.e2e.test.ts` | `CA-P6: avisos repetidos, reentregados y con historyId menor no duplican pedidos` | **nuevo** |
| CA-P7 | unit | `test/gmail-avisos.test.ts` | `CA-P7: una ráfaga de avisos hace una sola sincronización y se confirman todos` | igual |
| CA-P8 | unit | `test/gmail-avisos.test.ts` | `CA-P8: lo que llega durante la sincronización se atiende en una segunda y nunca hay dos a la vez` | igual |
| CA-P9 | unit | `test/gmail-avisos.test.ts` | `CA-P9: decodificarAviso …` y `CA-P9: los avisos de otra cuenta o ilegibles no sincronizan, …` | igual |
| CA-P10 | unit | `test/gmail-avisos.test.ts` | `CA-P10: sin avisos sincroniza cada intervalo …`, `CA-P10: topeDePull acota …`, `CA-P10: cada pull recibe una señal propia con tope …` | igual |
| CA-P10 | integración | `test/gmail-avisos.e2e.test.ts` | `CA-P10: sin avisos, el respaldo guarda un mail del que nunca hubo aviso y no confirma nada` | **nuevo** |
| CA-P11 | unit | `test/gmail-avisos.test.ts` | `CA-P11: un error transitorio de pull o de ack se informa y sigue; uno no transitorio corta` y `CA-P11: con Pub/Sub caído de forma sostenida el respaldo corre en cada intervalo` | igual |
| CA-P12 | unit | `test/gmail-avisos.test.ts` | `CA-P12: la señal corta el ciclo en el pull, durante la sincronización, en el watch y en las pausas sin confirmar` y `CA-P12: si la señal llega durante el ack, …` | igual |
| CA-P13 | — | — | **FUERA DE ESTA PR**: se va `CA-P13: leerConfigAvisos …` de `gmail-avisos.test.ts` y el de `recibir-avisos.test.ts` | se van |
| CA-P14 | existentes | `test/recibir.test.ts` | `CA-G21` a `CA-G26` (sin cambios porque `recibir.ts` es el de `main`); se va el `CA-P14` de `recibir-avisos.test.ts` | se va el de #15 |
| CA-P15 | — | — | **FUERA DE ESTA PR** (ya fuera desde la revisión 3) | — |
| CA-P16 | estático | `test/privacidad.test.ts` | `CA-P16: gmail-avisos.ts no abre listeners, no importa módulos de servidor ni oauth.ts` | **cambia**: solo `gmail-avisos.ts` |
| CA-P17 | — | — | **FUERA DE ESTA PR** | — |
| CA-P18 | unit | `test/gmail-avisos.test.ts` | `CA-P18: ErrorPubSub tiene un mensaje de código cerrado y solo red y cuota_o_servidor son transitorios` | igual |
| CA-P19 | — | — | **FUERA DE ESTA PR** | — |
| CA-P20 | integración | `test/privacidad.test.ts` | `CA-P20: la salida y los errores del ciclo no contienen contenido, direcciones, ackId, nombres de recursos ni credenciales` | **cambia** (ver detalle) |
| CA-P21 | estático | `test/privacidad.test.ts` | `CA-P21: los tests de avisos usan solo direcciones @empresa.test, no escriben claves privadas y no usan red` | **cambia** (ver detalle) |
| CA-P22 | estático | `test/privacidad.test.ts` | `CA-P22: package.json no suma dependencias y src/ no importa SDK de Google ni @google-cloud` | igual |
| CA-P23 | unit | `test/docs.test.ts` | `CA-P23: el README solo marca #15 como parcial y simulado, y no promete variables ni comandos de una conexión que no existe` | **cambia** (ver detalle) |
| CA-P24 | existentes | todos | los 260 tests anteriores a #15 sin cambios, `npm run typecheck` y las verificaciones de §10.1 | — |
| CA-P25 | — | — | **FUERA DE ESTA PR**: se va el test de `recibir-avisos.test.ts` | se va |

**Cuenta.** Partida **297** (260 anteriores + 37 de #15: `gmail-avisos` 21, `recibir-avisos` 11, `privacidad` 4, `docs` 1). Cambios: `recibir-avisos.test.ts` borrado **−11**; `CA-P13` de `gmail-avisos.test.ts` **−1**; `gmail-avisos.e2e.test.ts` **+6**. Final: **297 − 11 − 1 + 6 = 291** (260 anteriores + 31 de #15: `gmail-avisos` 20, `gmail-avisos.e2e` 6, `privacidad` 4, `docs` 1).

Detalle de lo que verifica cada test nuevo o que cambia (`p` = el `Ciclo` de §9.2; `reloj` = `relojFalso()`, `sus` = `SuscriptorFalso`; los demás tests «igual» se describen en el propio archivo). Los valores salen de un prototipo corrido contra el código actual:

- **E1 · CA-P1, CA-P4.** `sus.antesDePull`: en el pull 1 agrega los 12 de `demo()` a `buzon` y publica `{ historyId: '1012' }`; en el pull 2 aborta. `rechazo` `undefined`; `error` vacío; `buzon.watches` = `[TOPIC_PRUEBA]`. En `salida`, y en este orden: `watch: vigente hasta 2026-12-13T10:00:00.000Z`, `gmail inicial: historyId - -> 1000; 0 leídos (0 procesados, 0 ya procesados, 0 errores), 0 omitidos`, `avisos: 1 recibidos (historyId máx 1012)`, `gmail incremental: historyId 1000 -> 1012; 12 leídos (12 procesados, 0 ya procesados, 0 errores), 0 omitidos`. `sus.acks` = `[['ack-de-prueba-1']]`; `bitacora` = `['pull', 'guardar', 'ack ack-de-prueba-1', 'pull']`; cursor `'1012'`; `resultado(base)` igual a `JSON.stringify(procesarBandeja(correos))` con los 12 correos de `leerBandeja(DEMO)`.
- **E2 · CA-P5 (fallo al guardar).** Pull 1: agrega `correo('a')` y publica `1001`; pull 3 aborta. `alGuardar` lanza `new Error('fallo de prueba')` una vez. Primera corrida: `rechazo` es ese error, `sus.acks` vacío, cursor `'1000'`. Después `sus.reentregar()`, `p.ac = new AbortController()` y segunda corrida (con el mismo `alGuardar`, ya sin fallos): `rechazo` `undefined`, `sus.acks` = `[['ack-de-prueba-2']]`, cursor `'1001'`, `pedidos(base)` = 1, `sus.pendientes` = 0.
- **E3 · CA-P5 (fallo transitorio).** Pull 1: agrega `correo('a')`, `buzon.fallarEn = 'a'`, `buzon.error = () => new ErrorGmail('red', null)`, publica `1001`; pull 3 aborta. `reloj.alEsperar` en la espera 1: verifica `sus.acks` vacío, limpia `fallarEn` y llama a `sus.reentregar()`. `error` = `['Gmail: red; se reintenta en 60 s']`; `reloj.esperas` incluye `10_000`; `sus.acks` = `[['ack-de-prueba-2']]`; cursor `'1001'`; `pedidos(base)` = 1.
- **E4 · CA-P6.** Pull 1: agrega `a`, `b` (`correo('b', '10:05')`), `c` (`correo('c', '10:10')`) y publica tres avisos (`1013`, `1013`, `1010`); en la espera 1 guarda `antes = resultado(base)` y publica otro `1013`; pull 4 aborta. `sus.acks` = `[['ack-de-prueba-1', 'ack-de-prueba-2', 'ack-de-prueba-3'], ['ack-de-prueba-4']]`; `resultado(base)` = `antes`; cursor `'1003'`; los informes (`salida` que empiezan con `gmail `) son exactamente `gmail inicial: historyId - -> 1000; 0 leídos (…)` y `gmail incremental: historyId 1000 -> 1003; 3 leídos (3 procesados, 0 ya procesados, 0 errores), 0 omitidos`.
- **E5 · CA-P10.** `reloj.alEsperar`: en la espera 10 agrega `correo('a')` al buzón (sin publicar ningún aviso); en la 70 aborta. Se registra el `reloj.ahora() - inicio` de cada `buzon.historial`: `[60000]` (solo el respaldo). `sus.acks` = `[]`, cursor `'1001'`, `pedidos(base)` = 1, todas las esperas son de 1000 ms, y `salida` contiene `gmail incremental: historyId 1000 -> 1001; 1 leídos (1 procesados, 0 ya procesados, 0 errores), 0 omitidos` y ninguna línea `avisos:`.
- **E6 · CA-P5, CA-P12.** Pull 1: agrega `correo('a')` y publica `1001`. Primera corrida con `alGuardar = () => p.ac.abort()`: `rechazo` `undefined` (el ciclo vuelve), `sus.acks` = `[]`, cursor `'1001'` (la tanda sí se guardó), `pedidos(base)` = 1, `sus.pendientes` = 1. Después `p.ac = new AbortController()`, `sus.reentregar()`, `sus.antesDePull` aborta en el pull 3 y segunda corrida: `rechazo` `undefined`, `sus.acks` = `[['ack-de-prueba-2']]`, cursor `'1001'`, `pedidos(base)` = 1, `sus.pendientes` = 0, y `salida` no tiene ninguna línea `gmail ` (no hay nada que informar).
- **CA-P16:** `gmail-avisos.ts` no contiene `/from 'node:(http|https|http2|net|tls|dgram)'/`, `/\.listen\(/` ni `/from '[^']*oauth\.ts'/`.
- **CA-P20:** igual que la versión de la revisión 3 salvo: (a) se llama a `correrContinuo` directo y no a `recibir`: `topic: TOPIC_PRUEBA`, `intervaloMs: 10_000`, `suscriptor: sus`, `watch: buzon`, `sincronizar: crearVuelta({ cliente: crearClienteGmail({ clientId, clientSecret, refreshToken }, { fetch: fetchDeBuzon(buzon, { snippet }), esperar: async () => {}, señal: ac.signal }), destino: store, … , segundos: 10 })` con una base real en `mkdtemp`; (b) los ganchos de `antesDePull` no cambian (1: agrega los correos y el ilegible y publica los 3 avisos; 2: `sus.fallas.pull.push(new ErrorPubSub('cuota_o_servidor', 500))`; 3: aborta); (c) `error` esperado: `['Pub/Sub: cuota_o_servidor (HTTP 500); se reintenta en 10 s']`; (d) la lista `recursos` pasa a `['proyecto-de-prueba', 'topic-de-prueba']` (el ciclo no conoce la suscripción) y se sacan `GMAIL_PUBSUB_*` del `env`; (e) `credenciales` = client id, client secret, refresh token y `acceso-de-prueba-no-real`; (f) el resto (acks, líneas esperadas, listas sensibles) igual. Se saca `recibir` solo de este test (el archivo lo sigue importando para CA-G28).
- **CA-P21:** `nuevos = ['gmail-avisos.test.ts', 'gmail-avisos.e2e.test.ts', 'suscriptor-falso.ts', 'vuelta-de-prueba.ts']`; la aserción de `demo(` y `buzon-falso.ts` pasa a `gmail-avisos.e2e.test.ts`.
- **CA-P23:** el README contiene la línea de `[#15]` en «Pendiente» con `parcial`, `simulado`, `gmail-avisos.ts`, `sin conexión`, `recibir` y `abierto`, y sin `hecho`. No contiene (armadas con concatenación para que el test no se encuentre a sí mismo): `GMAIL_PUBSUB`, `gcloud pubsub`, `--con-avisos`, `scope_faltante`, `sin_refresh_token`, `todavía no están conectados`, `Avisos por Pub/Sub`, `GOCSPX-`, `ya29.`, `googleusercontent`, `PRIVATE KEY`. `CA-S19` y `CA-G32` siguen pasando sin tocarlos.

### 10.1 Verificación global

`cd intake && npm run typecheck && npm test` (**291** tests) y `cd intake && npm start` igual que antes. Además, desde la raíz del repo:
- `git diff --exit-code main -- intake/src/recibir.ts intake/test/recibir.test.ts intake/src/cli.ts intake/src/intake.ts intake/src/reporte.ts intake/src/resumen.ts intake/src/tipos.ts intake/src/store.ts intake/src/rutas.ts intake/src/errores.ts intake/src/lectores intake/src/fuentes/gmail.ts intake/src/fuentes/gmail-http.ts intake/src/fuentes/credenciales.ts intake/src/fuentes/oauth.ts intake/src/autorizar-gmail.ts intake/package.json intake/fixtures intake/test/ayudas.ts intake/test/credenciales.test.ts intake/test/gmail-http.test.ts intake/test/oauth.test.ts intake/test/autorizar-gmail.test.ts .github docs .gitignore` (vacío; **incluye `intake/src/recibir.ts`**);
- `git diff --name-only main -- intake` da exactamente: `intake/README.md`, `intake/src/fuentes/gmail-avisos.ts`, `intake/test/buzon-falso.ts`, `intake/test/docs.test.ts`, `intake/test/gmail-avisos.e2e.test.ts`, `intake/test/gmail-avisos.test.ts`, `intake/test/privacidad.test.ts`, `intake/test/suscriptor-falso.ts`, `intake/test/vuelta-de-prueba.ts`;
- `git diff --stat main -- intake/src` solo muestra `intake/src/fuentes/gmail-avisos.ts`; `git diff --stat main -- intake/README.md` muestra `1 insertion(+), 1 deletion(-)`;
- `test ! -e intake/src/fuentes/pubsub-http.ts && test ! -e intake/test/pubsub-http.test.ts && test ! -e intake/test/recibir-avisos.test.ts`;
- `git diff main -- intake/test/privacidad.test.ts intake/test/docs.test.ts intake/test/buzon-falso.ts | grep '^-[^-]'` vacío (respecto de `main` solo hay agregados);
- `grep -rln "GMAIL_PUBSUB" intake --exclude-dir=node_modules` sin resultados (el test de docs arma la cadena con concatenación: `'GMAIL_' + 'PUBSUB'`);
- `grep -rnE "leerConfigAvisos|topicCompleto|VARIABLES_AVISOS|ConfigAvisos|AvisosNoConectados|ConexionAvisos|crearAvisos" intake/src intake/test` sin resultados;
- `grep -rn "console\." intake/src/fuentes` sin resultados; `grep -rln "console\." intake/src` da solo `cli.ts`, `recibir.ts` y `autorizar-gmail.ts`; `grep -rn "node:sqlite" intake/src` solo da `src/store.ts`;
- `grep -rnE "pubsub-http|con-avisos|scope_faltante|SCOPE_PUBSUB|SCOPES_AVISOS|fetchDePubSub|CRED_PRUEBA|CuentaDeServicio|createSign|private_key" intake/src intake/test` sin resultados (el test de docs arma esas cadenas con concatenación);
- `git status --porcelain --ignored | grep -E '\.(sqlite|db)|gmail.*\.json|pubsub.*\.json'` sale vacío;
- smoke sin red: `cd intake && INTAKE_BASE=$(mktemp -d)/b.sqlite npm run recibir` sale con 1 con el mensaje de credenciales de #14 (`Faltan credenciales de Gmail …`), sin crear la base; y con `GMAIL_PUBSUB_PROYECTO=p GMAIL_PUBSUB_TOPIC=t GMAIL_PUBSUB_SUSCRIPCION=s` agregadas da exactamente el mismo mensaje (el programa no las conoce).

## Apéndice · diseño diferido (no se implementa en esta PR)

Para la PR que conecte con Google:
- **Cableado en `recibir` (variables, `crearAvisos`, falla cerrada, README con `gcloud`):** `git show f510a67:intake/src/recibir.ts`, `…:intake/src/fuentes/gmail-avisos.ts` (con `leerConfigAvisos`, `AvisosNoConectados`, `ConexionAvisos`), `…:intake/test/recibir-avisos.test.ts` y `…:intake/README.md`.
- **Cliente real y OAuth:** `git show 87e9194:intake/src/fuentes/pubsub-http.ts` (+ su test), `…:intake/src/fuentes/gmail-http.ts` (`cuenta()`/`watch()` y su test CA-P19), `…:intake/src/fuentes/oauth.ts` y `…:intake/src/autorizar-gmail.ts` (`--con-avisos`), y la spec de ese commit (§2.2, §2.3, §2.7, §4.3 a §4.5, CA-P15, CA-P17 a CA-P19).
Pasos previstos: (1) decidir credenciales (OAuth con el refresh token de `legales@` o cuenta de servicio; decisiones 2, 21 a 23 y 26); (2) reponer el cliente real y sus tests; (3) reponer el cableado en `recibir` (la comparación de la decisión 28: una fábrica con un solo dueño de «hay conexión»), con la vuelta de `recibir` y su informe, y decidir si el topic pasa a ser argumento del cliente (forma B de la decisión 34); (4) decidir qué hace `recibir` con variables definidas y sin conexión (CA-P25); (5) validar contra un proyecto real (decisión 20).

**Revisión 5 (el dueño cierra #15 con este alcance).** El dueño decidió que la integración real con Google no se va a hacer y que #15 se cierra con esta PR (`Closes #15`), con la descripción del issue reescrita al alcance simulado. Cambia solo la línea de `[#15]` en «Pendiente» del README (ahora «hecho como ciclo simulado … la integración real queda fuera de alcance») y el test `CA-P23`, que exige `hecho`, `simulado`, `gmail-avisos.ts`, `sin conexión`, `recibir` y `fuera de alcance`. Donde esta spec dice «parcial», «abierto» o `Refs #15`, rige esta revisión.
