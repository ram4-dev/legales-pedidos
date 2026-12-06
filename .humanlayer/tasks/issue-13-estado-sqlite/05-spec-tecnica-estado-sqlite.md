---
task: issue-13-estado-sqlite
type: spec-tecnica
repo: legales-pedidos
fuentes: 04-spec-funcional-estado-sqlite.md (CA-S1…CA-S19), 03-design-discussion-estado-sqlite.md (D1–D16), 02-research-estado-sqlite.md, 02c-hallazgos-sqlite.md
---

# Spec técnica: estado persistente en SQLite y procesamiento incremental (#13)

Rutas relativas a `intake/`. Node local 24.23.0 (`engines` pide `>=26` y no cambia). Sin dependencias nuevas. Prototipo de referencia (no es código de producto): `/tmp/claude-1001/-home-agents--t3-worktrees-legales-pedidos-agent-issue-13-intake-e-ea2ff629e8c7c0f7/674a1143-a5aa-46a9-bf7a-f438e6d689d7/scratchpad/proto/` (`src/intake.ts`, `src/store.ts`, `run.ts`).

## 1. Forma de los datos

Dos formas para cruzar el límite núcleo ↔ base (D1):

- **A (elegida): cargar, avanzar en memoria y escribir la diferencia.** `intake.ts` es el único dueño de las reglas de transición (`Estado`, asociar, crear, fusionar, derivar). `store.ts` es el único dueño de SQLite. En cada tanda, `store.ts` carga lo guardado, lo convierte en `Estado` con `estadoInicial`, llama a `avanzar` y escribe lo nuevo. `procesarBandeja` es el mismo núcleo con estado vacío y nunca carga `node:sqlite`.
- **B (descartada): repositorio inyectado.** El núcleo llamaría a una interfaz `Repositorio` (`pedidos()`, `agregarPedido()`, `siguienteId()`, `marcarDerivado()`…) con una implementación en memoria y otra en SQLite. Las reglas de `siguiente`, `derivados` y la deduplicación quedarían escritas dos veces, quien llama tendría que elegir la implementación y `procesarBandeja` dejaría de ser el código probado por los 182 tests.

**Motivo:** A deja un solo dueño por estado. El conector solo conoce `resolverRutaBase`, `abrirStore`, `procesarNuevos` y `leerCursor`. La equivalencia entre una tanda y varias sale por construcción: el prototipo dio 0 diferencias en los 20 cortes. El costo es cargar todo lo guardado por tanda, O(n), el mismo orden que `asociar` ya recorre por mensaje.

Dueños:

| Estado | Dueño | Quién lo lee |
|---|---|---|
| `Estado` en memoria (9 campos) | `intake.ts` | nadie más; para `store.ts` es opaco |
| Tablas SQLite, conexión, transacción | `store.ts` (campo privado `#db`) | nadie más; los conectores usan la API |
| `siguiente`, `derivados` | se derivan en `estadoInicial`, no se guardan (D3) | — |
| Cursores | tabla `cursores`, se escriben solo dentro de `procesarNuevos` (D9) | `leerCursor` |
| Armado del `Reporte` | `reporte.ts` | `cli.ts` y #14 |

## 2. Interfaces (congeladas)

### 2.1 `src/intake.ts` (núcleo, no importa `node:sqlite` ni `store.ts`)

```ts
export interface Estado { /* los 9 campos actuales, sin cambios; ahora exportado */ }

export type PasoMensaje =
  | { clase: 'procesado'; idOrigen: string; pedidoId: string; mensaje: MensajeEntrante }
  | { clase: 'ya_procesado'; idOrigen: string };

export function estadoInicial(previo?: { resultado: ResultadoIntake; mensajes: readonly MensajeEntrante[] }): Estado;
export function avanzar(e: Estado, mensajes: readonly MensajeEntrante[]): PasoMensaje[];
export function resultadoDe(e: Estado): ResultadoIntake;
export function procesarBandeja(mensajes: readonly MensajeEntrante[]): ResultadoIntake; // misma firma y salida que hoy
export function formatearId(n: number): string;                                         // ya existe
```

- `estadoInicial()` sin argumento devuelve el estado vacío de hoy.
- `estadoInicial(previo)` copia los seis arreglos de `previo.resultado` (copia superficial con `[...x]`), arma `mensajesPorId = new Map(previo.mensajes.map(m => [m.idOrigen, m]))` en ese orden, `siguiente = resultado.pedidos.length + 1` y `derivados = new Set(resultado.derivaciones.map(d => d.pedidoId))`.
- `avanzar` es el cuerpo actual del `for` de `procesarBandeja` (`intake.ts:164-174`) sin cambiar la lógica: ordena una copia con `comparar`, y para cada mensaje cuyo `idOrigen` ya está en `mensajesPorId` empuja `ya_procesado`. Si no, empuja `procesado` con `pedidoId` = el ID del pedido creado (`e.pedidos.at(-1)!.id` después de `crearPedido`, o que `crearPedido` lo devuelva) o `a.pedidoId` si se sumó a uno existente. Los pasos salen en el orden de procesamiento.
- `resultadoDe` devuelve `{ pedidos, fusiones, posiblesDuplicados, derivaciones, avisos, eventos }` con ese orden de claves (el `return` actual).
- `procesarBandeja(m)` = `const e = estadoInicial(); avanzar(e, m); return resultadoDe(e);`.

### 2.2 `src/store.ts` (único archivo que importa `node:sqlite`)

```ts
import { DatabaseSync } from 'node:sqlite';

export const VARIABLE_BASE = 'INTAKE_BASE';
export class RutaBaseInvalida extends Error { override name = 'RutaBaseInvalida'; }
export class BaseIncompatible extends Error { override name = 'BaseIncompatible'; }

export function resolverRutaBase(argumento: string | undefined, env: NodeJS.ProcessEnv = process.env): string;
export function abrirStore(ruta: string): Store;

export interface Tanda {
  mensajes: readonly MensajeEntrante[];
  errores?: readonly ErrorLectura[];
  cursores?: Readonly<Record<string, string>>;
}
export type ResultadoEntrada =
  | { clase: 'procesado'; idOrigen: string; pedidoId: string }
  | { clase: 'ya_procesado'; idOrigen: string }
  | { clase: 'error'; archivo: string; motivo: MotivoErrorLectura };

class Store {
  #db: DatabaseSync;
  #ruta: string;
  procesarNuevos(tanda: Tanda): ResultadoEntrada[];
  leerResultado(): ResultadoIntake;
  leerErroresLectura(): ErrorLectura[];
  leerCursor(fuente: string): string | null;
  cerrar(): void;
}
export type { Store };   // solo el tipo: la única forma de obtener un Store es abrirStore
```

- No hay `guardarCursor` público (D9): un cursor se escribe con `procesarNuevos({ mensajes: [], cursores })`.
- Si `override name` choca con `erasableSyntaxOnly` o el `tsconfig`, se asigna `this.name` en el constructor. Es un detalle libre de la implementación.
- `#db`/`#ruta` son campos privados de JS. No hay parameter properties (`erasableSyntaxOnly`).

### 2.3 `src/reporte.ts`

```ts
export function armarReporte(e: {
  mensajesLeidos: number;
  erroresLectura: ErrorLectura[];
  resultado: ResultadoIntake;
  esperado: Esperado | null;
}): Reporte;
// return { mensajesLeidos, erroresLectura, ...resultado, evaluacion: esperado === null ? null : evaluar(resultado, erroresLectura, esperado) };
```

`cli.ts:35-42` pasa a `reporte = armarReporte({ mensajesLeidos: mensajes.length, erroresLectura: errores, resultado, esperado })`. No hay otro cambio en `cli.ts`.

## 3. Esquema SQLite v1 (`PRAGMA user_version = 1`)

```sql
CREATE TABLE mensajes (orden INTEGER PRIMARY KEY, id_origen TEXT NOT NULL UNIQUE, json TEXT NOT NULL); -- MensajeEntrante completo: CONTIENE asunto, cuerpo y adjuntos
CREATE TABLE pedidos  (orden INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, json TEXT NOT NULL);        -- Pedido completo: CONTIENE campos y nombres de adjuntos
CREATE TABLE fusiones            (orden INTEGER PRIMARY KEY, json TEXT NOT NULL);
CREATE TABLE posibles_duplicados (orden INTEGER PRIMARY KEY, json TEXT NOT NULL);
CREATE TABLE derivaciones        (orden INTEGER PRIMARY KEY, json TEXT NOT NULL);
CREATE TABLE avisos              (orden INTEGER PRIMARY KEY, json TEXT NOT NULL);  -- sin contenido (CA-22)
CREATE TABLE eventos             (orden INTEGER PRIMARY KEY, json TEXT NOT NULL);  -- sin contenido (CA-22)
CREATE TABLE errores_lectura (orden INTEGER PRIMARY KEY, archivo TEXT NOT NULL, motivo TEXT NOT NULL, UNIQUE (archivo, motivo));
CREATE TABLE cursores (fuente TEXT PRIMARY KEY, valor TEXT NOT NULL);
```

- `json` = `JSON.stringify` del objeto. El roundtrip conserva el orden de claves (D2).
- `orden` es el rowid. Nunca se borra, así que `ORDER BY orden` es el orden de inserción, que coincide con el de `procesarBandeja`.
- Solo se bindean strings (D13): en Node 24, bindear `undefined` o booleanos lanza `ERR_INVALID_ARG_TYPE`.
- Para leer filas tipadas `Record<string, SQLOutputValue>` con `noUncheckedIndexedAccess`, usar una ayuda local `texto(v: unknown, tabla: string): string` que lanza `BaseIncompatible` si `v` no es string, y `JSON.parse` dentro de un `try` que también lanza `BaseIncompatible`.
- Journal por defecto (DELETE), sin WAL. El `-journal` hereda el modo `0600` (D11).
- **Migraciones:** no hay, porque la base es nueva. El código v1 rechaza cualquier `user_version` distinta de 1 (falla cerrado). El rollback de código a la versión anterior no lee la base: el CLI de #6 nunca la usa.

## 4. Algoritmos

### 4.1 `resolverRutaBase(argumento, env)`

1. `const r = argumento ?? env[VARIABLE_BASE]`.
2. Si `r` es `undefined` o `''` → `RutaBaseInvalida('Falta la ruta de la base del Intake: pasala como argumento o en la variable INTAKE_BASE (fuera del repo).')`.
3. Si `r === ':memory:'` → `RutaBaseInvalida('La base del Intake tiene que ser un archivo: :memory: solo se usa en tests.')`.
4. Devuelve `r` sin resolver (lo resuelve `abrirStore`).

### 4.2 `abrirStore(ruta)`

1. Si `ruta === ':memory:'`, se saltea los pasos 2 a 4 (solo tests).
2. `abs = path.resolve(ruta)` (contra el cwd). `dir = dirname(abs)`. `realDir = realpathSync(dir)`. Si falla → `RutaBaseInvalida(\`No se pudo abrir la base ${ruta}: ${code}\`)`.
3. `raiz = realpathSync(fileURLToPath(new URL('../../', import.meta.url)))` (raíz del repo, desde `intake/src/store.ts`). Destino real = `realpathSync(abs)` si la ruta existe según `lstat` (un enlace colgante hace fallar `realpathSync` → `RutaBaseInvalida`, sin crear nada), si no `join(realDir, basename(abs))`. Si `destino === raiz` o `destino.startsWith(raiz + sep)` → `RutaBaseInvalida(\`La base ${ruta} queda dentro del repo; usá una ruta fuera de él.\`)`. Esto se chequea **antes** de crear nada.
4. `closeSync(openSync(abs, 'a', 0o600))`: crea el archivo con `0600` si no existe y no toca el modo de uno existente. Si falla (por ejemplo `EISDIR` o `EACCES`) → `RutaBaseInvalida` con la ruta y el código.
5. `db = new DatabaseSync(abs)`. Leer `PRAGMA user_version`. Si lanza con `errcode === 26` ("file is not a database", verificado en Node 24) → `db.close()` y `BaseIncompatible(\`La base ${ruta} no es un archivo SQLite.\`)`.
6. Si la versión es 0: contar `SELECT count(*) FROM sqlite_schema`. Si es 0, crear el esquema y fijar `user_version = 1` en un solo `exec` entre `BEGIN IMMEDIATE` y `COMMIT` (con `ROLLBACK` si falla). Si es mayor que 0 → `BaseIncompatible(\`La base ${ruta} no es una base del Intake.\`)`.
7. Si la versión es 1: usar. Si es otra → `BaseIncompatible(\`La base ${ruta} tiene la versión ${v}; este código solo entiende la 1.\`)`.
8. Ante `BaseIncompatible`, cerrar `db` antes de lanzar. El archivo no se modifica: abrirlo y leer `user_version` no escribe.

### 4.3 `procesarNuevos(tanda)` (D4, D7)

```ts
procesarNuevos(tanda: Tanda): ResultadoEntrada[] {
  this.#db.exec('BEGIN IMMEDIATE');            // fuera del try: si está bloqueada lanza SQLITE_BUSY (errcode 5) sin transacción abierta (CA-S15)
  try {
    const r = this.#aplicar(tanda);
    this.#db.exec('COMMIT');
    return r;
  } catch (err) {
    if (this.#db.isTransaction) this.#db.exec('ROLLBACK');
    throw err;
  }
}
```

`#aplicar(tanda)`:
1. **Cargar** con `ORDER BY orden`: `mensajes` (parse), los seis arreglos de `ResultadoIntake` y, de `pedidos`, el texto `json` crudo de cada uno en `Map<id, string>`.
2. **Verificar IDs:** para cada `i`, `pedidos[i].id === formatearId(i + 1)`. Si no → `BaseIncompatible(\`La base ${ruta} tiene pedidos con IDs no contiguos (esperado ${esp}, encontrado ${id}).\`)`.
3. Anotar los largos de `fusiones`, `posiblesDuplicados`, `derivaciones`, `avisos` y `eventos`.
4. `e = estadoInicial({ resultado, mensajes })`. `pasos = avanzar(e, tanda.mensajes)`. `r = resultadoDe(e)`.
5. **Escribir la diferencia:**
   - `INSERT INTO mensajes (id_origen, json)` por cada paso `procesado`, en orden.
   - Para cada `p` de `r.pedidos` en orden: si `JSON.stringify(p) !== jsonCrudo.get(p.id)`, entonces `INSERT INTO pedidos (id, json) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json`. Los nuevos quedan al final, en orden de creación.
   - Por cada lista, `INSERT INTO <tabla> (json)` de `r[clave].slice(largoAnterior)`.
   - `INSERT OR IGNORE INTO errores_lectura (archivo, motivo)` por cada error de la tanda, en orden.
   - `INSERT INTO cursores (fuente, valor) VALUES (?, ?) ON CONFLICT(fuente) DO UPDATE SET valor = excluded.valor` por cada entrada de `tanda.cursores`.
6. **Devolver** `pasos.map(sin mensaje)` y después `tanda.errores.map(e => ({ clase: 'error', archivo, motivo }))`, en su orden. Un error repetido se devuelve igual, aunque no agregue fila.

Mapeo tabla ↔ clave: `fusiones`↔`fusiones`, `posibles_duplicados`↔`posiblesDuplicados`, `derivaciones`↔`derivaciones`, `avisos`↔`avisos`, `eventos`↔`eventos`. Los nombres de tabla salen de una constante, nunca de la entrada.

### 4.4 Lecturas y cierre

- `leerResultado()`: los seis `SELECT json … ORDER BY orden`, armados en el orden de claves de `ResultadoIntake` (`pedidos, fusiones, posiblesDuplicados, derivaciones, avisos, eventos`).
- `leerErroresLectura()`: `SELECT archivo, motivo FROM errores_lectura ORDER BY orden` → `{ archivo, motivo }` (el motivo se castea a `MotivoErrorLectura`).
- `leerCursor(f)`: `SELECT valor FROM cursores WHERE fuente = ?`. Sin fila da `null`.
- `cerrar()`: `db.close()`.
- Las lecturas no abren transacción: hay un solo escritor (D7).

## 5. Errores

| Situación | Qué pasa | Estado de la base |
|---|---|---|
| Sin ruta, `''` o `:memory:` en `resolverRutaBase` | `RutaBaseInvalida` | no se crea nada |
| Ruta dentro del repo, carpeta inexistente, `EISDIR` o `EACCES` | `RutaBaseInvalida` con la ruta y el código | no se crea nada (dentro del repo, ni el archivo) |
| Archivo no SQLite, versión desconocida o tablas ajenas | `BaseIncompatible` | archivo intacto |
| IDs no contiguos al procesar | `BaseIncompatible` después de `ROLLBACK` | sin cambios |
| Base bloqueada por otro escritor | `Error` de `node:sqlite` (`ERR_SQLITE_ERROR`, `errcode 5`) desde `BEGIN IMMEDIATE` | sin cambios, sin transacción abierta |
| Excepción en el núcleo o en un insert | `ROLLBACK` y se relanza la misma excepción | sin cambios |
| Store cerrado | `ERR_INVALID_STATE` de `node:sqlite` | — |

La API no hace `console.*`. Los mensajes de error llevan solo la ruta, códigos, versiones e IDs de pedido (CA-S18).

## 6. Seguridad y privacidad

- `mensajes` y `pedidos` guardan contenido a propósito (D15): `asociar` necesita asunto, cuerpo, hilo y sha256, y el resultado necesita `campos` y los nombres de adjuntos. `eventos`, `avisos` y `errores_lectura` son los mismos objetos que hoy pasan CA-22.
- Sin ruta por defecto. Las rutas dentro del repo se rechazan con `realpath`, enlaces incluidos. El `.gitignore` raíz es la segunda barrera: `*.sqlite`, `*.sqlite-*`, `*.db`, `*.db-*`.
- El archivo se crea con `0600`. El modo de un archivo existente no se cambia.
- No hay SQL dinámico con datos de entrada: todo va con `?`. Los nombres de tabla salen de una constante.
- Retención, cifrado y respaldo quedan fuera de alcance (04, «Qué queda afuera»).
- README: el archivo tiene contenido y tiene que vivir en infraestructura aprobada (CA-S19).

## 7. Archivos

| Archivo | Cambio |
|---|---|
| `src/intake.ts` | exportar `Estado` y `PasoMensaje`; partir `procesarBandeja` en `estadoInicial`/`avanzar`/`resultadoDe` (§2.1). No cambia ninguna regla. |
| `src/store.ts` | crear (§2.2, §3, §4) |
| `src/reporte.ts` | crear (§2.3) |
| `src/cli.ts` | usar `armarReporte`. No cambia nada más. |
| `test/intake.test.ts` | agregar 3 tests (no se modifican los existentes) |
| `test/store.test.ts` | crear (unitarios con `mensaje()` y bases en `mkdtemp`) |
| `test/store.e2e.test.ts` | crear (demo) |
| `test/reporte.test.ts` | crear |
| `test/cli.test.ts` | agregar 2 tests |
| `test/privacidad.test.ts` | extraer la recolección de cadenas sensibles a una función local `cadenasSensibles(mensajes)` sin cambiar el nombre ni las aserciones del test existente, y agregar 1 test |
| `test/docs.test.ts` | crear |
| `../.gitignore` | agregar `*.sqlite`, `*.sqlite-*`, `*.db`, `*.db-*` |
| `README.md` | sección «Estado persistente (para conectores)» y reemplazo de la línea 31 |

No se tocan `src/lectores/`, `fixtures/bandeja-demo/esperado.json`, `.github/workflows/`, `src/tipos.ts`, `test/ayudas.ts` ni `package.json`.

## 8. Restricciones de sintaxis y de tests

- Sin `enum`, sin parameter properties, imports con extensión `.ts`, `import type` para tipos, guardas por `noUncheckedIndexedAccess`.
- `node:test` + `node:assert/strict`. Bases en `mkdtemp(join(tmpdir(), 'store-'))`, borradas en `after`. Cada test cierra sus stores.
- Igualdad de resultados por `assert.equal(JSON.stringify(a), JSON.stringify(b))`, que exige el mismo orden de claves.
- Fallo a mitad de la escritura: un trigger creado desde **otra** conexión `new DatabaseSync(ruta)` sobre el archivo temporal: `CREATE TRIGGER falla BEFORE INSERT ON eventos WHEN (SELECT count(*) FROM eventos) >= <n> BEGIN SELECT RAISE(ABORT, 'falla'); END;`. No hay ganchos en el código de producción.
- Solo datos `@empresa.test`. Textos de referencia (medidos en #5): m01 «NDA con Acme Logística S.A. para evaluar la integración del sistema de envíos» y c01 «Necesito un NDA con Acme Logística para evaluar la integración de envíos, también lo mandé por mail» (confianza 0,633 ≥ 0,5).

## 9. Criterios de aceptación → tests

| CA | Tipo | Archivo | Test |
|---|---|---|---|
| CA-S1 | unit | `test/store.test.ts` | `CA-S1: resolverRutaBase usa el argumento, después INTAKE_BASE, y sin ruta, vacía o :memory: lanza RutaBaseInvalida` |
| CA-S2 | unit | `test/store.test.ts` | `CA-S2: abrirStore rechaza rutas dentro del repo (también por enlace) o con carpeta inexistente, sin crear el archivo` |
| CA-S2 | unit | `test/store.test.ts` | `CA-S2: una ruta relativa se resuelve contra el cwd` |
| CA-S3 | unit | `test/store.test.ts` | `CA-S3: base nueva con modo 0600, user_version 1 y las 9 tablas; reabrir conserva resultado, errores y cursores` |
| CA-S4 | unit | `test/store.test.ts` | `CA-S4: user_version desconocida, tablas ajenas o archivo que no es SQLite lanzan BaseIncompatible sin modificar el archivo` |
| CA-S4 | unit | `test/store.test.ts` | `CA-S4: pedidos con IDs no contiguos lanzan BaseIncompatible al procesar y la base no cambia` |
| CA-S5 | unit | `test/docs.test.ts` | `CA-S5: el .gitignore raíz ignora *.sqlite, *.sqlite-*, *.db y *.db-*` |
| CA-S6 | unit | `test/intake.test.ts` | `CA-S6: avanzar devuelve un paso por mensaje en orden cronológico, con pedidoId o ya_procesado` |
| CA-S6 | E2E | `test/store.e2e.test.ts` | `CA-S6: la demo en una tanda da el mismo ResultadoIntake que procesarBandeja, 19 procesados y el error de c08` |
| CA-S7 | unit | `test/store.test.ts` | `CA-S7: un idOrigen repetido en la tanda o ya guardado da ya_procesado y no agrega filas` |
| CA-S7 | E2E | `test/store.e2e.test.ts` | `CA-S7: reprocesar la demo da 19 ya_procesado, el mismo resultado y una sola fila de error; [...demo, ...demo] da 19 procesados` |
| CA-S8 | unit | `test/intake.test.ts` | `CA-S8: estadoInicial con un resultado previo continúa la numeración y no vuelve a derivar` |
| CA-S8 | unit | `test/store.test.ts` | `CA-S8: después de reabrir, el próximo pedido es P-0003 y un pedido derivado no se vuelve a derivar` |
| CA-S9 | unit | `test/store.test.ts` | `CA-S9: hilo, ID en asunto y duplicado se asocian contra pedidos de una tanda anterior` |
| CA-S10 | E2E | `test/store.e2e.test.ts` | `CA-S10: la demo ordenada partida en k = 0…19, y en tres tandas con reapertura, da el mismo resultado` |
| CA-S11 | unit | `test/store.test.ts` | `CA-S11: un mensaje con fecha anterior al último procesado se fusiona por duplicado con un pedido guardado y sus eventos llevan su recibidoEn` |
| CA-S11 | unit | `test/store.test.ts` | `CA-S11: el original de un hilo que llega después de su respuesta no se asocia hacia atrás` |
| CA-S11 | E2E | `test/store.e2e.test.ts` | `CA-S11: la demo en el orden de leerBandeja cortada en k = 12 da 13 pedidos (m06 llega antes que chat:c04)` |
| CA-S12 | unit | `test/store.test.ts` | `CA-S12: los errores de lectura se registran una vez, salen como error después de los mensajes y una tanda solo con errores guarda el cursor` |
| CA-S13 | unit | `test/store.test.ts` | `CA-S13: leerCursor da null sin valor; los cursores se guardan con la tanda, se sobrescriben, son por fuente y persisten al reabrir` |
| CA-S14 | unit | `test/store.test.ts` | `CA-S14: una excepción del núcleo deja la base sin cambios, se relanza y el store sigue usable` |
| CA-S14 | E2E | `test/store.e2e.test.ts` | `CA-S14: un fallo a mitad de la escritura deja las 9 tablas idénticas, el cursor anterior y el store usable` |
| CA-S15 | unit | `test/store.test.ts` | `CA-S15: con otro escritor activo procesarNuevos falla sin escribir y después funciona` |
| CA-S16 | E2E | `test/cli.test.ts` | `CA-S16: el CLI con --salida no crea ninguna base aunque INTAKE_BASE esté definida` |
| CA-S16 | unit | `test/cli.test.ts` | `CA-S16: intake.ts, cli.ts, reporte.ts y resumen.ts no importan node:sqlite ni store.ts` |
| CA-S16 | unit | `test/intake.test.ts` | `CA-S16: procesarBandeja equivale a estadoInicial + avanzar + resultadoDe y no modifica la entrada` |
| CA-S16 | existentes | `test/cli.test.ts`, `test/escenario.test.ts`, `test/intake.test.ts` y el resto | los 182 tests actuales sin cambios |
| CA-S17 | unit | `test/reporte.test.ts` | `CA-S17: armarReporte devuelve las claves en orden y evaluacion solo si hay esperado` |
| CA-S17 | E2E | `test/reporte.test.ts` | `CA-S17: resumen(armarReporte(demo)) es igual al stdout de npm start` |
| CA-S18 | E2E | `test/privacidad.test.ts` | `CA-S18: las filas de eventos, avisos y errores_lectura de la base no contienen cadenas sensibles` |
| CA-S19 | unit | `test/docs.test.ts` | `CA-S19: el README documenta INTAKE_BASE, la API, la regla de fuera de orden, que la base tiene contenido y que va en infraestructura aprobada` |

Verificación global: `cd intake && npm run typecheck && npm test` y `cd intake && npm start`. Además, `git diff --exit-code -- intake/fixtures/bandeja-demo/esperado.json intake/src/lectores .github` y `git status --porcelain` sin ningún `*.sqlite*` ni `*.db*`.
