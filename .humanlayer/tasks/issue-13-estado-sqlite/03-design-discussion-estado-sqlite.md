---
task: issue-13-estado-sqlite
type: design-discussion
repo: legales-pedidos
branch: agent/issue-13-intake-estado-persistente-en-sqlite-y-pr-qooq
sha: af8cdf0
---

# Design discussion · estado persistente en SQLite y procesamiento incremental (#13)

## Summary of change request

El Intake tiene que recordar entre corridas qué mensajes procesó, qué pedidos existen y cuál es el próximo ID, en una base SQLite local (`node:sqlite`, sin dependencias nuevas). Se agrega una API incremental `procesarNuevos` que procesa una tanda en una transacción, es idempotente por `idOrigen`, registra errores de lectura y guarda cursores clave-valor de los conectores en la misma transacción. La bandeja de demo procesada en una tanda o en dos tiene que dar el mismo `ResultadoIntake`. El CLI actual y `procesarBandeja` no cambian y no crean ninguna base. Una función reutilizable arma el `Reporte`.

## Current State

- Quien corre `npm start` (o `node src/cli.ts <carpeta>`) ve el resumen de una bandeja de archivos procesada entera en memoria. Con `--salida` obtiene además el reporte JSON.
- Cada corrida empieza de cero: numera desde `P-0001`, no sabe qué mensajes ya vio y solo compara duplicados, hilos e IDs en asunto dentro de la misma corrida.
- Si los mensajes llegaran de a poco, cada corrida duplicaría pedidos y no asociaría una respuesta con un pedido de una corrida anterior.
- Nada se guarda en disco salvo el reporte pedido con `--salida`. Eventos, avisos, errores y resumen no llevan contenido (CA-22).

## Desired End State

- Un conector (Gmail en #14) abre una base en una ruta explícita fuera del repo y le pasa tandas: mensajes leídos, errores de lectura y hasta dónde leyó. Cada tanda queda entera o no queda nada.
- Un mensaje ya procesado (mismo `idOrigen`, en esta tanda o en una anterior) se informa como `ya_procesado` y no cambia nada. Un mail que no se pudo leer queda registrado como error, y el cursor avanza igual.
- Los IDs siguen la numeración guardada y la asociación (hilo, ID en asunto o texto, duplicado dentro de 72 h) compara contra todos los pedidos guardados.
- La demo partida en cualquier punto (en orden de fecha) da el mismo resultado que la demo entera.
- `npm start` y `npm start -- --salida` imprimen exactamente lo mismo que hoy y no crean archivos. Los 182 tests pasan y `esperado.json` no cambia.
- El README avisa que el archivo SQLite guarda contenido de mensajes y tiene que vivir en infraestructura aprobada.

## What we're not doing

- El comando `recibir`, la lectura de Gmail, el flag `--base` del CLI y el uso real de cursores (#14). Pub/Sub (#15).
- Cambiar el CLI de #6 o que use la base.
- Tocar `intake/src/lectores/`, `fixtures/bandeja-demo/esperado.json` o `.github/workflows/`.
- Reprocesar o reordenar tandas anteriores cuando llega un mensaje con fecha vieja (regla en D6).
- Retención o purga del contenido guardado, cifrado en reposo y respaldo. El ticket deja el resguardo en manos de la infraestructura aprobada. Si hace falta una política de retención, va en otro issue del dueño.
- Optimizar la carga del estado (ventana, índices por fecha). Hoy `asociar` ya compara contra todos los pedidos. Ver D3.
- Concurrencia entre procesos: un solo proceso escribe. `BEGIN IMMEDIATE` hace que un segundo escritor falle con `SQLITE_BUSY` en vez de pisar datos.

## Proposed End State Architecture

### Dos formas consideradas para cruzar el límite núcleo ↔ base

**Forma A (elegida): cargar, avanzar el núcleo en memoria, escribir la diferencia.** `intake.ts` sigue siendo el único dueño de las reglas de transición (`Estado`, asociar, crear, fusionar, derivar). `store.ts` es el único dueño de SQLite. Al empezar la tanda carga el estado guardado, se lo pasa al núcleo, que lo avanza con la tanda, y escribe lo nuevo (filas agregadas y pedidos modificados), todo dentro de una transacción. `procesarBandeja` es el mismo núcleo con estado vacío y nunca importa `node:sqlite`.

**Forma B (descartada): repositorio inyectado.** El núcleo llama a una interfaz `Repositorio` (`pedidos()`, `agregarPedido()`, `siguienteId()`, `marcarDerivado()`…) con dos implementaciones, memoria y SQLite. Cada regla de estado (`siguiente`, `derivados`, dedupe por `idOrigen`) queda escrita dos veces y puede divergir. Quien llama tiene que elegir la implementación. Además, `procesarBandeja` dejaría de ser el código actual y habría que volver a probar la equivalencia.

Motivo: A deja un solo dueño por estado (reglas en `intake.ts`, persistencia en `store.ts`). El llamador solo conoce `abrirStore` y `procesarNuevos`, y la equivalencia entre una y dos tandas se cumple por construcción: el prototipo da 0 diferencias en los 20 puntos de corte. El costo es leer todo el estado al empezar cada tanda, que es O(n), el mismo orden que `asociar` ya recorre por mensaje.

```mermaid
flowchart LR
  CLI[cli.ts] --> PB[procesarBandeja] --> N
  C["conector #14"] --> S["Store.procesarNuevos(tanda)"]
  S -->|"BEGIN IMMEDIATE; cargar"| DB[(SQLite)]
  S --> N["núcleo: estadoInicial / avanzar / resultadoDe (intake.ts)"]
  S -->|"insertar nuevos + upsert pedidos cambiados + errores + cursores; COMMIT"| DB
  CLI --> AR[armarReporte] --> R[resumen]
```

### Esquema SQLite (versión 1, `PRAGMA user_version = 1`)

```sql
CREATE TABLE mensajes (            -- MensajeEntrante completo (CONTIENE asunto, cuerpo y nombres de adjuntos)
  orden     INTEGER PRIMARY KEY,   -- orden de procesamiento = orden de inserción en mensajesPorId
  id_origen TEXT NOT NULL UNIQUE,  -- idempotencia
  json      TEXT NOT NULL
);
CREATE TABLE pedidos (             -- Pedido completo (CONTIENE campos y nombres de adjuntos)
  orden INTEGER PRIMARY KEY,
  id    TEXT NOT NULL UNIQUE,      -- 'P-0001'…; siguiente = cantidad + 1
  json  TEXT NOT NULL              -- upsert cuando cambia
);
CREATE TABLE fusiones            (orden INTEGER PRIMARY KEY, json TEXT NOT NULL);
CREATE TABLE posibles_duplicados (orden INTEGER PRIMARY KEY, json TEXT NOT NULL);
CREATE TABLE derivaciones        (orden INTEGER PRIMARY KEY, json TEXT NOT NULL);  -- derivados = pedidoId de estas filas
CREATE TABLE avisos              (orden INTEGER PRIMARY KEY, json TEXT NOT NULL);  -- sin contenido (CA-22)
CREATE TABLE eventos             (orden INTEGER PRIMARY KEY, json TEXT NOT NULL);  -- sin contenido (CA-22)
CREATE TABLE errores_lectura (
  orden   INTEGER PRIMARY KEY,
  archivo TEXT NOT NULL,
  motivo  TEXT NOT NULL,
  UNIQUE (archivo, motivo)         -- INSERT OR IGNORE: releer el mismo mail roto no lo duplica
);
CREATE TABLE cursores (fuente TEXT PRIMARY KEY, valor TEXT NOT NULL);
```

### Firmas TS

```ts
// intake.ts: núcleo (no importa node:sqlite)
export interface Estado { /* los 9 campos de hoy; quien no sea intake.ts lo trata como opaco */ }
export type PasoMensaje =
  | { clase: 'procesado'; idOrigen: string; pedidoId: string; mensaje: MensajeEntrante }
  | { clase: 'ya_procesado'; idOrigen: string };
export function estadoInicial(previo?: { resultado: ResultadoIntake; mensajes: readonly MensajeEntrante[] }): Estado;
  // deriva siguiente = pedidos.length + 1, derivados = derivaciones[].pedidoId, mensajesPorId en orden
export function avanzar(e: Estado, mensajes: readonly MensajeEntrante[]): PasoMensaje[];
  // ordena la tanda por (recibidoEn, idOrigen) y salta idOrigen repetidos: el cuerpo actual de procesarBandeja
export function resultadoDe(e: Estado): ResultadoIntake;
export function procesarBandeja(mensajes: readonly MensajeEntrante[]): ResultadoIntake;
  // = resultadoDe(e) tras avanzar(estadoInicial(), mensajes); misma salida que hoy

// store.ts: único dueño de SQLite
export class RutaBaseInvalida extends Error {}   // mensaje con la ruta y la causa, sin contenido
export class BaseIncompatible extends Error {}   // user_version desconocida, archivo ajeno o IDs no contiguos
export const VARIABLE_BASE = 'INTAKE_BASE';
export function resolverRutaBase(argumento: string | undefined, env?: NodeJS.ProcessEnv): string;
  // argumento ?? env.INTAKE_BASE; vacío, ausente o ':memory:' => RutaBaseInvalida (sin ruta por defecto)
export function abrirStore(ruta: string): Store;  // ':memory:' permitido (tests); valida la ruta, crea el archivo con 0600, crea o verifica el esquema
export interface Tanda {
  mensajes: readonly MensajeEntrante[];
  errores?: readonly ErrorLectura[];
  cursores?: Readonly<Record<string, string>>;   // fuente -> valor, misma transacción
}
export type ResultadoEntrada =
  | { clase: 'procesado'; idOrigen: string; pedidoId: string }
  | { clase: 'ya_procesado'; idOrigen: string }
  | { clase: 'error'; archivo: string; motivo: MotivoErrorLectura };
export class Store {
  procesarNuevos(tanda: Tanda): ResultadoEntrada[];  // mensajes en orden de procesamiento, después errores en orden de entrada; ante una excepción hace ROLLBACK y la relanza
  leerResultado(): ResultadoIntake;                  // acumulado, mismo orden que procesarBandeja
  leerErroresLectura(): ErrorLectura[];
  leerCursor(fuente: string): string | null;
  cerrar(): void;
}

// reporte.ts: armado del Reporte, compartido por el CLI y por #14
export function armarReporte(e: {
  mensajesLeidos: number; erroresLectura: ErrorLectura[]; resultado: ResultadoIntake; esperado: Esperado | null;
}): Reporte;  // claves en el orden actual: mensajesLeidos, erroresLectura, ...resultado, evaluacion
```

Flujo de `procesarNuevos`: `BEGIN IMMEDIATE` → leer filas (`ORDER BY orden`) → anotar los largos de las listas y el JSON de cada pedido → `estadoInicial({resultado, mensajes})` → `avanzar` → insertar los mensajes `procesado`, las filas nuevas de cada lista (`slice(largoAnterior)`) y los pedidos cuyo JSON cambió (upsert) → `INSERT OR IGNORE` de los errores → upsert de los cursores → `COMMIT`. Si algo lanza: `ROLLBACK` y relanzar.

## Decisiones tomadas

Prototipo descartable en `/tmp/claude-1001/-home-agents--t3-worktrees-legales-pedidos-agent-issue-13-intake-e-ea2ff629e8c7c0f7/674a1143-a5aa-46a9-bf7a-f438e6d689d7/scratchpad/proto/` (copia de `intake/src` con el núcleo partido y un `store.ts` mínimo; Node 24.23.0). El repo no se tocó.

- **D1 · Núcleo único (Forma A).** `procesarBandeja` y `procesarNuevos` usan `estadoInicial`/`avanzar`/`resultadoDe`. Evidencia: con el núcleo partido así, la suite actual da 182/182 y `tsc --noEmit` rc=0 sobre la copia. La demo pasada por SQLite en una tanda da el mismo `JSON.stringify` que `procesarBandeja`. Además `intake.ts` no importa `store.ts`, así que el CLI nunca carga `node:sqlite`.
- **D2 · Estado guardado como JSON por fila, con columnas solo para claves de unicidad.** Motivo: los tipos son JSON plano, la base no necesita consultas por campo y el roundtrip de `JSON.stringify`/`parse` conserva el orden de claves (opcionales de `campos` y `detalle` incluidos). Evidencia: igualdad de `JSON.stringify` (que exige el mismo orden de claves) en todos los cortes. Columnas: `id_origen UNIQUE`, `pedidos.id UNIQUE`, `errores_lectura (archivo, motivo) UNIQUE`, `cursores.fuente PK`.
- **D3 · `siguiente` y `derivados` se derivan, no se guardan.** `crearPedido` hace `push` y `siguiente += 1` juntos (`intake.ts:101-106`), y `derivados` es el conjunto de `derivaciones[].pedidoId` (`:87-90`). Guardarlos daría dos fuentes que pueden divergir. Al cargar, si los IDs no son `P-0001…P-n` contiguos se lanza `BaseIncompatible`. Se carga todo el estado por tanda (O(n)), el mismo orden que `asociar` ya recorre.
- **D4 · Escritura por diferencia.** Las listas de salida solo crecen (research §1). Se insertan desde el largo anterior y se hace upsert de los pedidos cuyo JSON cambió. Evidencia: reprocesar la demo completa da 0 mensajes nuevos, resultado idéntico y 1 sola fila de error.
- **D5 · Idempotencia por `idOrigen`, también dentro de la tanda.** La heredan `avanzar` (salta repetidos, `intake.ts:165`) y el `UNIQUE`. La segunda aparición devuelve `ya_procesado`. Evidencia: la tanda `[...demo, ...demo]` da 19 nuevos y el mismo resultado.
- **D6 · Orden y mensajes fuera de orden.** Cada tanda se ordena por `(recibidoEn, idOrigen)` y se procesa después de todo lo guardado. Nunca se reprocesa ni se reordena lo anterior. Un mensaje con fecha anterior al último procesado se asocia contra los pedidos existentes: el hilo, si cita un `idOrigen` guardado; el ID en asunto, si el pedido existe; el duplicado, porque la ventana de 72 h es simétrica (`similitud.ts:40-41`). Sus eventos y avisos llevan su `recibidoEn`, así que `en` puede no ser monótono en la lista. Consecuencia, que se documenta y se testea: un mensaje que cita un pedido que todavía no existe, o el original de un hilo que llega después de la respuesta, no se asocia hacia atrás. Evidencia:
  - El test «partida en cualquier punto» corta la demo **ordenada por `(recibidoEn, idOrigen)`** en k = 0…19. En el prototipo hubo 0 diferencias, y 3 tandas también dieron igual.
  - Cortar en el orden de `leerBandeja` (correos y después chats) cambia el resultado en k = 2…18. Por ejemplo, en k = 12 salen 13 pedidos en vez de 12, porque `m06` («P-0005 datos del NDA», 13:40) llega antes que `chat:c04` (13:30), que es quien crea P-0005. Ese corte queda como test de la regla.
  - Se agrega además un test unitario con `mensaje()`: un mensaje de fecha anterior en la tanda 2 se fusiona por duplicado con un pedido de la tanda 1.
- **D7 · Transacción por tanda.** `BEGIN IMMEDIATE` antes de leer, `COMMIT` al final, y `ROLLBACK` más relanzar ante cualquier excepción (node:sqlite no hace rollback solo, 02c). Los cursores y los errores van en la misma transacción. Evidencia de dos fallos inyectados:
  - Un trigger que aborta el insert número 11 de `eventos`: la volcada de las 9 tablas queda idéntica, el cursor sigue en el valor anterior e `isTransaction` es false.
  - Una excepción en el núcleo (un mensaje con `adjuntos: null`): 0 mensajes guardados.
  Los tests usan las dos técnicas. El trigger se crea desde una segunda conexión sobre el archivo temporal, sin ganchos en el código de producción.
- **D8 · `procesarNuevos` devuelve la unión por entrada; el fallo de la tanda es una excepción.** El ticket pide «procesado, ya procesado o error» junto con la idempotencia, o sea, por mensaje. `error` es un `ErrorLectura` que pasó el conector. Un fallo de la tanda no puede devolver resultados parciales porque no hay parciales: se relanza después del rollback, y el conector no avanza su cursor porque iba en la misma transacción.
- **D9 · Cursores solo por la tanda.** No hay `guardarCursor` público: se escribe con `procesarNuevos({ mensajes: [], cursores })`, lo que también cubre el `historyId` inicial de #14, y se lee con `leerCursor`. Así nadie puede guardar un cursor fuera de la transacción de su tanda. `Store` es una clase con la conexión en un campo `#db` privado (`erasableSyntaxOnly` lo permite), y los conectores no ven tablas.
- **D10 · Ruta.** `resolverRutaBase(argumento, env)` usa el argumento o `INTAKE_BASE`. Sin ninguno de los dos, o con `:memory:`, lanza `RutaBaseInvalida` nombrando las dos opciones. No hay ruta por defecto, porque el archivo tiene contenido y debe vivir donde lo apruebe el dueño. `abrirStore` es el único punto de entrada:
  - resuelve las rutas relativas contra el cwd, igual que `--salida`;
  - exige que la carpeta padre exista, porque no crea carpetas (igual que `--salida`);
  - compara `realpath` de la carpeta con `realpath` de la raíz del repo, sacada de `import.meta.url`, y si cae adentro lanza `RutaBaseInvalida`;
  - acepta `:memory:` solo para tests.
  Se agregan `*.sqlite`, `*.sqlite-*`, `*.db` y `*.db-*` al `.gitignore` raíz como segunda barrera.
- **D11 · Permisos del archivo.** `abrirStore` crea el archivo con modo `0600` (`openSync(ruta, 'a', 0o600)`) antes de abrirlo. Evidencia: la base queda con 600, y el `-journal` que SQLite crea durante la transacción también hereda 600. Endurece sin costo y sin decisión de producto.
- **D12 · Esquema versionado mínimo.** Al abrir:
  - `user_version = 0` y sin tablas: se crea el esquema v1 en una transacción y se fija `user_version = 1`.
  - `user_version = 1`: se usa.
  - `user_version` 0 con tablas ajenas, o cualquier otra versión: se lanza `BaseIncompatible` sin tocar nada.
  No hay migraciones porque la base es nueva. El que agregue la v2 decide la regla de compatibilidad hacia atrás, sabiendo que el código v1 rechaza bases v2 (falla cerrado en vez de escribir mal).
- **D13 · Node.** `import { DatabaseSync } from 'node:sqlite'`, solo en `store.ts`. Node 24 no exporta `Database` (exporta `DatabaseSync`, `StatementSync`, `Session`, `constants` y `backup`) y `@types/node` 26.6.11 solo declara `DatabaseSync`. En 26 sigue como alias (DEP0210), así que el cambio queda en una línea. Solo se bindean strings: JSON, `idOrigen`, IDs, archivo, motivo, cursores. Así se evita el fallo de Node 24 con `undefined`/boolean. `engines` no cambia. No hubo warnings en `node --test` (0 coincidencias).
- **D14 · `armarReporte` en `reporte.ts`.** Saca a una función las líneas 35-42 de `cli.ts`, con el mismo orden de claves, que `cli.test.ts` testea. La usan `cli.ts` y `privacidad.test.ts`. La salida del CLI no cambia.
- **D15 · Privacidad (CA-22).** `mensajes` y `pedidos` guardan contenido a propósito: asociar necesita asunto, cuerpo, hilo y sha256, y el resultado necesita `campos` y los nombres de adjuntos. `eventos`, `avisos` y `errores_lectura` no lo guardan, porque son los mismos objetos que hoy ya pasan CA-22. `privacidad.test.ts` suma un caso: procesa la demo en una base temporal, abre una **segunda conexión** y exige que `JSON.stringify` de todas las filas de `eventos`, `avisos` y `errores_lectura` no contenga ninguna cadena sensible de las listas actuales. El README documenta que el archivo tiene contenido y debe vivir en infraestructura aprobada, y cambia «todo el estado vive en memoria» para aclarar que el CLI no persiste.
- **D16 · «Sin crear ninguna base».** Un test corre el CLI en un cwd temporal y verifica que no aparezcan `*.sqlite` ni `*.db`. Otro test verifica que `intake.ts`, `cli.ts` y `reporte.ts` no importan `node:sqlite` ni `store.ts`.

## Design Questions

Ninguna abierta. Todas las dudas se resolvieron con el prototipo o se deducen del ticket y del repo. La retención del contenido guardado queda en «What we're not doing» como posible issue del dueño, porque no hace falta para cumplir #13.

## Resolved Design Questions

(vacío)

## Patterns to follow

**Núcleo.** Hoy (`intake/src/intake.ts:159-179`):
```ts
export function procesarBandeja(mensajes: readonly MensajeEntrante[]): ResultadoIntake {
  const e: Estado = { pedidos: [], mensajesPorId: new Map(), siguiente: 1, derivados: new Set(), /* … */ };
  for (const m of [...mensajes].sort(comparar)) {
    if (e.mensajesPorId.has(m.idOrigen)) continue;
    /* asociar → crearPedido | aplicarExistente */
  }
  return { pedidos: e.pedidos, /* … */ };
}
```
Propuesto: el mismo cuerpo, partido sin cambiar la lógica.
```ts
export function procesarBandeja(mensajes: readonly MensajeEntrante[]): ResultadoIntake {
  const e = estadoInicial();
  avanzar(e, mensajes);
  return resultadoDe(e);
}
```

**Transacción** (02c: sin rollback automático, BEGIN anidado falla):
```ts
procesarNuevos(tanda: Tanda): ResultadoEntrada[] {
  this.#db.exec('BEGIN IMMEDIATE');
  try {
    const r = this.#aplicar(tanda);   // cargar → avanzar → escribir diferencia, errores, cursores
    this.#db.exec('COMMIT');
    return r;
  } catch (err) {
    this.#db.exec('ROLLBACK');
    throw err;
  }
}
```

**Reporte.** Hoy (`intake/src/cli.ts:35-42`), inline. Propuesto:
```ts
export function armarReporte({ mensajesLeidos, erroresLectura, resultado, esperado }: …): Reporte {
  return {
    mensajesLeidos, erroresLectura, ...resultado,
    evaluacion: esperado === null ? null : evaluar(resultado, erroresLectura, esperado),
  };
}
```

**Tests.** `node:test` + `assert/strict`, bases en `mkdtemp(join(tmpdir(), 'store-'))` (como `cli.test.ts`), `mensaje()` de `test/ayudas.ts` con datos `@empresa.test`. Equivalencia con `assert.equal(JSON.stringify(store.leerResultado()), JSON.stringify(procesarBandeja(mensajes)))`, como CA-23 en `escenario.test.ts:177-192`.
