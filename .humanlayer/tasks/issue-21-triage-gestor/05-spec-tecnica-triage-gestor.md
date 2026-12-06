---
task: issue-21-triage-gestor
type: spec-tecnica
funcional: 04-spec-funcional-triage-gestor.md
precedencia: 03-design-discussion-triage-gestor.md > 02-research-triage-gestor.md > ticket.md
---

# Spec técnica · Triage y Gestor de pedidos

## 1. Forma de los datos (resumen de 03 §1)

Piezas de estado: el pedido del Gestor (`PedidoGestor` con `aplicados`), los hechos publicados (`gestor:<n>`), el cursor sobre los hechos del Intake, la proyección del Intake que necesita la ficha (estado `recibido`/`incompleto`/`derivado`, qué falta, solicitantes) y las versiones de documentos. Límites que cruza: Intake → Triage → Gestor, Gestor → API de permisos (`LecturaEstado`) y Gestor → repositorio.

| | Forma A · tres objetos con estado | Forma B · un solo dueño, Triage puro (**elegida**) |
|---|---|---|
| Módulos | `crearTriage({ intake, gestor })` con cursor, `crearGestor()`, `crearLecturaEstado({ intake, gestor })` con otro cursor, repositorio armado por quien llama | `crearGestor({ intake, ahora })` → `GestorDePedidos` (`Gestor & LecturaEstado` + `sincronizar`, `subirDocumento`, `documentos`). `triage/` puro: tabla, `rutaPara`, `comandosDeTriage` |
| Cursor del Intake | Dos | Uno, en el estado del Gestor, avanza en el mismo paso síncrono que los comandos de ese hecho |
| Ventana «derivado pero no ingresado» | Existe; la ficha inventa un estado | No existe |
| Documentos | Cualquiera con el repositorio sube sin autorización | Solo el Gestor escribe (autoriza → sube → registra); afuera, solo lectura |
| Qué sabe quien llama | Tres objetos y su orden de conexión | `crearGestor`, `sincronizar` y la interfaz del contrato |

**Motivo:** B deja un solo dueño por estado (`GestorDePedidos`) y quien llama sabe menos; cursor y comandos avanzan juntos, como el Intake guarda cursores en la misma transacción que los datos. La regla del Triage queda como tabla y función pura en `triage/`.

## 2. Restricciones de código (todos los archivos nuevos)

- TypeScript con `erasableSyntaxOnly`: sin `enum`, `namespace`, parameter properties ni `any`; sin `TODO`. Imports con extensión `.ts`; `import type` para tipos (`verbatimModuleSyntax`). Los campos privados con `#` están permitidos.
- Sin dependencias nuevas. No se toca `app/package.json`, `app/tsconfig.json`, `docs/issue-workflow.md`, el Intake ni `.github/workflows/`.
- Imports permitidos (CA-T30, 03 D14):
  - `app/src/triage/*.ts` → solo `../contrato/<x>.ts` y `./<x>.ts`.
  - `app/src/gestor/*.ts` → `../contrato/<x>.ts`, `../triage/<x>.ts`, `./<x>.ts` y `node:crypto`.
  - Ninguno importa `intake/`, ni usa `require(` ni `console.`. Solo los tests pueden importar `../../../intake/src/*.ts` (y solo el E2E lo hace).
- Datos de prueba: solo usuarios de `USUARIOS` del contrato y correos `@empresa.test`; ningún `http://`/`https://` en `src/` ni en los tests nuevos (CA-T32).
- Los nombres de los tests son los de la tabla §8, literales.

## 3. Archivos

| Acción | Archivo | Contenido |
|---|---|---|
| Modificar | `app/src/contrato/gestor.ts` | Sumar `\| { readonly error: 'sin_documento' }` al final de `ErrorGestor` (§4.5). Nada más |
| Modificar | `app/test/contrato/tipos.test.ts` | Un test nuevo de typecheck (CA-T28) |
| Crear | `app/src/triage/triage.ts` | §4.1 |
| Crear | `app/src/gestor/ficha.ts` | §4.2 |
| Crear | `app/src/gestor/documentos.ts` | §4.3 |
| Crear | `app/src/gestor/gestor.ts` | §4.4 |
| Crear | `app/test/triage/triage.test.ts` | CA-T1–T3 |
| Crear | `app/test/gestor/ayudas.ts` | Helpers de test (§5). No termina en `.test.ts`: no lo corre el runner |
| Crear | `app/test/gestor/ficha.test.ts` | CA-T21, T22 (unitarios de la proyección) |
| Crear | `app/test/gestor/documentos.test.ts` | CA-T19 |
| Crear | `app/test/gestor/gestor.test.ts` | CA-T4–T18, T20–T25, T27 |
| Crear | `app/test/gestor/privacidad.test.ts` | CA-T26 |
| Crear | `app/test/gestor/demo.e2e.test.ts` | CA-T29 |
| Crear | `app/test/gestor/reglas.test.ts` | CA-T30, T32 |
| Crear | `app/test/gestor/docs.test.ts` | CA-T31 |
| Modificar | `README.md` (raíz) | §6 |
| Modificar | `app/README.md` | §6 |

No se crean `index.ts` en `triage/` ni `gestor/`: se importa el archivo concreto (`app/src/gestor/gestor.ts`).

## 4. Interfaces

### 4.1 `app/src/triage/triage.ts` (puro)

```ts
import type { ComandoGestor, HechoIntake, Ruta, TipoConocido } from '../contrato/index.ts';

export type SiNo = 'si' | 'no';
export interface Criterios {
  readonly plantillaAprobada: SiNo; readonly cambiosContraparte: SiNo; readonly revisionEspecializada: SiNo;
}
// Supuesto a validar con Legales (docs/decisiones.md, «Falta validar»): cambiar acá cambia la ruta.
export const CRITERIOS_POR_TIPO: Readonly<Record<TipoConocido, Criterios>> = {
  nda:                { plantillaAprobada: 'si', cambiosContraparte: 'no', revisionEspecializada: 'no' },
  proveedor:          { plantillaAprobada: 'no', cambiosContraparte: 'no', revisionEspecializada: 'no' },
  revision_documento: { plantillaAprobada: 'no', cambiosContraparte: 'si', revisionEspecializada: 'si' },
};
export function rutaPara(c: Criterios): Ruta;
export function comandosDeTriage(h: HechoIntake): readonly ComandoGestor[];
```

- `rutaPara`: `revisionEspecializada === 'si'` → `'revision_especializada'`; si no, `plantillaAprobada === 'si' && cambiosContraparte === 'no'` → `'plantilla'`; si no → `'redaccion'`.
- `comandosDeTriage(h)`: si `h.accion !== 'derivado_a_triage'` → `[]`. Si no:
  `[{ tipo: 'ingresar', requestId: h.id, pedidoId: h.pedidoId, tipoPedido: h.tipo }, { tipo: 'asignar_ruta', requestId: \`triage:${h.id}\`, pedidoId: h.pedidoId, ruta: rutaPara(CRITERIOS_POR_TIPO[h.tipo]) }]`.
- El comentario de la tabla tiene que contener literalmente «validar con Legales» (lo verifica CA-T2).

### 4.2 `app/src/gestor/ficha.ts` (puro)

```ts
import type { EstadoIntake, Faltante, FichaEstado, HechoIntake, PedidoGestor } from '../contrato/index.ts';

export interface DatosIntake {
  readonly estado: EstadoIntake | 'derivado'; readonly falta: readonly Faltante[]; readonly solicitantes: readonly string[];
}
export function conHechoIntake(previo: DatosIntake | undefined, h: HechoIntake): DatosIntake | undefined;
export function armarFicha(id: string, pedido: PedidoGestor | undefined, intake: DatosIntake | undefined): FichaEstado | undefined;
```

`conHechoIntake` (devuelve un objeto nuevo, nunca muta `previo`):
- `mensaje_asociado`, `posible_duplicado` → devuelve `previo` tal cual (puede ser `undefined`).
- Para el resto, `base = previo ?? { estado: 'recibido', falta: [], solicitantes: [] }`:
  - `pedido_creado` → `{ estado: 'recibido', falta: [], solicitantes: agregar(base.solicitantes, h.solicitante) }`;
  - `solicitante_agregado` → `base` con `solicitantes: agregar(base.solicitantes, h.solicitante)` (también si `estado === 'derivado'`);
  - `pedido_incompleto` → si `base.estado === 'derivado'`, `base`; si no, `{ ...base, estado: 'incompleto', falta: normalizarFaltantes(h.faltan) }`;
  - `datos_completados` → si `base.estado === 'derivado'`, `base`; si no, `falta = base.falta` sin los `h.completados`, y `estado = falta.length > 0 ? 'incompleto' : 'recibido'`;
  - `derivado_a_triage` → `{ ...base, estado: 'derivado' }`.
- `agregar(xs, s)`: agrega `s` al final si ningún `x` cumple `x.toLowerCase() === s.toLowerCase()`.

`armarFicha`:
- `pedido` e `intake` `undefined` → `undefined`.
- `estado`: `pedido?.estado`; si no hay pedido, `intake.estado === 'derivado' ? 'en_triage' : intake.estado`.
- `responsable`: `pedido !== undefined && 'responsable' in pedido ? pedido.responsable : null` (`en_triage` → `null`).
- `falta`: copia de `pedido.falta` si hay pedido; si no, copia de `intake.falta`.
- `solicitantes`: copia de `intake?.solicitantes ?? []` (vacío niega por defecto).
- Devuelve un objeto y arreglos nuevos en cada llamada.

### 4.3 `app/src/gestor/documentos.ts`

```ts
import { createHash } from 'node:crypto';
import type { RepositorioDocumentos } from '../contrato/index.ts';

export function huellaDocumento(contenido: Uint8Array): { readonly sha256: string; readonly bytes: number };   // sha256 en hex minúscula
export function crearRepositorioEnMemoria(ahora: () => string): RepositorioDocumentos;
export type LecturaDocumentos = Pick<RepositorioDocumentos, 'vigente' | 'historial' | 'contenido'>;
```

`crearRepositorioEnMemoria` (estado privado por pedido: versiones en orden, contenido por versión y `requestId → huella`):
- `subirVersion({ requestId, pedidoId, por, contenido })`:
  1. `contenido.length === 0` → `{ clase: 'error', error: 'contenido_vacio' }`.
  2. `{ sha256, bytes } = huellaDocumento(contenido)`; `huella = JSON.stringify([sha256, bytes, por])`.
  3. Si `(pedidoId, requestId)` ya existe: misma huella → `{ clase: 'sin_cambio', motivo: 'repetido', version }` (la versión que creó ese `requestId`); otra → `{ clase: 'error', error: 'request_id_reusado' }`.
  4. Si no: `version = n + 1` (n = versiones del pedido), `VersionDocumento` congelada con `en: ahora()`, `subidoPor: por`, `link: linkInterno(pedidoId, version)`; guarda `contenido.slice()` → `{ clase: 'subida', version }`.
- `vigente(id)` → la última versión o `undefined`. `historial(id)` → arreglo nuevo (vacío si no hay). `contenido(id, n)` → copia (`slice()`) o `undefined`.
- Todos los métodos son `async` y no rechazan.

### 4.4 `app/src/gestor/gestor.ts`

```ts
import type { ComandoGestor, Cursor, Decision, ErrorGestor, FuenteHechos, Gestor, HechoIntake, LecturaEstado, Usuario, UsuarioId } from '../contrato/index.ts';
import type { LecturaDocumentos } from './documentos.ts';

export type ResultadoSincronizacion =
  | { readonly clase: 'ok'; readonly cursor: Cursor | null; readonly rechazados: readonly { readonly hecho: Cursor; readonly error: ErrorGestor['error'] }[] }
  | { readonly clase: 'error'; readonly error: 'cursor_invalido' };
export type ResultadoSubirDocumento = Decision | { readonly clase: 'error'; readonly error: 'contenido_vacio' };
export interface GestorDePedidos extends Gestor, LecturaEstado {
  sincronizar(): Promise<ResultadoSincronizacion>;
  subirDocumento(p: { readonly requestId: string; readonly pedidoId: string; readonly por: UsuarioId; readonly contenido: Uint8Array }): Promise<ResultadoSubirDocumento>;
  readonly documentos: LecturaDocumentos;
}
export function crearGestor(o: {
  readonly intake: FuenteHechos<HechoIntake>;
  readonly ahora: () => string;
  readonly usuario?: (id: UsuarioId) => Usuario | undefined;   // por defecto usuarioPorId del contrato
}): GestorDePedidos;
```

Estado privado (solo lo escribe este objeto): `pedidos: Map<string, PedidoGestor>` (orden de inserción = orden de ingreso), `intake: Map<string, DatosIntake>`, `hechos: HechoGestor[]`, `cursorIntake: Cursor | null` (empieza en `null`), el repositorio de `crearRepositorioEnMemoria(ahora)` y `cola: Promise<unknown>` (cadena de mutaciones).

Piezas internas:
- `enSerie<T>(f: () => T | Promise<T>): Promise<T>` — `const p = cola.then(f, f); cola = p.catch(() => undefined); return p;`. `sincronizar`, `ejecutar` y `subirDocumento` pasan por acá. **Dentro de `f` nunca se llama a un método público que use `enSerie`** (se trabaría): se usan las funciones internas.
- `aplicar(c): Decision` — síncrono, sin `await`: `d = decidir(pedidos.get(c.pedidoId), c, { ahora: ahora(), usuario })`; si `d.clase === 'aplicado'`, guarda `congelar(d.pedido)` y agrega `congelar({ id: cursor('gestor', hechos.length + 1), ...d.hecho })`. Devuelve `d`.
- `versionesRegistradas: Map<string, Set<number>>` — por pedido, las versiones del repositorio que ya tienen su `version_subida`. Solo lo escribe `pasoSubirVersion` cuando `aplicar` da `aplicado`.
- `congelar<T>(x: T): T` — `Object.freeze` recursivo sobre objetos y arreglos.
- `pasoSubirVersion(c)` (async, solo para `c.tipo === 'subir_version'`): `d = decidir(…)` en seco; si `d.clase !== 'aplicado'` → `d`. `v = await repo.vigente(c.pedidoId)`; si `v === undefined` o `v.sha256 !== c.sha256` o `v.bytes !== c.bytes` o `v.subidoPor !== c.por` → `{ clase: 'error', error: 'sin_documento' }`. Si `versionesRegistradas.get(c.pedidoId)` ya contiene `v.version` → `{ clase: 'error', error: 'sin_documento' }` (una versión no publica dos hechos con requestId distintos). Si no → `r = aplicar(c)` y, si `r.clase === 'aplicado'`, suma `v.version` al conjunto; devuelve `r`.

Métodos:
- `sincronizar()` = `enSerie(async () => …)`:
  1. `r = await intake.leerDesde(cursorIntake)` (si rechaza, la promesa rechaza y nada cambió). `r.clase === 'cursor_invalido'` → `{ clase: 'error', error: 'cursor_invalido' }`.
  2. Desde acá, todo síncrono. `rechazados = []`. Por cada `h` de `r.hechos`: `n = numeroDeCursor('intake', h.id)`; si `n === undefined` o (`cursorIntake !== null` y `n <= numeroDeCursor('intake', cursorIntake)`) → se salta. Si no: `p = conHechoIntake(intake.get(h.pedidoId), h)` y, si no es `undefined`, se guarda; por cada `c` de `comandosDeTriage(h)`: `d = aplicar(c)` y si `d.clase === 'error'` se agrega `{ hecho: h.id, error: d.error }`; `cursorIntake = h.id`.
  3. → `{ clase: 'ok', cursor: cursorIntake, rechazados }`.
- `ejecutar(c)` = `enSerie(() => c.tipo === 'subir_version' ? pasoSubirVersion(c) : aplicar(c))`. No lanza para ningún `ComandoGestor` bien tipado (03 D7).
- `subirDocumento(p)` = `enSerie(async () => …)`:
  1. `p.contenido.length === 0` → `{ clase: 'error', error: 'contenido_vacio' }`.
  2. `{ sha256, bytes } = huellaDocumento(p.contenido)`; `c = { tipo: 'subir_version', requestId: p.requestId, pedidoId: p.pedidoId, por: p.por, sha256, bytes }`.
  3. `d = decidir(…)` en seco; si `d.clase !== 'aplicado'` → `d` (no sube nada).
  4. `s = await repo.subirVersion(p)`; `s.clase === 'error'` → `{ clase: 'error', error: s.error }`.
  5. Si `s.clase === 'sin_cambio'` y `s.version.version` ya está en `versionesRegistradas` del pedido (esa versión ya tiene su hecho, quizá por otro requestId) → `{ clase: 'sin_cambio', motivo: 'repetido', pedido }` con el pedido actual, sin pasar por `pasoSubirVersion`.
  6. → `pasoSubirVersion(c)`.
- `cola(ruta)` → pedidos con `estado === ESTADO_DE[ruta]` y `responsable === null`, en orden de inserción. No pasa por `enSerie`.
- `ficha(id)` → `armarFicha(id, pedidos.get(id), intake.get(id))`. No sincroniza (03 D11). No pasa por `enSerie`.
- `leerDesde(desde)` (03 «Patterns to follow»): `n = desde === null ? 0 : numeroDeCursor('gestor', desde)`; `n === undefined || n > hechos.length` → `{ clase: 'cursor_invalido' }`; si no, `hechos.slice(n)` con `cursor: último.id ?? desde`.
- `documentos` → objeto nuevo `{ vigente, historial, contenido }` que delega en el repositorio (no expone el repositorio: `'subirVersion' in g.documentos` es `false`).

Las lecturas (`cola`, `ficha`, `leerDesde`, `documentos`) ven el último estado confirmado. Entre los pasos 4 y 6 de `subirDocumento`, `documentos.vigente` puede mostrar la versión antes de su `version_subida` (03 D8: lo peor es contenido sin hecho, que se arregla reintentando con el mismo `requestId`).

### 4.5 Cambio en el contrato (`app/src/contrato/gestor.ts`)

```ts
export type ErrorGestor =
  | /* … los nueve de hoy, sin cambios … */
  | { readonly error: 'request_id_reusado' }
  | { readonly error: 'sin_documento' };   // lo devuelve el Gestor (#21) cuando un subir_version no tiene documento
```

`decidir`, `huellaDe` y los demás tipos no cambian. Es aditivo: nadie hace `switch` exhaustivo sobre `ErrorGestor` (03 D8). `reglas.test.ts` del contrato sigue pasando (el comentario no puede tener `boolean`, `any` ni `TODO`).

## 5. Helpers de test (`app/test/gestor/ayudas.ts`)

```ts
export function relojFijo(inicio?: string): () => string;   // por defecto '2026-12-01T09:00:00.000Z', avanza 1 s por llamada
export type DatosHecho = DistributiveOmit<HechoIntake, 'id' | 'origen' | 'en'>;   // tipo auxiliar local
export function fuenteEnMemoria(inicial?: readonly DatosHecho[]): FuenteHechos<HechoIntake> & { agregar(...hs: DatosHecho[]): void };
export function fuenteQueIgnoraCursor(hechos: readonly HechoIntake[]): FuenteHechos<HechoIntake>;   // siempre devuelve todos dos veces
export function fuenteFija(r: LecturaHechos<HechoIntake> | Error): FuenteHechos<HechoIntake>;      // devuelve r o rechaza con r
export function gestorCon(...hs: DatosHecho[]): { g: GestorDePedidos; fuente: ReturnType<typeof fuenteEnMemoria> };   // crea fuente + Gestor con relojFijo
export function creado(pedidoId: string, tipo: TipoConocido, solicitante?: string): DatosHecho;   // pedido_creado por correo, solicitante por defecto laura.gomez@empresa.test
export function derivado(pedidoId: string, tipo: TipoConocido): DatosHecho;
```

`fuenteEnMemoria` asigna `id = cursor('intake', i + 1)`, `origen: 'intake'` y `en` con su propio reloj, y respeta la semántica de `leerDesde` del contrato (`null` = todo, sin novedades = mismo cursor, mal formado o adelantado = `cursor_invalido`). Si `DistributiveOmit` complica el tipado, alcanza con que cada builder devuelva `HechoIntake` sin `id`/`en` armado por la fuente; lo que importa es que los tests no repitan `id`s a mano.

## 6. Documentación

- `README.md` raíz:
  - «Estructura del repo»: `src/triage/        ruta de cada pedido derivado, reglas en una tabla (#21)` y `src/gestor/        estado, colas por ruta, responsable, qué falta y documento vigente (#21)`. Las rutas `src/triage/` y `src/gestor/` siguen apareciendo (CA-C3). Sin «(#21, pendiente)».
  - «Piezas»: Triage → `Construido en [app/src/triage/](app/src/triage/) (#21)`; Gestor de pedidos → `Construido en [app/src/gestor/](app/src/gestor/) (#21), en memoria`.
- `app/README.md`:
  - Primer párrafo: ya no dice «Hoy solo tiene el contrato»; dice que tiene el contrato, el Triage y el Gestor.
  - `## Triage (src/triage/)`: `comandosDeTriage` traduce `derivado_a_triage` en `ingresar` + `asignar_ruta`; las reglas son un supuesto a validar con Legales y se cambian en `CRITERIOS_POR_TIPO` (tabla con las tres rutas de hoy).
  - `## Gestor (src/gestor/)`: ejemplo de `crearGestor({ intake: abrirStore(…), ahora: () => new Date().toISOString() })` y `await g.sincronizar()`; `ejecutar`, `subirDocumento` (único camino para subir documentos), `documentos` (solo lectura), `cola`, `ficha` (la usa la API de permisos), `leerDesde`; el estado vive en memoria y se reconstruye sincronizando desde el principio; `cursor_invalido` no reinicia.
  - Se conservan todas las cadenas que exige `CA-C3` en `paquete.test.ts`.

## 7. Migraciones, compatibilidad y seguridad

- **Migraciones:** ninguna. No hay base ni archivos; el esquema del Intake no cambia. Un rollback de la PR deja el repo como estaba: el único cambio a código existente es un miembro nuevo de una unión (`sin_documento`), que nadie más usa.
- **Compatibilidad:** `decidir` y los tipos que consumen el Intake, #22 y #23 no cambian. Los tests del contrato y del Intake pasan sin tocarlos (salvo el test nuevo de CA-T28 en `tipos.test.ts`).
- **Seguridad y privacidad:**
  - Hechos sin contenido: claves exactas por acción y cadena trampa (CA-T26).
  - El Triage no lee contenido del Intake: solo hechos (CA-T2, CA-T30).
  - Solo el Gestor escribe documentos, después de autorizar con `decidir`; quien no es responsable recibe `no_es_responsable` sin que se consulte el repositorio (CA-T17, CA-T18).
  - Solo links `interno:documentos/…`; el tipo `LinkInterno` impide un `https://` (CA-T16).
  - `cursor_invalido` no reinicia desde `null`, para no mezclar pedidos de una base del Intake recreada (CA-T7).
  - La ficha sin solicitantes niega por defecto; los solicitantes solo crecen (CA-T22, CA-T24).
  - Hechos y pedidos congelados; fichas, historial y contenido se devuelven como copias (CA-T19, CA-T22, CA-T25).
  - Nada sale a servicios externos; datos solo `@empresa.test` (CA-T32).

## 8. Tabla CA → test

| CA | Archivo | Test |
|---|---|---|
| CA-T1 | `app/test/triage/triage.test.ts` | `CA-T1: rutaPara da la ruta esperada en las 8 combinaciones de criterios` |
| CA-T2 | `app/test/triage/triage.test.ts` | `CA-T2: CRITERIOS_POR_TIPO manda nda a plantilla, proveedor a redaccion y revision_documento a revision_especializada` |
| CA-T2 | `app/test/triage/triage.test.ts` | `CA-T2: la tabla cubre todos los tipos conocidos y dice que es un supuesto a validar con Legales` |
| CA-T3 | `app/test/triage/triage.test.ts` | `CA-T3: derivado_a_triage da ingresar y asignar_ruta con requestIds deterministas` |
| CA-T3 | `app/test/triage/triage.test.ts` | `CA-T3: las demás acciones del Intake no dan comandos y el hecho no se modifica` |
| CA-T4 | `app/test/gestor/gestor.test.ts` | `CA-T4: sincronizar pone cada pedido derivado en la cola de su ruta y publica ingresado y ruta_asignada` |
| CA-T5 | `app/test/gestor/gestor.test.ts` | `CA-T5: un segundo sincronizar sin novedades no cambia nada` |
| CA-T5 | `app/test/gestor/gestor.test.ts` | `CA-T5: una fuente que ignora el cursor y repite hechos da el mismo resultado` |
| CA-T5 | `app/test/gestor/gestor.test.ts` | `CA-T5: un Gestor nuevo sobre el mismo Intake reconstruye las mismas colas` |
| CA-T6 | `app/test/gestor/gestor.test.ts` | `CA-T6: un pedido incompleto no entra a ninguna cola hasta que se deriva` |
| CA-T7 | `app/test/gestor/gestor.test.ts` | `CA-T7: cursor_invalido del Intake devuelve error y no cambia nada` |
| CA-T7 | `app/test/gestor/gestor.test.ts` | `CA-T7: si leerDesde rechaza, sincronizar rechaza sin cambiar nada` |
| CA-T8 | `app/test/gestor/gestor.test.ts` | `CA-T8: un asignar_ruta rechazado queda en rechazados y el cursor avanza` |
| CA-T9 | `app/test/gestor/gestor.test.ts` | `CA-T9: carla toma un pedido de la cola de plantilla y queda como responsable` |
| CA-T9 | `app/test/gestor/gestor.test.ts` | `CA-T9: dos tomar a la vez sobre el mismo pedido dan un aplicado y un ya_tomado` |
| CA-T10 | `app/test/gestor/gestor.test.ts` | `CA-T10: otra tarea, no Legales y usuario desconocido no toman pedidos` |
| CA-T11 | `app/test/gestor/gestor.test.ts` | `CA-T11: las transiciones inválidas devuelven el error del contrato sin rechazar y sin cambiar nada` |
| CA-T12 | `app/test/gestor/gestor.test.ts` | `CA-T12: julia trabaja un pedido de redacción de punta a punta` |
| CA-T13 | `app/test/gestor/gestor.test.ts` | `CA-T13: escalar pasa el pedido a la cola de revisión especializada y tomas lo puede tomar` |
| CA-T14 | `app/test/gestor/gestor.test.ts` | `CA-T14: repetir un comando da repetido y reusar el requestId con otros datos da request_id_reusado` |
| CA-T15 | `app/test/gestor/gestor.test.ts` | `CA-T15: la cola sale por orden de ingreso y solo con pedidos sin responsable` |
| CA-T16 | `app/test/gestor/gestor.test.ts` | `CA-T16: subir otra versión reemplaza la vigente, deja historial y solo hay links internos` |
| CA-T17 | `app/test/gestor/gestor.test.ts` | `CA-T17: subirDocumento rechazado no deja versiones ni hechos` |
| CA-T17 | `app/test/gestor/gestor.test.ts` | `CA-T17: subirDocumento repetido da repetido y con otro contenido da request_id_reusado` |
| CA-T18 | `app/test/gestor/gestor.test.ts` | `CA-T18: ejecutar subir_version sin documento coincidente da sin_documento, y a quien no es responsable no_es_responsable` |
| CA-T18 | `app/test/gestor/gestor.test.ts` | `CA-T18: subirDocumento reintentado después de que otro requestId registró esa versión da repetido, no sin_documento` |
| CA-T18 | `app/test/gestor/gestor.test.ts` | `CA-T18: el contenido guardado sin hecho se arregla reintentando subirDocumento con el mismo requestId` |
| CA-T18 | `app/test/gestor/gestor.test.ts` | `CA-T18: el reintento de una versión ya registrada da repetido aunque después se haya subido otra` |
| CA-T19 | `app/test/gestor/documentos.test.ts` | `CA-T19: el repositorio numera por pedido, calcula sha256 y bytes y fecha con el reloj` |
| CA-T19 | `app/test/gestor/documentos.test.ts` | `CA-T19: el repositorio es idempotente por pedido y requestId y rechaza contenido vacío` |
| CA-T19 | `app/test/gestor/documentos.test.ts` | `CA-T19: el repositorio copia los bytes al guardar y al devolver` |
| CA-T20 | `app/test/gestor/gestor.test.ts` | `CA-T20: documentos solo expone vigente, historial y contenido (typecheck y ejecución)` |
| CA-T21 | `app/test/gestor/ficha.test.ts` | `CA-T21: conHechoIntake proyecta recibido, incompleto y datos completados` |
| CA-T21 | `app/test/gestor/gestor.test.ts` | `CA-T21: la ficha de un pedido en el Intake dice recibido o incompleto, y un ID desconocido da undefined` |
| CA-T22 | `app/test/gestor/ficha.test.ts` | `CA-T22: armarFicha usa el estado del Gestor y los solicitantes del Intake sin repetir` |
| CA-T22 | `app/test/gestor/gestor.test.ts` | `CA-T22: la ficha de un pedido derivado suma solicitantes después de derivar y devuelve copias` |
| CA-T23 | `app/test/gestor/gestor.test.ts` | `CA-T23: leer la ficha no sincroniza` |
| CA-T24 | `app/test/gestor/gestor.test.ts` | `CA-T24: camposVisibles del contrato sobre la ficha da lo que ve cada rol` |
| CA-T25 | `app/test/gestor/gestor.test.ts` | `CA-T25: leerDesde del Gestor tiene la semántica de cursor del contrato` |
| CA-T25 | `app/test/gestor/gestor.test.ts` | `CA-T25: los hechos y los pedidos de cola están congelados` |
| CA-T26 | `app/test/gestor/privacidad.test.ts` | `CA-T26: cada hecho del Gestor tiene exactamente las claves de su acción y ninguna de contenido` |
| CA-T26 | `app/test/gestor/privacidad.test.ts` | `CA-T26: la cadena trampa de un documento no aparece en hechos, fichas, colas ni resultados` |
| CA-T27 | `app/test/gestor/gestor.test.ts` | `CA-T27: subirDocumento y escalar en paralelo se aplican en orden` |
| CA-T27 | `app/test/gestor/gestor.test.ts` | `CA-T27: una operación que rechaza no traba las siguientes` |
| CA-T28 | `app/test/contrato/tipos.test.ts` | `CA-T28: ErrorGestor acepta sin_documento y sigue cerrado (typecheck)` |
| CA-T29 | `app/test/gestor/demo.e2e.test.ts` | `CA-T29: la bandeja de demo deja los 9 derivados en colas por ruta y P-0009 y P-0011 afuera` |
| CA-T29 | `app/test/gestor/demo.e2e.test.ts` | `CA-T29: un segundo sincronizar sobre la demo no cambia nada` |
| CA-T30 | `app/test/gestor/reglas.test.ts` | `CA-T30: src/triage y src/gestor solo importan lo permitido y no usan console ni require` |
| CA-T30 | `app/test/gestor/reglas.test.ts` | `CA-T30: src/triage y src/gestor no contienen any, TODO, enum ni namespace` |
| CA-T31 | `app/test/gestor/docs.test.ts` | `CA-T31: el README raíz ya no marca Triage ni Gestor como pendientes` |
| CA-T31 | `app/test/gestor/docs.test.ts` | `CA-T31: app/README.md explica el Triage y el Gestor` |
| CA-T32 | `app/test/gestor/reglas.test.ts` | `CA-T32: los archivos nuevos solo usan correos de empresa.test y ningún link http` |
| CA-T32 | `app/test/contrato/docs.test.ts` (existente) | `CA-C2: el perfil de issue-workflow.md tiene preparar, verificar y probar la PR de intake y app, y la fila paquetes` |

Notas para los tests:
- **CA-T11** es un test de tabla: por cada fila, toma una instantánea (`leerDesde(null)`, las tres `cola`, `ficha`, `documentos.historial`), ejecuta con `assert.doesNotReject`, compara `clase`/`error` y vuelve a comparar la instantánea con `deepEqual`. La instantánea se arma con un helper local `instantanea(g, id)`.
- **CA-T20**: `// @ts-expect-error` sobre `g.documentos.subirVersion` y `assert.equal('subirVersion' in g.documentos, false)`.
- **CA-T26**: tabla de claves esperadas por acción (`BASE = ['id','origen','en','pedidoId','requestId','actor','de','a','accion']`, más `tipo` en `ingresado`, `ruta` en `ruta_asignada`, `faltan` en `datos_pedidos`), comparada con `Object.keys(h).sort()`; la trampa es una cadena ficticia propia (por ejemplo `TRAMPA-CLAUSULA-SECRETA-7731`) codificada con `TextEncoder`.
- **CA-T29**: `DEMO = fileURLToPath(new URL('../../../intake/fixtures/bandeja-demo', import.meta.url))`, `leerBandeja(DEMO)`, `abrirStore(':memory:')`, `procesarNuevos({ mensajes, errores })`, `crearGestor({ intake: store, ahora: relojFijo() })`, `sincronizar()`, y `store.cerrar()` en `after`. Necesita `intake/node_modules` (lo instala `preparar`).
- **CA-T30/T32**: recorren con `readdirSync` las carpetas `src/triage/`, `src/gestor/` (y para T32 también `test/triage/`, `test/gestor/` salvo `reglas.test.ts`, que contiene los patrones). Exigen al menos 1 archivo en `src/triage/` y 3 en `src/gestor/`. Regex de imports como `app/test/contrato/reglas.test.ts`. Correos: `/[\w.+-]+@[\w-]+(\.[\w-]+)+/g` y cada match termina en `@empresa.test`.
