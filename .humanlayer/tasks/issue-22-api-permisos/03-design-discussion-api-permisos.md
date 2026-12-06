---
task: issue-22-api-permisos
type: design-discussion
repo: ram4-dev/legales-pedidos
branch: agent/issue-22-api-de-permisos-get-pedidosidestado-con-7cvg
sha: d2a68f94bb0967465da5ec846f3078756d4233b2
---

# Design discussion · API de permisos (`GET /pedidos/{id}/estado`)

## Summary of change request
Un servicio local aparte, en el paquete `api-permisos/`, que responde `GET /pedidos/{id}/estado` y decide en el servidor qué ve cada usuario según la tabla «Qué ve cada uno». La identidad es simulada con el header `X-User` y los usuarios ficticios del contrato. El estado se lee con `LecturaEstado`: en los tests, con una implementación en memoria; en la app, con la del Gestor (#21). Quien no tiene permiso recibe un 404 igual al de un ID inexistente, y la regla es negar por defecto. Cada acceso y cada denegación dejan un hecho de auditoría sin contenido en el canal de hechos del contrato.

## Current State
- La API existe solo como README. Nadie puede preguntar «¿en qué quedó mi pedido?» sin escribirle a Legales.
- La política ya está escrita como reglas puras en el contrato: quién es solicitante, quién es el responsable, qué campos ve cada rol, y que una lista vacía equivale a 404. Nadie la aplica todavía en un servidor.
- El canal de hechos ya tiene el tipo «acceso permitido / acceso denegado», pero nadie lo produce ni lo puede leer.
- El README de la API pone sus pruebas con `P-001`. Los pedidos reales y ficticios tienen la forma `P-0001`.

## Desired End State
- `cd api-permisos && npm start` levanta un servidor HTTP en `127.0.0.1` con pedidos y usuarios ficticios en memoria.
- `curl -H 'X-User: ana' http://127.0.0.1:8022/pedidos/P-0003/estado` devuelve `200 {"id":"P-0003","estado":"en_triage","responsable":null,"falta":[]}`.
- Con `beto` sobre `P-0003`, sin `X-User`, con un usuario desconocido, con `P-9999`, con un ID mal formado, con otro método o con otra ruta, la respuesta es la misma: `404 {"error":"no encontrado"}`, con los mismos headers salvo `Date`.
- Cada consulta a un pedido (`GET` sobre un ID bien formado) deja un hecho `permisos:<n>` con usuario, pedido, resultado y cuándo, que se lee con `leerDesde(cursor)` como los otros orígenes. Auditoría (#23) y el servidor local (#24) lo conectan sin conocer cómo se guarda.
- El perfil prepara, verifica y prueba la PR también de `api-permisos/`.

## What we're not doing
- No hay endpoints de escritura, login real, sesión, base de datos ni despliegue (`docs/decisiones.md`, «Fuera de la v1»).
- No se sirve el contenido ni los adjuntos del contrato por esta API, ni siquiera al responsable (ver D6).
- No se implementa `LecturaEstado` sobre el Gestor: eso es #21. Acá hay una implementación en memoria sobre los datos ficticios para los tests y para `npm start`.
- No hay endpoint HTTP para leer los hechos de auditoría: se exponen como módulo (`FuenteHechos<HechoPermisos>`), y #24 los conecta en proceso.
- No se cambia `app/src/contrato/` (ver D9).
- No hay persistencia de la auditoría entre reinicios, límite de tamaño ni rotación.
- No se mide ni se iguala el tiempo de respuesta con retardos artificiales (ver D12).

## Proposed End State Architecture

### 1. Forma de los datos (antes que nada)

El cambio cruza dos límites: HTTP → reglas (lo que llega en la request) y reglas → canal de hechos (lo que se audita). Se esbozaron dos formas.

| | Forma A · un manejador HTTP que hace todo | Forma B · núcleo puro + adaptador HTTP fino + registro dueño de sus hechos (**elegida**) |
|---|---|---|
| Módulos | `servidor.ts` con `(req, res) => …`: parsea, lee la ficha, decide, arma el JSON, escribe la respuesta y hace `push` a un array global de hechos | `http.ts` (ruta y bytes), `consulta.ts` (usuario, ficha, campos, auditoría, cuerpo), `registro.ts` (hechos y cursor), `lectura-memoria.ts` |
| Firma central | `manejar(req: IncomingMessage, res: ServerResponse): void` | `consultarEstado(pedidoId: string, xUser: string \| undefined, deps: Dependencias): Promise<Respuesta>` |
| Resultado | Cada rama escribe su `res.writeHead(404, …)`. Nada impide que una rama ponga otro header u otro cuerpo | `Respuesta = { clase: 'ok'; cuerpo: EstadoVisible } \| { clase: 'no_encontrado' }`. El adaptador tiene **una sola** respuesta 404 constante (cuerpo y headers precalculados) para todas las ramas |
| Dueño de los hechos | Un array exportado: cualquiera puede `push`, `splice` o armar el `id` a mano | `RegistroAccesos`: array privado (`#hechos`), solo `registrar({ pedidoId, usuario, accion })` y `leerDesde`. Pone `id`, `origen` y `en`. Hechos congelados |
| Qué sabe quien llama (#24, #23) | Tiene que importar el array y conocer el formato del cursor | `crearManejador({ lectura, registro })` para HTTP. `registro` cumple `FuenteHechos<HechoPermisos>` para Auditoría. Nada más |
| Test de claves por rol | Solo por HTTP | Unitario sobre `consultarEstado` y E2E por HTTP |

Se elige B. Cada estado tiene un solo dueño: la política está en el contrato (`camposVisibles`), la ficha la tiene quien implementa `LecturaEstado`, los hechos y su contador los tiene `RegistroAccesos`, y los bytes de la respuesta los tiene `http.ts`. Quien llama sabe menos: para registrar pasa tres campos y no puede elegir el `id` ni la hora. Como el 404 es una sola constante, es imposible por construcción que una denegación y un ID inexistente respondan distinto.

### 2. Tipos y firmas (esbozo)

```ts
// api-permisos/src/registro.ts
import type { Cursor, FuenteHechos, HechoPermisos, LecturaHechos } from '../../app/src/contrato/index.ts';
export type DatosAcceso = Pick<HechoPermisos, 'pedidoId' | 'usuario' | 'accion'>;   // sin id, origen ni en: los pone el registro
export class RegistroAccesos implements FuenteHechos<HechoPermisos> {
  readonly #hechos: HechoPermisos[] = [];          // solo agrega: no hay métodos para editar ni borrar
  readonly #reloj: () => string;                   // ISO 8601; en tests, fijo
  constructor(reloj: () => string = () => new Date().toISOString());
  async registrar(d: DatosAcceso): Promise<HechoPermisos>;   // id = cursor('permisos', n + 1), Object.freeze, armado campo por campo
  async leerDesde(desde: Cursor | null): Promise<LecturaHechos<HechoPermisos>>;   // misma semántica que intake/src/store.ts
}

// api-permisos/src/consulta.ts
import type { FichaEstado, LecturaEstado } from '../../app/src/contrato/index.ts';
export type EstadoVisible = { readonly id: string } & Partial<Pick<FichaEstado, 'estado' | 'responsable' | 'falta'>>;
export type Respuesta = { readonly clase: 'ok'; readonly cuerpo: EstadoVisible } | { readonly clase: 'no_encontrado' };
export interface Dependencias {
  readonly lectura: LecturaEstado;
  readonly registro: Pick<RegistroAccesos, 'registrar'>;
  readonly avisar?: (linea: string) => void;       // stderr por defecto; solo textos fijos, nunca el error ni datos
}
export async function consultarEstado(pedidoId: string, xUser: string | undefined, deps: Dependencias): Promise<Respuesta>;

// api-permisos/src/http.ts
import type { RequestListener } from 'node:http';
export const RUTA_ESTADO = /^\/pedidos\/(P-\d{4,})\/estado$/;   // mismo formato de ID que el Intake (intake/src/hechos.ts)
export function crearManejador(deps: Dependencias): RequestListener;

// api-permisos/src/lectura-memoria.ts
export function lecturaEnMemoria(fichas: readonly FichaEstado[]): LecturaEstado;

// api-permisos/src/main.ts  (npm start): lecturaEnMemoria(Object.values(FICHAS)), new RegistroAccesos(),
//   listen(Number(process.env.PUERTO ?? 8022), '127.0.0.1'), imprime la URL.
```

### 3. Flujo de una request

```
req ──> http.ts
         │ método ≠ GET, o la ruta (sin query) no cumple RUTA_ESTADO ──> NO_ENCONTRADO (sin hecho)
         │ pedidoId bien formado
         v
       consulta.ts
         u = typeof x-user === 'string' ? usuarioPorId(x-user) : undefined   (exacto, sin pasar a minúsculas)
         f = await lectura.ficha(pedidoId)  ── siempre, aunque u sea undefined; si rechaza: f = undefined + avisar(texto fijo)
         campos = camposVisibles(u, f)       ── contrato: niega por defecto
         usuario = u?.id ?? null
         campos vacío ─> await registro.registrar({pedidoId, usuario, accion:'acceso_denegado'}) ─> no_encontrado
         si no        ─> await registro.registrar({pedidoId, usuario, accion:'acceso_permitido'}) ─> ok {id, …campos ∩ {estado,responsable,falta}}
         registrar rechaza ─> no_encontrado (no hay acceso sin auditoría)
         v
       http.ts: ok ─> 200 JSON | no_encontrado ─> NO_ENCONTRADO
                cualquier excepción no prevista ─> NO_ENCONTRADO
```

Headers de las dos respuestas (los pone `http.ts`; `node:http` suma `Date`, `Connection` y `Keep-Alive`):
`content-type: application/json; charset=utf-8`, `content-length: <bytes>`, `cache-control: no-store`.

### 4. Paquete y perfil

Archivos nuevos: `api-permisos/{package.json,package-lock.json,tsconfig.json,.gitignore}`, `api-permisos/src/{registro,consulta,http,lectura-memoria,main}.ts`, `api-permisos/test/{registro,consulta,privacidad}.test.ts`, `api-permisos/test/http.e2e.test.ts`. Archivos tocados: `api-permisos/README.md`, `docs/issue-workflow.md` (tres filas del perfil), `README.md` raíz (fila «API de permisos»: de «pendiente» a hecho, con el comando).

Perfil (se agrega al final de cada fila; los textos actuales quedan como prefijo, así que `app/test/contrato/docs.test.ts`, que usa `includes`, sigue pasando):
- preparar: `… && cd ../api-permisos && npm ci`
- verificar: `… && cd ../api-permisos && npm run typecheck && npm test`
- probar la PR: `… && (cd api-permisos && npm ci && npm test)`

## Decisiones tomadas

- **D1 · Stack: `node:http` puro, sin dependencias de runtime.** Se deduce del repo: el único servidor (`intake/src/fuentes/oauth.ts`) usa `createServer` sin librería, `app/` no tiene `dependencies` y el perfil pide `typescript 7.0.2` y `@types/node 26.6.11`. Un endpoint con una ruta no justifica un framework. `package.json` y `tsconfig.json` se copian de `app/` (`"type": "module"`, `engines >=26`, scripts `test` y `typecheck`) y se suma `start: node src/main.ts`. Prototipo: el código de abajo compila con el tsconfig del repo y corre con Node 24.23.0. Ojo: `erasableSyntaxOnly` y el type stripping de Node no aceptan parameter properties (`constructor(private x)`): hay que usar campos `#privados`.
- **D2 · Una sola respuesta 404 constante, usada por todas las ramas.** El cuerpo (`{"error":"no encontrado"}`, 25 bytes) y los headers se arman una vez, con `content-length` explícito (si no, sale `transfer-encoding: chunked`; research P6). Evidencia del prototipo descartable (`scratchpad/p22/proto.ts`, fuera del repo): con `beto` en P-0003, sin `X-User`, con `zoe`, con `Ana`, con dos `X-User`, con `P-001`, con `//pedidos/…`, con `/estado/`, con `/`, con `POST` y con una lectura que falla, el status, el cuerpo y la lista de headers sin `date` son idénticos a los de `beto` en `P-9999`.
- **D3 · `Date` se deja; los tests comparan todos los headers salvo `date`, y verifican que `date` esté en las dos.** RFC 9110 §6.6.1 pide `Date` en los 4xx a un servidor con reloj. Es el único header que varía, y varía con el reloj, no con el pedido: no revela nada. `HEAD` responde `connection: close` en lugar de `keep-alive`. No es un oráculo, porque `HEAD` siempre da 404 sea cual sea el ID.
- **D4 · Ruta: regex sobre `req.url` crudo, sin `new URL`.** `^/pedidos/(P-\d{4,})/estado$` sobre lo que está antes del primer `?`. La query se ignora (el prototipo da 200 con `?x=1`, igual que sin query). Prototipo: `new URL('//pedidos/P-0003/estado', base).host` es `pedidos`, así que `new URL` convertiría ese path en un host. Con la regex no se decodifica nada: `P%2D0003` no matchea y da 404.
- **D5 · Formato de ID válido: `P-\d{4,}`, el mismo que valida el Intake (`intake/src/hechos.ts:172`), y el contrato usa `P-0001`… (D13 de #20).** El README de la API se actualiza: Prueba A con `ana` en `P-0003` (`ana` es solicitante de P-0003 en `FICHAS`) y Prueba B con `beto` en `P-0003` contra `P-9999`. La regex vive en `api-permisos/src/http.ts` con un comentario que apunta al Intake, porque el contrato no exporta el formato y `api-permisos/` no importa `intake/`.
- **D6 · Forma JSON por rol.** La respuesta se arma campo por campo desde `camposVisibles` y nunca con spread de la ficha: `id` siempre, y `estado`, `responsable` y `falta` solo si están en la lista. `contenido` y `adjuntos` no tienen fuente en `FichaEstado` y este endpoint no lee `RepositorioDocumentos`: el ticket dice que la API lee el estado «con la interfaz de lectura del contrato», y `decisiones.md` la llama «lectura de estado». Resultado:

  | Rol sobre el pedido | Status | Claves exactas |
  |---|---|---|
  | solicitante | 200 | `id, estado, responsable, falta` |
  | legales_responsable | 200 | `id, estado, responsable, falta` |
  | legales_otro | 200 | `id, estado, responsable, falta` |
  | otro_empleado | 404 | `error` |

  `solicitantes` (correos de otras personas) nunca sale. `responsable` es el `UsuarioId` (`'carla'`) o `null`, como en el contrato. Si después se quiere que el responsable reciba un link al documento, es una clave más solo para ese rol, y no rompe a nadie. El test de privacidad usa una `LecturaEstado` que devuelve la ficha con claves extra trampa (`contenido`, `adjuntos`, `cuerpo`) y verifica que no aparecen ni en el cuerpo ni en los hechos.
- **D7 · `X-User` ausente, desconocido o mal formado → `usuario: null` en el hecho, sin copiar el valor.** Solo se registra un `UsuarioId` si `usuarioPorId` lo resuelve. El contrato admite `null` (`hechos.ts:75-78`) y `decisiones.md` pide auditoría con «quién», no con texto arbitrario de la request. Copiar el header metería en la auditoría cualquier string, de cualquier largo, que mande un cliente. La comparación es exacta (`Ana` es desconocido). Node junta dos `X-User` en `"ana, beto"`, que no es un usuario: niega. Los espacios alrededor los quita HTTP (`' ana '` llega como `ana`; prototipo).
- **D8 · Qué se audita: toda consulta `GET` a un ID bien formado, permitida o denegada.** Esto incluye el ID inexistente bien formado (`P-9999`, `acceso_denegado`), el usuario desconocido y la lectura que falla. Las requests que no nombran un pedido (ID mal formado, otra ruta, otro método) responden el mismo 404 y no dejan hecho, porque `HechoPermisos.pedidoId` es obligatorio y el canal solo lleva IDs de pedido válidos (el Intake rechaza los que no cumplen `P-\d{4,}`). El hecho se registra antes de responder. Si `registrar` falla, la respuesta es 404: no hay acceso sin auditoría.
- **D9 · Los hechos viven en `RegistroAccesos`, en memoria y de solo agregar, que implementa `FuenteHechos<HechoPermisos>`. El contrato no cambia.** Es dueño `api-permisos/` («reglas de autorización y su registro de accesos», ticket). En memoria porque el README dice «en memoria, sin base de datos». Si el proceso se reinicia, un cursor viejo da `cursor_invalido`, que es justo lo que el contrato prevé para «la base se recreó». No hace falta un `DatosHechoPermisos` en el contrato: `DatosAcceso = Pick<HechoPermisos, 'pedidoId' | 'usuario' | 'accion'>` es local y más angosto (quien llama no elige `id`, `origen` ni `en`). Prototipo: `Omit<HechoPermisos, 'id'>` también conserva las claves `never` (`@ts-expect-error` con `cuerpo` se cumple), pero `Pick` alcanza. Así no se toca un archivo de #20 que #21 y #23 usan en paralelo. `leerDesde` copia la semántica de `intake/src/store.ts:173-178`, y cada hecho se congela con `Object.freeze`.
- **D10 · Si `LecturaEstado.ficha` rechaza, la respuesta es 404, el hecho es `acceso_denegado` y se escribe en stderr una línea fija (`api-permisos: falló la lectura de estado`).** Se deduce del criterio duro: un 500 o un 503 solo para el pedido cuya lectura falla (una fila rota) le diría a `beto` que ese pedido existe. Además, «se niega por defecto» y `camposVisibles(u, undefined) = []`. La línea no incluye el mensaje del error ni el ID, porque podría traer contenido. El trade-off aceptado: durante una caída, el solicitante ve «no encontrado», y la métrica de denegaciones de #23 sube. La línea de stderr permite distinguir la caída.
- **D11 · Métodos distintos de `GET`, `HEAD` incluido, y rutas desconocidas → el mismo 404, sin `405` ni `Allow`.** Es la opción más chica y no agrega información. El 404 no depende del ID.
- **D12 · Tiempo: mismo camino para denegado e inexistente, sin retardos artificiales.** Con un ID bien formado, `ficha()` se llama siempre, aunque el usuario sea desconocido. Las dos ramas hacen un `registrar` y escriben la misma respuesta. Lo único que corta antes es un ID mal formado o una ruta desconocida, que no nombran ningún pedido. No hay test de tiempos, porque sería inestable. El diseño lo cubre con un test que verifica que `ficha` se llamó en los casos sin usuario y con usuario desconocido.
- **D13 · El servidor escucha solo en `127.0.0.1`** (como `oauth.ts:51`), en `PUERTO` (por defecto 8022). Como `X-User` se puede falsificar por diseño (identidad simulada, ticket), no se expone fuera de la máquina. En los tests, puerto 0 y cierre con `closeAllConnections()` + `close()` (research P5 y P6).
- **D14 · La autorización vive solo en el servidor.** La respuesta no trae `rol`, `campos` ni ninguna pista de permisos: el front muestra lo que llega. Un test verifica que las claves de la respuesta son exactamente las de D6.
- **D15 · Integración al perfil.** La fila «paquetes» de `docs/issue-workflow.md` exige que la PR sume el paquete a `preparar`, `verificar` y `probar la PR`. Se agrega al final de cada comando (sección 4). `app/test/contrato/docs.test.ts` compara con `includes`, así que el prefijo actual sigue pasando. #21 y #23 no tocan el perfil (están dentro de `app/src/`), así que el riesgo de conflicto queda en #24.
- **D16 · Tests siguiendo el patrón del repo:** `node:test` + `node:assert/strict`, nombres `CA-xx: …` en español, datos de `FICHAS` y `usuarioPorId`, dobles inyectados por parámetro (lectura que falla, registro que falla, `avisar` que junta líneas), y E2E por HTTP real en `test/http.e2e.test.ts` con `fetch` global, como `intake/test/oauth.test.ts`. Solo datos ficticios `empresa.test`. Nada sale de la máquina.

## Design Questions

Ninguna abierta. Las dudas de permisos y seguridad (404 ante una falla de lectura, qué se audita, usuario `null`, forma del JSON del responsable) se resolvieron con el criterio duro del ticket (404 indistinguible, negar por defecto) o con el contrato (`camposVisibles`, `HechoPermisos.usuario: UsuarioId | null`, `pedidoId` obligatorio). Ninguna amplía lo que alguien ve.

## Resolved Design Questions

(vacío)

## Patterns to follow

**Servidor local en loopback y cierre** (actual, `intake/src/fuentes/oauth.ts:47-54`, `113-115`):
```ts
const server = createServer();
await new Promise<void>((ok, mal) => { server.once('error', mal); server.listen(0, '127.0.0.1', () => ok()); });
// … finally:
server.closeAllConnections(); server.close();
```
Propuesto: `main.ts` hace lo mismo con `createServer(crearManejador(deps))` y `PUERTO`. El E2E levanta con puerto 0, toma `server.address().port` y cierra en `after`.

**Fuente de hechos con cursor** (actual, `intake/src/store.ts:173-178`):
```ts
async leerDesde(desde: Cursor | null): Promise<LecturaHechos<HechoIntake>> {
  const n = desde === null ? 0 : numeroDeCursor('intake', desde);
  if (n === undefined || n > ultimoOrdenEventos(this.#db)) return { clase: 'cursor_invalido' };
  const hechos = eventosDesde(this.#db, n, this.#ruta).map(({ orden, evento }) => aHecho(orden, evento, this.#ruta));
  return { clase: 'ok', hechos, cursor: hechos.at(-1)?.id ?? desde };
}
```
Propuesto (`RegistroAccesos`, probado en el prototipo):
```ts
async registrar(d: DatosAcceso): Promise<HechoPermisos> {
  const h: HechoPermisos = Object.freeze({ id: cursor('permisos', this.#hechos.length + 1), origen: 'permisos', en: this.#reloj(),
    pedidoId: d.pedidoId, usuario: d.usuario, accion: d.accion });   // campo por campo, sin spread
  this.#hechos.push(h);
  return h;
}
async leerDesde(desde: Cursor | null): Promise<LecturaHechos<HechoPermisos>> {
  const n = desde === null ? 0 : numeroDeCursor('permisos', desde);
  if (n === undefined || n > this.#hechos.length) return { clase: 'cursor_invalido' };
  const hechos = this.#hechos.slice(n);
  return { clase: 'ok', hechos, cursor: hechos.at(-1)?.id ?? desde };
}
```

**Política del contrato, sin reescribirla** (actual, `app/src/contrato/permisos.ts:33-37`): `camposVisibles(u | undefined, f | undefined)` → `[]` niega. Propuesto (`consulta.ts`):
```ts
const campos = camposVisibles(u, f);
if (f === undefined || campos.length === 0) { await registro.registrar({ pedidoId, usuario, accion: 'acceso_denegado' }); return { clase: 'no_encontrado' }; }
await registro.registrar({ pedidoId, usuario, accion: 'acceso_permitido' });
return { clase: 'ok', cuerpo: {
  id: f.id,
  ...(campos.includes('estado') ? { estado: f.estado } : {}),
  ...(campos.includes('responsable') ? { responsable: f.responsable } : {}),
  ...(campos.includes('falta') ? { falta: f.falta } : {}),
} };
```

**Respuesta 404 única** (propuesto, `http.ts`):
```ts
const CUERPO_404 = Buffer.from(JSON.stringify({ error: 'no encontrado' }));
const cabeceras = (n: number) => ({ 'content-type': 'application/json; charset=utf-8', 'content-length': String(n), 'cache-control': 'no-store' });
const noEncontrado = (res: ServerResponse): void => { res.writeHead(404, cabeceras(CUERPO_404.length)); res.end(CUERPO_404); };
```

**Tests** (actual: `app/test/contrato/permisos.test.ts` arma usuarios con `usuarioPorId` y compara celda por celda; `intake/test/oauth.test.ts` usa HTTP real con `fetch`). Propuesto: una tabla `[usuario, pedido, status, claves]` para los cuatro roles (`ana`/P-0003, `beto`/P-0003, `carla`/P-0004, `julia`/P-0004), comparada con `assert.deepEqual(Object.keys(cuerpo).sort(), claves)`. Para la Prueba B, `assert.deepEqual(sinDate(r1.headers), sinDate(r2.headers))` entre `beto`/P-0003 y `beto`/P-9999, más el mismo status y el mismo texto de cuerpo.
