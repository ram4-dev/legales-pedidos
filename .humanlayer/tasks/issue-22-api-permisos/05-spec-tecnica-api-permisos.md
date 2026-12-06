---
task: issue-22-api-permisos
type: spec-tecnica
precedencia: 03-design-discussion-api-permisos.md > 02-research-api-permisos.md > ticket.md
---

# Spec técnica · API de permisos

Implementa `04-spec-funcional-api-permisos.md`. Las decisiones D1 a D16 están en `03-design-discussion-api-permisos.md`. Acá van los archivos, las firmas exactas, los textos de documentación y la tabla CA → test.

## 1. Forma de los datos (resumen del 03)

El cambio cruza dos límites: de HTTP a las reglas, y de las reglas al canal de hechos.

- **Forma A (descartada): un manejador que hace todo.** `manejar(req, res): void` parsea, lee la ficha, decide, arma el JSON, escribe la respuesta y hace `push` en un array exportado de hechos. Cada rama escribe su propio `writeHead(404, …)`, así que nada impide que una rama mande otro header u otro cuerpo. Además, cualquiera puede hacer `push` o `splice` sobre el array, o armar el `id` a mano.
- **Forma B (elegida): un núcleo puro, un adaptador HTTP fino y un registro dueño de sus hechos.** `consultarEstado(pedidoId, xUser, deps): Promise<Respuesta>` devuelve `{clase: 'ok', cuerpo} | {clase: 'no_encontrado'}`. `http.ts` tiene una sola respuesta 404 constante. `RegistroAccesos` guarda los hechos en un campo privado y solo expone `registrar({pedidoId, usuario, accion})` y `leerDesde`, y es él quien pone `id`, `origen` y `en`.

Se elige B porque cada estado tiene un solo dueño: la política es del contrato (`camposVisibles`), la ficha es de quien implementa `LecturaEstado`, los hechos y su contador son de `RegistroAccesos`, y los bytes de la respuesta son de `http.ts`. Quien llama sabe menos: para registrar pasa tres campos, sin poder elegir el `id` ni la hora, y #23 y #24 solo ven `crearManejador`/`escuchar` y `FuenteHechos<HechoPermisos>`. Como el 404 es una constante, una denegación y un ID inexistente no pueden responder distinto.

## 2. Restricciones de código

- TS 7.0.2 con el `tsconfig` de `app/`: `strict`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `noUncheckedIndexedAccess` y `allowImportingTsExtensions`. No se usan `enum`, `namespace`, parameter properties (hay que usar campos `#privados`) ni decorators. Los imports llevan `.ts`, y los de solo tipos usan `import type`.
- `api-permisos/src/` importa solo `node:*`, `./<x>.ts` y `../../app/src/contrato/index.ts` (CA-P21). No importa `intake/`, otros archivos del contrato ni `RepositorioDocumentos`.
- No se usan `any`, `TODO`, `enum` ni `namespace` en `src/`. No hay dependencias de runtime, y los datos de prueba son solo los ficticios del contrato o cadenas trampa sin dominio real (si hace falta un correo, `@empresa.test`).
- Las respuestas y los hechos se arman campo por campo, nunca con spread de la ficha ni del header.
- No se toca `app/` (en particular `app/src/contrato/` y `app/test/`), `intake/` ni `.github/workflows/`.
- Node local v24.23.0. `engines` pide `>=26` igual que `app/` e `intake/`, y sin `engine-strict` `npm ci` solo avisa.

## 3. Archivos

### Nuevos

| Archivo | Contenido |
|---|---|
| `api-permisos/package.json` | §4.1 |
| `api-permisos/package-lock.json` | Lo genera `cd api-permisos && npm install` una vez. Sin red: copiar `app/package-lock.json` y cambiar `"name": "app"` por `"name": "api-permisos"` en la raíz y en `packages[""]` (mismas devDependencies), y después confirmar que `npm ci` pasa |
| `api-permisos/tsconfig.json` | Copia byte a byte de `app/tsconfig.json` |
| `api-permisos/.gitignore` | `node_modules/` |
| `api-permisos/src/registro.ts` | §4.2 |
| `api-permisos/src/consulta.ts` | §4.3 |
| `api-permisos/src/http.ts` | §4.4 |
| `api-permisos/src/lectura-memoria.ts` | §4.5 |
| `api-permisos/src/main.ts` | §4.6 |
| `api-permisos/test/ayudas.ts` | Helpers de test, sin sufijo `.test` (§4.7) |
| `api-permisos/test/paquete.test.ts`, `docs.test.ts`, `registro.test.ts`, `consulta.test.ts`, `privacidad.test.ts`, `http.e2e.test.ts` | Tabla §8 |

### Modificados

| Archivo | Cambio |
|---|---|
| `api-permisos/README.md` | Se reemplaza entero (§6.2) |
| `docs/issue-workflow.md` | Filas `preparar`, `verificar` y `probar la PR` (§6.1). Nada más |
| `README.md` raíz | La celda de estado de la fila «API de permisos» (§6.3). Nada más |

## 4. Código

### 4.1 `api-permisos/package.json`

```json
{
  "name": "api-permisos",
  "private": true,
  "type": "module",
  "engines": { "node": ">=26" },
  "scripts": {
    "test": "node --test 'test/**/*.test.ts'",
    "start": "node src/main.ts",
    "typecheck": "tsc --noEmit"
  },
  "devDependencies": { "typescript": "7.0.2", "@types/node": "26.6.11" }
}
```

`tsc` sigue los imports hacia `../../app/src/contrato/` y los typechequea, igual que en `intake/`. El contrato no importa `node:*` ni paquetes, así que alcanza con `api-permisos/node_modules`.

### 4.2 `src/registro.ts`: dueño de los hechos

```ts
import { cursor, numeroDeCursor } from '../../app/src/contrato/index.ts';
import type { Cursor, FuenteHechos, HechoPermisos, LecturaHechos } from '../../app/src/contrato/index.ts';

// Lo único que elige quien registra. id, origen y en los pone el registro.
export type DatosAcceso = Pick<HechoPermisos, 'pedidoId' | 'usuario' | 'accion'>;

export class RegistroAccesos implements FuenteHechos<HechoPermisos> {
  readonly #hechos: HechoPermisos[] = [];   // solo agrega: no hay métodos para editar ni borrar
  readonly #reloj: () => string;            // ISO 8601
  constructor(reloj: () => string = () => new Date().toISOString()) { this.#reloj = reloj; }
  async registrar(d: DatosAcceso): Promise<HechoPermisos>;
  async leerDesde(desde: Cursor | null): Promise<LecturaHechos<HechoPermisos>>;
}
```

- `registrar`: arma `Object.freeze({ id: cursor('permisos', this.#hechos.length + 1), origen: 'permisos', en: this.#reloj(), pedidoId: d.pedidoId, usuario: d.usuario, accion: d.accion })` campo por campo, lo agrega y lo devuelve. El cálculo del `id` y el `push` corren sin un `await` en el medio, así que las llamadas concurrentes no pueden repetir un `id` (CA-P18).
- `leerDesde`: es la semántica de `intake/src/store.ts:173-178`. `n = desde === null ? 0 : numeroDeCursor('permisos', desde)`. Si `n === undefined || n > this.#hechos.length`, devuelve `{ clase: 'cursor_invalido' }`. Si no, `hechos = this.#hechos.slice(n)` (un array nuevo) y devuelve `{ clase: 'ok', hechos, cursor: hechos.at(-1)?.id ?? desde }`. Nunca rechaza por un cursor.

### 4.3 `src/consulta.ts`: núcleo, sin HTTP

```ts
import { camposVisibles, usuarioPorId } from '../../app/src/contrato/index.ts';
import type { FichaEstado, LecturaEstado } from '../../app/src/contrato/index.ts';
import type { RegistroAccesos } from './registro.ts';

export type EstadoVisible = { readonly id: string } & Partial<Pick<FichaEstado, 'estado' | 'responsable' | 'falta'>>;
export type Respuesta = { readonly clase: 'ok'; readonly cuerpo: EstadoVisible } | { readonly clase: 'no_encontrado' };
export interface Dependencias {
  readonly lectura: LecturaEstado;
  readonly registro: Pick<RegistroAccesos, 'registrar'>;
  readonly avisar?: (linea: string) => void;   // por defecto, una línea en stderr. Solo recibe textos fijos
}
export const AVISO_LECTURA = 'api-permisos: falló la lectura de estado';
export const AVISO_REGISTRO = 'api-permisos: falló el registro de auditoría';
export const avisarPorDefecto = (linea: string): void => { process.stderr.write(`${linea}\n`); };

export async function consultarEstado(pedidoId: string, xUser: string | undefined, deps: Dependencias): Promise<Respuesta>;
```

Algoritmo, en este orden (D7, D8, D10 y D12):
1. `u = xUser === undefined ? undefined : usuarioPorId(xUser)`. La comparación es exacta: no se pasa a minúsculas ni se recorta.
2. `f = await deps.lectura.ficha(pedidoId)`. Se llama siempre, aunque `u` sea `undefined`. Si rechaza, o lanza de forma sincrónica: `f = undefined` y `avisar(AVISO_LECTURA)`, sin el error.
3. `campos = camposVisibles(u, f)`, `usuario = u?.id ?? null` (nunca el texto del header) y `accion = f !== undefined && campos.length > 0 ? 'acceso_permitido' : 'acceso_denegado'`.
4. `await deps.registro.registrar({ pedidoId, usuario, accion })`. Si rechaza: `avisar(AVISO_REGISTRO)` y devuelve `{ clase: 'no_encontrado' }`.
5. Si se denegó, devuelve `{ clase: 'no_encontrado' }`. Si no, devuelve `{ clase: 'ok', cuerpo }`, donde `cuerpo` tiene `id: f.id` y, solo si están en `campos`, `estado: f.estado`, `responsable: f.responsable` y `falta: f.falta`, armados campo por campo. `contenido` y `adjuntos` no tienen fuente (D6) y no se leen.

`consultarEstado` no rechaza por fallas de la lectura ni del registro. `avisar` es `deps.avisar ?? avisarPorDefecto`.

### 4.4 `src/http.ts`: adaptador HTTP

```ts
import { createServer } from 'node:http';
import type { RequestListener, Server, ServerResponse } from 'node:http';
import { avisarPorDefecto, consultarEstado } from './consulta.ts';
import type { Dependencias } from './consulta.ts';

// Mismo formato de ID que valida el Intake (intake/src/hechos.ts). El contrato no lo exporta.
export const RUTA_ESTADO = /^\/pedidos\/(P-\d{4,})\/estado$/;
export const AVISO_INESPERADO = 'api-permisos: error inesperado';
export function crearManejador(deps: Dependencias): RequestListener;
export function escuchar(deps: Dependencias, puerto: number): Promise<Server>;   // listen(puerto, '127.0.0.1')
```

- Constantes del módulo: `CUERPO_404 = Buffer.from(JSON.stringify({ error: 'no encontrado' }))` y `cabeceras(n) = { 'content-type': 'application/json; charset=utf-8', 'content-length': String(n), 'cache-control': 'no-store' }`. Hay una sola función `noEncontrado(res)` que hace `res.writeHead(404, cabeceras(CUERPO_404.length)); res.end(CUERPO_404)`. Todas las ramas de denegación la usan.
- Manejador: `(req, res) => { void responder(req, res, deps); }`. `responder` es async y envuelve todo en `try/catch`. En el `catch`, `avisar(AVISO_INESPERADO)` y, si `!res.headersSent`, `noEncontrado(res)`. Nunca deja una promesa rechazada sin manejar.
  1. `ruta = (req.url ?? '').split('?', 1)[0]`, sobre la URL cruda, sin `new URL` ni decodificar (D4).
  2. Si `req.method !== 'GET'` o `ruta` no cumple `RUTA_ESTADO`, responde `noEncontrado(res)` sin consultar y sin registrar (D8, D11).
  3. `x = req.headers['x-user']`, y `r = await consultarEstado(id, typeof x === 'string' ? x : undefined, deps)`.
  4. Con `no_encontrado`, `noEncontrado(res)`. Con `ok`, primero `cuerpo = Buffer.from(JSON.stringify(r.cuerpo))` (si falla, se va al `catch`, CA-P14) y después `res.writeHead(200, cabeceras(cuerpo.length)); res.end(cuerpo)`.
- `escuchar`: `createServer(crearManejador(deps))`, y `listen(puerto, '127.0.0.1')` dentro de una promesa con `once('error', rechazar)`, como en `intake/src/fuentes/oauth.ts:47-54`. Resuelve con el `Server`. Quien lo llama lo cierra con `closeAllConnections()` y `close()`.

### 4.5 `src/lectura-memoria.ts`

```ts
import type { FichaEstado, LecturaEstado } from '../../app/src/contrato/index.ts';
export function lecturaEnMemoria(fichas: readonly FichaEstado[]): LecturaEstado;
// new Map(fichas.map((f) => [f.id, f])) y ficha: async (id) => mapa.get(id)
```

### 4.6 `src/main.ts` (`npm start`)

- `texto = process.env.PUERTO ?? '8022'`. Si no cumple `/^\d{1,5}$/`, o `Number(texto) > 65535`, escribe `api-permisos: PUERTO inválido` en stderr, pone `process.exitCode = 1` y termina sin escuchar.
- `server = await escuchar({ lectura: lecturaEnMemoria(Object.values(FICHAS)), registro: new RegistroAccesos() }, puerto)`. Toma el puerto real de `server.address()` e imprime en stdout `api-permisos escuchando en http://127.0.0.1:<puerto>`.
- Si `escuchar` rechaza (por ejemplo, con `EADDRINUSE`), escribe `api-permisos: no se pudo escuchar en el puerto <puerto>` y pone `exitCode = 1`. El puerto lo eligió el operador, no es un dato de la request.
- No hay manejo de señales: Ctrl-C termina el proceso.

### 4.7 `test/ayudas.ts`

- `RELOJ_FIJO = '2026-12-06T12:00:00.000Z'` y `registroFijo(): RegistroAccesos` (con ese reloj).
- `depsFicticias(extra?: Partial<Dependencias>)`: arma `{ lectura: lecturaEnMemoria(Object.values(FICHAS)), registro: registroFijo(), avisar }`, donde `avisar` junta líneas en un array `avisos`. Devuelve `{ deps, registro, avisos }`.
- `levantar(deps): Promise<{ puerto: number; cerrar(): Promise<void> }>` sobre `escuchar(deps, 0)`. `cerrar` hace `closeAllConnections()` y `close()`. Se usa con `after`.
- `pedir(puerto, { metodo = 'GET', ruta, headers? })` con `node:http` `request` (no `fetch`, que normaliza paths como `//pedidos` o `..`) contra `127.0.0.1`. Devuelve `{ status, cuerpo: string, crudos: [string, string][] }`, con `crudos` armado en pares desde `res.rawHeaders`. Para dos `X-User` se pasa `headers: { 'x-user': ['ana', 'beto'] }`.
- `sinDate(crudos)`: filtra los pares cuyo nombre, en minúsculas, es `date`.
- `TRAMPAS`: cadenas únicas (`contenido-trampa-7f3a`, `adjunto-trampa-7f3a`, `cuerpo-trampa-7f3a`, `usuario-trampa-xyz`, `error-trampa-7f3a`) y `lecturaTrampa()`: una `LecturaEstado` que devuelve cada ficha de `FICHAS` con las claves extra `contenido`, `adjuntos` y `cuerpo` (con un cast `as unknown as FichaEstado`, solo en el test).

## 5. Flujo y respuestas

```
req ─> http.ts ── método ≠ GET o ruta ≠ RUTA_ESTADO ──────────────> 404 (sin hecho)
          │ id bien formado
          v
       consulta.ts: usuarioPorId(x-user) · lectura.ficha(id) siempre · camposVisibles
          │ registra acceso_permitido o acceso_denegado (si falla: 404)
          v
       http.ts: ok ─> 200 JSON · no_encontrado ─> 404 · excepción ─> 404 + aviso
```

| Situación | Status | Cuerpo | Hecho |
|---|---|---|---|
| Permiso (solicitante, Legales) | 200 | `{id, estado, responsable, falta}` | `acceso_permitido` |
| Otro empleado, ID inexistente bien formado, `X-User` ausente o desconocido | 404 | `{"error":"no encontrado"}` | `acceso_denegado` (con `usuario: null` si no se resuelve) |
| Falla la lectura | 404 | ídem | `acceso_denegado` + `AVISO_LECTURA` |
| Falla el registro | 404 | ídem | ninguno + `AVISO_REGISTRO` |
| ID mal formado, otra ruta u otro método | 404 | ídem (`HEAD`, sin cuerpo) | ninguno |
| Falla la serialización | 404 | ídem | `acceso_permitido` (ya registrado) + `AVISO_INESPERADO` |

## 6. Documentación

### 6.1 `docs/issue-workflow.md` (tres filas)

El test `CA-C2` de `app/test/contrato/docs.test.ts` busca cada comando actual con los backticks incluidos (por ejemplo, ``'`cd intake && npm ci && cd ../app && npm ci`'``). Si se agregara texto dentro del mismo bloque de código, ese test fallaría. Por eso, cada fila conserva su bloque actual tal cual y suma un segundo bloque, que se corre desde la raíz. Así se cumple D15 sin tocar el test de #20. Valores nuevos:

| Clave | Valor |
|---|---|
| preparar | `` `cd intake && npm ci && cd ../app && npm ci` y, desde la raíz, `cd api-permisos && npm ci` (en un paquete nuevo, `npm install` la primera vez para generar `package-lock.json`) `` |
| verificar | `` `cd intake && npm run typecheck && npm test && cd ../app && npm run typecheck && npm test` y, desde la raíz, `cd api-permisos && npm run typecheck && npm test` · de punta a punta: `cd intake && npm start` `` |
| probar la PR | `` `gh pr checkout <PR> && (cd intake && npm ci && npm test && npm start) && (cd app && npm ci && npm test)` y luego `(cd api-permisos && npm ci && npm test)` `` |

(Los dobles backticks de arriba solo delimitan la celda en esta spec. En `issue-workflow.md` cada comando va entre backticks simples, como hoy.) `npm start` de `api-permisos` no va en «de punta a punta» porque no termina: lo cubre el E2E de CA-P4. La fila `paquetes` y el resto del perfil no cambian.

### 6.2 `api-permisos/README.md` (reemplazo completo)

Secciones, en este orden:
1. **Título e intro**: `# API de permisos (obligatoria)`. Es un servicio aparte, gestionado por 021, que decide en el servidor qué puede consultar cada usuario sobre un pedido. Está hecho con `node:http`, sin dependencias de runtime, e importa el contrato desde `../../app/src/contrato/index.ts`.
2. **Comandos**: `npm ci`, `npm run typecheck`, `npm test` y `npm start`. `npm start` escucha en `http://127.0.0.1:8022`, con otro puerto vía `PUERTO`, y usa los usuarios y las fichas ficticios del contrato en memoria. Ejemplo: `curl -i -H 'X-User: ana' http://127.0.0.1:8022/pedidos/P-0003/estado`.
3. **Reglas**: la identidad es simulada con `X-User`, usando los ids de `USUARIOS` con comparación exacta. Se niega por defecto. Una tabla con los cuatro roles, su status y sus claves exactas, igual a la de CA-P8. Quien no tiene permiso recibe `404 {"error":"no encontrado"}`, igual que un ID inexistente, una ruta desconocida o un método distinto de `GET`. No se sirven contenido ni adjuntos, ni siquiera al responsable: esta API lee solo `LecturaEstado`.
4. **Auditoría**: cada `GET` a un ID con formato `P-0001` deja un hecho `permisos:<n>` (`usuario`, `pedidoId`, `accion: acceso_permitido | acceso_denegado` y `en`), sin contenido, y con `usuario: null` si `X-User` falta o no es un usuario. `RegistroAccesos` cumple `FuenteHechos<HechoPermisos>`: se lee con `leerDesde(cursor)`. Guarda solo en memoria, así que después de un reinicio un cursor viejo da `cursor_invalido`. Si falla el registro, la respuesta es 404.
5. **Seguridad**: escucha solo en `127.0.0.1`, porque `X-User` se puede falsificar. Los avisos de stderr son textos fijos, sin datos de la request.
6. **Pruebas que tiene que pasar**: la misma tabla de hoy, con la Prueba A como `GET /pedidos/P-0003/estado` siendo `ana` (solicitante de `P-0003`), que da 200 con `{id, estado, responsable, falta}`, y la Prueba B como `GET /pedidos/P-0003/estado` siendo `beto` (otra área), que da 404 `{error: "no encontrado"}` con el mismo status, cuerpo y headers (salvo `Date`) que `GET /pedidos/P-9999/estado`.
7. **Fuera de la v1**: escritura, login, base de datos, despliegue, endpoint de auditoría y persistencia de hechos.

Se borra la sección «Pendiente».

### 6.3 `README.md` raíz

En la tabla de piezas, en la fila `| API de permisos | … |`, la tercera celda pasa de `Obligatoria · pendiente ([`api-permisos/`](api-permisos/))` a `Obligatoria · hecha: `cd api-permisos && npm start` ([`api-permisos/`](api-permisos/))`. El resto del archivo no cambia, y la sección «Estructura del repo» ya menciona `api-permisos/` (el test `CA-C3` de `app/` sigue pasando).

## 7. Migraciones, compatibilidad y seguridad

- **Migraciones: ninguna.** No hay base. Los hechos viven en memoria y se pierden al reiniciar, lo que el contrato ya prevé con `cursor_invalido`. Un rollback borra el paquete y vuelve las tres filas del perfil y la celda del README a su texto anterior. Nada más depende de `api-permisos/`.
- **Compatibilidad.** No se cambian `app/src/contrato/`, `app/test/` ni `intake/`. El texto anterior de las tres filas del perfil sigue presente, así que `CA-C2` de `app/` pasa sin cambios. #21 implementa `LecturaEstado` y se enchufa por `Dependencias.lectura`, sin tocar la API.
- **Permisos (riesgo alto del perfil).** La decisión es `camposVisibles` del contrato, que niega por defecto. Hay una sola constante para el 404, la ficha se lee siempre con un ID bien formado, y las fallas de la lectura, del registro o de la serialización responden ese mismo 404. La respuesta no trae pistas de rol (CA-P19).
- **Privacidad.** La respuesta y el hecho se arman campo por campo, `solicitantes` nunca sale, y el valor crudo de `X-User` no entra al hecho. Los avisos son constantes. Los tests usan cadenas trampa (CA-P9, CA-P12, CA-P17).
- **Superficie.** Escucha solo en `127.0.0.1`, sin dependencias de runtime, y nada sale de la máquina.

## 8. Tabla CA → test

Todos usan `node:test` y `node:assert/strict`, y los nombres son literales. Los marcados «(typecheck)» llevan `@ts-expect-error`. Los E2E levantan el servidor con `levantar` y lo cierran en `after`.

| CA | Archivo | Test |
|---|---|---|
| CA-P1 | `test/paquete.test.ts` | `CA-P1: package.json es ESM, pide node >=26, no tiene dependencies, sus devDependencies son las de app y tiene start, test y typecheck` |
| CA-P1 | `test/paquete.test.ts` | `CA-P1: existen package-lock.json y .gitignore con node_modules/, y tsconfig.json es igual al de app` |
| CA-P2 | `test/docs.test.ts` | `CA-P2: el perfil suma api-permisos a preparar, verificar y probar la PR sin cambiar los comandos de intake y app` |
| CA-P3 | `test/docs.test.ts` | `CA-P3: el README de api-permisos documenta comandos, PUERTO, las pruebas A y B con P-0003 y P-9999, la auditoría y que escucha solo en 127.0.0.1` |
| CA-P3 | `test/docs.test.ts` | `CA-P3: el README raíz marca la API de permisos como hecha con su comando` |
| CA-P4 | `test/http.e2e.test.ts` | `CA-P4: npm start levanta el servidor con datos ficticios, imprime la URL y responde la Prueba A` |
| CA-P4 | `test/http.e2e.test.ts` | `CA-P4: con PUERTO inválido termina con código 1 y un mensaje fijo, sin escuchar` |
| CA-P5 | `test/consulta.test.ts` | `CA-P5: ana sobre P-0003 da ok con id, estado, responsable y falta de la ficha` |
| CA-P5 | `test/http.e2e.test.ts` | `CA-P5: Prueba A por HTTP: ana en P-0003 recibe 200 con exactamente {id, estado, responsable, falta}` |
| CA-P6 | `test/http.e2e.test.ts` | `CA-P6: Prueba B por HTTP: beto en P-0003 y en P-9999 reciben el mismo status, cuerpo y headers salvo date, y date está en ambas` |
| CA-P7 | `test/consulta.test.ts` | `CA-P7: sin X-User, con zoe, con Ana, con «ana, beto» y con ana sobre P-0004 da no_encontrado` |
| CA-P7 | `test/http.e2e.test.ts` | `CA-P7: sin X-User, zoe, Ana, dos X-User y ana en P-0004 reciben el mismo 404 que P-9999` |
| CA-P8 | `test/consulta.test.ts` | `CA-P8: los cuatro roles reciben exactamente sus claves y rolSobre confirma cada rol` |
| CA-P8 | `test/consulta.test.ts` | `CA-P8: sofia en P-0004, tomas en P-0006, ana y pablo en P-0008 ven el estado; ana en P-0004 no` |
| CA-P8 | `test/http.e2e.test.ts` | `CA-P8: por HTTP, los cuatro roles reciben exactamente sus claves` |
| CA-P9 | `test/privacidad.test.ts` | `CA-P9: una ficha con contenido, adjuntos y cuerpo trampa no los deja salir en la respuesta de ningún rol, ni solicitantes ni correos` |
| CA-P9 | `test/paquete.test.ts` | `CA-P9: src no usa RepositorioDocumentos` |
| CA-P10 | `test/http.e2e.test.ts` | `CA-P10: IDs mal formados, otras rutas y otros métodos reciben el mismo 404 sin dejar hecho` |
| CA-P10 | `test/http.e2e.test.ts` | `CA-P10: HEAD recibe 404 sin cuerpo ni hecho, y la query se ignora` |
| CA-P11 | `test/http.e2e.test.ts` | `CA-P11: 200 y 404 llevan content-type json utf-8, content-length exacto y cache-control no-store, sin transfer-encoding` |
| CA-P12 | `test/consulta.test.ts` | `CA-P12: si ficha rechaza, da no_encontrado, registra acceso_denegado y avisa una línea fija sin el error ni el ID` |
| CA-P12 | `test/http.e2e.test.ts` | `CA-P12: por HTTP, una lectura que falla da el mismo 404 que un ID inexistente` |
| CA-P13 | `test/consulta.test.ts` | `CA-P13: si registrar rechaza, da no_encontrado aunque el usuario tenga permiso y avisa una línea fija` |
| CA-P14 | `test/http.e2e.test.ts` | `CA-P14: un error al serializar da el mismo 404, una línea fija, y la request siguiente responde 200` (ficha con `falta: [1n]` vía cast) |
| CA-P15 | `test/consulta.test.ts` | `CA-P15: ficha se llama aunque falte el usuario o sea desconocido, y denegado e inexistente registran un hecho cada uno` |
| CA-P16 | `test/consulta.test.ts` | `CA-P16: cada consulta registra un solo hecho con usuario, pedido, resultado y en; usuario null si no se resuelve` |
| CA-P16 | `test/http.e2e.test.ts` | `CA-P16: por HTTP, el hecho de cada consulta ya está registrado cuando llega la respuesta` |
| CA-P17 | `test/privacidad.test.ts` | `CA-P17: los hechos tienen exactamente id, origen, en, pedidoId, usuario y accion, sin cadenas trampa, correos ni el X-User desconocido` |
| CA-P18 | `test/registro.test.ts` | `CA-P18: con el registro vacío, leerDesde(null) devuelve ok sin hechos y cursor null` |
| CA-P18 | `test/registro.test.ts` | `CA-P18: registrar pone id permisos:<n> contiguo, origen permisos y en del reloj, y congela el hecho` |
| CA-P18 | `test/registro.test.ts` | `CA-P18: leer desde el último cursor devuelve solo lo nuevo y sin novedades devuelve el mismo cursor` |
| CA-P18 | `test/registro.test.ts` | `CA-P18: un cursor mal formado, de otro origen o posterior al último da cursor_invalido sin rechazar` |
| CA-P18 | `test/registro.test.ts` | `CA-P18: 20 registros concurrentes reciben ids únicos y contiguos, y modificar lo leído no cambia el registro` |
| CA-P18 | `test/registro.test.ts` | `CA-P18: RegistroAccesos cumple FuenteHechos<HechoPermisos> y registrar rechaza id, origen, en y claves de contenido (typecheck)` |
| CA-P19 | `test/http.e2e.test.ts` | `CA-P19: X-Rol, ?rol= y ?campos= no cambian la respuesta, y ninguna respuesta trae rol, campos ni permisos` |
| CA-P20 | `test/http.e2e.test.ts` | `CA-P20: escuchar abre el puerto solo en 127.0.0.1` |
| CA-P20 | `test/paquete.test.ts` | `CA-P20: el único .listen( de src está en http.ts y usa 127.0.0.1` |
| CA-P21 | `test/paquete.test.ts` | `CA-P21: src solo importa node:*, ./*.ts y el index del contrato` |
| CA-P21 | `test/paquete.test.ts` | `CA-P21: src no contiene any, TODO, enum ni namespace` |
| CA-P22 | suites completas de `intake/`, `app/` y `api-permisos/` | Sin test con nombre propio: la tarea V corre el perfil y los `git diff` que prueban que `app/`, `intake/` y `.github/` no cambiaron |

Detalles para los tests de fuente (CA-P9, CA-P20, CA-P21): leen cada `src/*.ts` con `readdirSync`. Los imports se detectan con `/from\s+'([^']+)'/g` e `/import\(\s*'([^']+)'/g`, y cada especificador tiene que cumplir `/^node:[a-z/]+$/`, `/^\.\/[a-z-]+\.ts$/` o ser exactamente `'../../app/src/contrato/index.ts'`. Las palabras se buscan con `\b` (`/\bany\b/`, `/TODO/`, `/\benum\b/`, `/\bnamespace\b/`, `/RepositorioDocumentos/`). Los comentarios de `src/` no deben usar esas palabras.

Ningún CA queda sin test.
