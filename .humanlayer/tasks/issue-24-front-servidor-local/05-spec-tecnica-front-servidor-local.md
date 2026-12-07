---
task: issue-24-front-servidor-local
type: spec-tecnica
fuente: 03-design-discussion-front-servidor-local.md (cerrada) y 04-spec-funcional-front-servidor-local.md
---

# Spec técnica · front y servidor local (#24)

Todas las rutas son relativas a la raíz del repo. Convenciones del repo que valen para todo archivo nuevo: ESM, imports relativos con extensión `.ts`, `import type` para tipos (`verbatimModuleSyntax`), nada de `enum`, `namespace`, parameter properties, `any` ni `TODO`, sin `console.` en `src/`, solo correos `@empresa.test` y ningún link `http(s)://` salvo `http://127.0.0.1`.

## 1 · Forma de los datos y límites

### 1.1 Dueños del estado
| Estado | Dueño (único) | Escribe | Lee |
|---|---|---|---|
| Mensajes y pedidos del Intake, hechos `intake:<n>` | `Store` de `abrirStore(':memory:')` | `Circuito.recibir`, `Circuito.cargarDemo` | `fichaDe`, `detalleDe`, `misPedidos`, `tablero`, módulos #23 |
| Pedidos del Gestor, hechos `gestor:<n>` | `crearGestorEnMemoria` | `Circuito` (bombeo de Triage, `accion`, `subirVersion`) | `fichaDe`, `tablero`, módulos #23 |
| Versiones y sus bytes | `crearRepositorioEnMemoria` | `Circuito.subirVersion` | `detalleDe` |
| Hechos `permisos:<n>` | `RegistroAccesos` del `Circuito` | manejador de `api-permisos` | auditoría, métricas |
| Bandeja, entradas de auditoría, indicadores | módulos #23 | `sincronizar()` dentro del `Circuito` | `Circuito` |
| Cursor del Intake ya bombeado, mapa `m-<n>`, contador de `idOrigen`, reloj | `Circuito` | `Circuito` | `Circuito` |
| Identidad elegida, última respuesta | `estado` de `src/navegador/app.ts` | navegador | navegador |

`FichaEstado` y `DetallePedido` no se guardan: los calculan `fichaDe` y `detalleDe` en cada lectura.

### 1.2 Límite servidor ↔ módulos: dos formas
- **A (elegida) · `Circuito` como única fachada con estado** (§4.4). `http.ts` solo traduce HTTP ↔ llamadas. El cursor del Triage, el mapa de mensajes, el reloj y la composición de fichas tienen un solo dueño. Quien llama no sabe nada de cursores, Triage ni fuentes de #23.
- **B (descartada) · handlers que cablean los módulos.** Cursor y composición de la ficha repartidos entre handlers; autorización de cada lista repetida en cada ruta.

### 1.3 Límite `api-permisos` ↔ contenido: dos formas
- **C (elegida) · `LecturaContenido` inyectada, leída solo después de autorizar** (§3). Un dueño de la decisión (`api-permisos/`), una regla (`camposVisibles`), el contenido nunca se carga para un 404 y el servidor local no sabe qué rol ve qué.
- **D (descartada) · contenido dentro de `FichaEstado`.** El contenido viajaría por el tablero, «mis pedidos» y `/estado`, y cada uno tendría que filtrarlo.

## 2 · `app/` (contrato y Gestor)

### 2.1 `app/src/contrato/usuarios.ts`
```ts
export const ROLES = ['solicitante', 'legales', 'empleado', 'admin'] as const;
export type Admin = BaseUsuario & { readonly rol: 'admin' };   // de la demo: ve auditoría, métricas y todos los avisos; sobre un pedido es otro empleado
export type Usuario = Solicitante | PersonaLegales | Empleado | Admin;
export function esAdmin(u: Usuario): u is Admin { return u.rol === 'admin'; }
```
`AREAS` no cambia (el admin no tiene área).

### 2.2 `app/src/contrato/permisos.ts`
```ts
import type { NombreCampo } from './vocabulario.ts';
import type { VersionDocumento } from './documentos.ts';

export function rolSobre(u: Usuario, f: FichaEstado): RolSobrePedido {
  if (u.rol === 'admin') return 'otro_empleado';                 // nuevo, primera regla
  if (u.rol === 'legales') return f.responsable === u.id ? 'legales_responsable' : 'legales_otro';
  /* resto igual */
}

export type CampoContenido = Exclude<NombreCampo, 'documento_adjunto' | 'tipo'>;   // contraparte | proposito | objeto_servicio | plazo
export interface AdjuntoVisible { readonly nombre: string; readonly tipoMime: string; readonly bytes: number }   // bytes = tamaño
export interface ContenidoPedido {
  readonly campos: Readonly<Partial<Record<CampoContenido, string>>>;
  readonly versiones: readonly VersionDocumento[];                // metadatos, nunca los bytes del documento
}
export interface DetallePedido { readonly contenido: ContenidoPedido; readonly adjuntos: readonly AdjuntoVisible[] }
export interface LecturaContenido { detalle(pedidoId: string): Promise<DetallePedido | undefined> }   // la implementa #24, la consume #22; no autoriza
```
Actualizar el comentario de reglas de `rolSobre` (regla 0: admin → otro_empleado). `QUE_VE`, `CAMPOS_VISIBLES`, `ROLES_SOBRE_PEDIDO` y `camposVisibles` no cambian. Sin la palabra `boolean` (CA-C5).

### 2.3 `app/src/contrato/ficticios.ts`
Agregar al final de `USUARIOS`: `{ id: 'irene', email: 'irene.blanco@empresa.test', nombre: 'Irene Blanco', rol: 'admin' }`. `FICHAS` y `HECHOS_EJEMPLO` no cambian.

### 2.4 `app/src/gestor/memoria.ts` (nuevo)
Solo importa `../contrato/index.ts` y `node:crypto` (lo exige `app/test/gestor/reglas.test.ts`).
```ts
export interface GestorEnMemoria extends Gestor {
  pedido(id: string): Promise<PedidoGestor | undefined>;
  pedidos(): Promise<readonly PedidoGestor[]>;            // en orden de ingreso
}
export interface OpcionesGestor { readonly ahora?: () => string; readonly usuario?: (id: UsuarioId) => Usuario | undefined }
export function crearGestorEnMemoria(o?: OpcionesGestor): GestorEnMemoria;          // usuario por defecto: usuarioPorId; ahora: () => new Date().toISOString()
export function crearRepositorioEnMemoria(o?: { readonly ahora?: () => string }): RepositorioDocumentos;
```
Gestor:
- `ejecutar(c)`: `d = decidir(pedidos.get(c.pedidoId), c, { ahora: ahora(), usuario })`. Si `d.clase === 'aplicado'`: `pedidos.set(d.pedido.id, d.pedido)` y `hechos.push(Object.freeze({ id: cursor('gestor', hechos.length + 1), ...d.hecho }))`, sin `await` entre decidir y guardar. Devuelve `d` tal cual.
- `cola(ruta)`: pedidos con `estado === ESTADO_DE[ruta]` y `responsable === null`, en orden de ingreso (orden de inserción del `Map`).
- `leerDesde(desde)`: igual que `RegistroAccesos.leerDesde` (`api-permisos/src/registro.ts:29-34`) con origen `gestor`: `null` → todos; `gestor:n` con `n <= hechos.length` → los posteriores; otro → `cursor_invalido`. `cursor` = id del último devuelto, o `desde` si no hay nuevos.
- Los mocks de `gestor.ts` y `documentos.ts` no cambian.

Repositorio:
- `subirVersion({requestId, pedidoId, por, contenido})`: vacío → `{clase:'error', error:'contenido_vacio'}`. Si `requestId` ya se usó **en ese pedido** (clave `pedidoId` + `requestId`, igual que `decidir`; corregido tras el review): mismo sha256 → `{clase:'sin_cambio', motivo:'repetido', version}` con la versión de entonces; si no → `request_id_reusado`. El mismo `requestId` en otro pedido es una subida nueva. Si no: versión `n+1` del pedido con `sha256` (hex de `node:crypto`), `bytes = contenido.length`, `subidoPor = por`, `en = ahora()`, `link = linkInterno(pedidoId, n+1)`; guarda una copia de los bytes.
- `vigente` = última versión o `undefined`; `historial` = copia del array en orden; `contenido(id, v)` = copia de los bytes o `undefined`.
- No autoriza: autoriza quien llama (el `Circuito` después de `decidir`).

## 3 · `api-permisos/`

### 3.1 `api-permisos/src/consulta.ts`
```ts
import type { AdjuntoVisible, ContenidoPedido, DetallePedido, FichaEstado, LecturaContenido, LecturaEstado } from '../../app/src/contrato/index.ts';

export type PedidoVisible = EstadoVisible & { readonly contenido?: ContenidoPedido; readonly adjuntos?: readonly AdjuntoVisible[] };
export type RespuestaPedido = { readonly clase: 'ok'; readonly cuerpo: PedidoVisible } | { readonly clase: 'no_encontrado' };
export interface Dependencias {
  readonly lectura: LecturaEstado;
  readonly registro: Pick<RegistroAccesos, 'registrar'>;
  readonly contenido?: LecturaContenido;     // nuevo, opcional: sin él, el responsable recibe contenido y adjuntos vacíos
  readonly avisar?: (linea: string) => void;
}
export const AVISO_CONTENIDO = 'api-permisos: falló la lectura de contenido';
export async function consultarPedido(pedidoId: string, xUser: string | undefined, deps: Dependencias): Promise<RespuestaPedido>;
```
- Extraer de `consultarEstado` una función privada `autorizar(pedidoId, xUser, deps): Promise<{ ficha: FichaEstado; campos: readonly CampoVisible[] } | undefined>` con exactamente la lógica actual (resolver usuario, leer ficha con `AVISO_LECTURA`, `camposVisibles`, registrar con `AVISO_REGISTRO`). `consultarEstado` queda con el mismo comportamiento (no cambia ningún test de `consulta.test.ts`).
- `consultarPedido`: `autorizar`; si `undefined` → `no_encontrado`. Arma la base igual que `consultarEstado`. Si los campos no incluyen `contenido` ni `adjuntos` → devuelve la base. Si no: `detalle = deps.contenido === undefined ? VACIO : (await deps.contenido.detalle(id)) ?? VACIO`, con `VACIO = { contenido: { campos: {}, versiones: [] }, adjuntos: [] }`; si `detalle()` rechaza → `avisar(AVISO_CONTENIDO)` y `no_encontrado`.
- Copia campo por campo, nunca con spread del objeto recibido:
  - `contenido` (si está en campos): `{ campos, versiones }`, con `campos` solo para las claves `contraparte, proposito, objeto_servicio, plazo` cuyo valor sea `string`, y cada versión como `{ pedidoId, version, sha256, bytes, subidoPor, en, link }`.
  - `adjuntos` (si está en campos): cada uno como `{ nombre, tipoMime, bytes }`.
- Orden de claves del cuerpo: `id, estado, responsable, falta, contenido, adjuntos`.
- Se registra un solo hecho por consulta (el de `autorizar`). `HechoPermisos` no cambia.

### 3.2 `api-permisos/src/http.ts`
```ts
export const RUTA_PEDIDO = /^\/pedidos\/(P-\d{4,})$/;
```
`responder`: si el método no es `GET` → 404. Si la ruta cumple `RUTA_ESTADO` → `consultarEstado` (igual que hoy). Si cumple `RUTA_PEDIDO` → `consultarPedido`. Si no → 404 sin hecho. Mismas cabeceras y mismo `noEncontrado`. `crearManejador(deps)` y `escuchar(deps, puerto)` no cambian de firma. `main.ts` no cambia (sin `contenido`).

### 3.3 Respuestas de `GET /pedidos/{id}`
| Usuario | Pedido | Rol | Status | Claves exactas |
|---|---|---|---|---|
| responsable | el suyo | legales_responsable | 200 | `adjuntos, contenido, estado, falta, id, responsable` |
| solicitante | el suyo | solicitante | 200 | `estado, falta, id, responsable` |
| otra de Legales | cualquiera | legales_otro | 200 | `estado, falta, id, responsable` |
| otro empleado, admin, desconocido, sin `X-User` | cualquiera | otro_empleado | 404 | `error` |
| cualquiera | inexistente | — | 404 | `error` |

## 4 · `front/` (paquete nuevo)

### 4.1 Archivos
```
front/
  package.json  package-lock.json  tsconfig.json  .gitignore  playwright.config.ts  README.md
  publico/index.html  publico/estilos.css
  src/servidor/main.ts       arranque: PUERTO, línea de inicio
  src/servidor/http.ts       iniciar(), rutas, cuerpo JSON, 404 único
  src/servidor/circuito.ts   crearCircuito(): estado, enSerie, bombeo, módulos #23
  src/servidor/ficha.ts      fichaDe, detalleDe (únicos que leen campos y adjuntos del Intake)
  src/servidor/demo.ts       listarDemo, leerArchivoDemo
  src/servidor/estaticos.ts  servirEstatico(): publico/ y src/navegador/ sin tipos
  src/servidor/reloj.ts      crearReloj(): ISO estrictamente creciente
  src/navegador/app.ts  api.ts  dom.ts  textos.ts  simulador.ts  pedidos.ts  legales.ts  transversales.ts
  test/ayudas.ts  test/*.test.ts      node --test
  e2e/ayudas.ts  e2e/circuito.spec.ts  e2e/diseno.spec.ts      Playwright
```

### 4.2 `package.json`, `tsconfig.json`, `.gitignore`
```json
{
  "name": "front",
  "private": true,
  "type": "module",
  "engines": { "node": ">=26" },
  "scripts": {
    "start": "node src/servidor/main.ts",
    "typecheck": "tsc --noEmit",
    "test": "node --test 'test/**/*.test.ts' && playwright test",
    "test:unit": "node --test 'test/**/*.test.ts'",
    "test:e2e": "playwright test"
  },
  "devDependencies": { "typescript": "7.0.2", "@types/node": "26.6.11", "@playwright/test": "1.64.1" }
}
```
`package-lock.json` se genera con `npm install` la primera vez (perfil). `tsconfig.json`: las mismas `compilerOptions` que `app/tsconfig.json` más `"lib": ["esnext", "dom", "dom.iterable"]`, e `"include": ["src", "test", "e2e", "playwright.config.ts"]`. `.gitignore`: `node_modules/`, `test-results/`, `playwright-report/`.

### 4.3 Cómo se arma el proceso
```
main.ts
  └─ lee PUERTO (por defecto 8024; /^\d{1,5}$/ y <= 65535; si no: stderr «front: PUERTO inválido», exitCode 1)
  └─ iniciar({ puerto })                                         (http.ts)
       └─ crearCircuito({ reloj: crearReloj(), bandejaDemo: <repo>/intake/fixtures/bandeja-demo })
       │    ├─ store    = abrirStore(':memory:')                       intake/src/store.ts
       │    ├─ gestor   = crearGestorEnMemoria({ ahora: reloj })        app/src/gestor/memoria.ts
       │    ├─ repo     = crearRepositorioEnMemoria({ ahora: reloj })
       │    ├─ registro = new RegistroAccesos(reloj)                   api-permisos/src/registro.ts
       │    ├─ notificaciones = crearNotificaciones({ intake: store, gestor })
       │    ├─ auditoria = crearAuditoria({ intake: store, gestor, permisos: registro })
       │    ├─ metricas  = crearMetricas({ intake: store, gestor, permisos: registro })
       │    └─ permisos = { lectura: { ficha }, contenido: { detalle }, registro, avisar }   (ficha/detalle pasan por enSerie)
       ├─ manejadorPermisos = crearManejador(circuito.permisos)          api-permisos/src/http.ts
       └─ createServer(rutas).listen(puerto, '127.0.0.1')
  └─ stdout «front escuchando en http://127.0.0.1:<puerto>»; si listen falla: stderr «front: no se pudo escuchar en el puerto <p>», exitCode 1
```
La ruta de la bandeja se resuelve con `new URL('../../../intake/fixtures/bandeja-demo', import.meta.url)`. `iniciar` acepta opciones para tests:
```ts
export interface OpcionesServidor { readonly puerto: number; readonly reloj?: () => string; readonly bandejaDemo?: string; readonly avisar?: (linea: string) => void }
export interface Servidor { readonly puerto: number; cerrar(): Promise<void> }
export function iniciar(o: OpcionesServidor): Promise<Servidor>;
```
El único `.listen(` de `src/servidor` está en `http.ts` y usa `'127.0.0.1'`.

### 4.4 `Circuito` (`src/servidor/circuito.ts`)
```ts
import type { Dependencias } from '../../../api-permisos/src/consulta.ts';

export type CanalSimulado = 'correo' | 'chat';
export interface MensajeSimulado { readonly canal: CanalSimulado; readonly asunto?: string; readonly cuerpo: string; readonly respondeA?: string }
export type ResultadoEnvio =
  | { readonly clase: 'procesado'; readonly pedidoId: string; readonly mensaje: string }
  | { readonly clase: 'no_encontrado' }
  | { readonly clase: 'error'; readonly error: 'cuerpo_vacio' };
export interface Enviado { readonly mensaje: string; readonly canal: CanalSimulado; readonly pedidoId: string; readonly en: string }
export interface ArchivoDemo { readonly archivo: string; readonly canal: CanalSimulado }
export type ResultadoDemo =
  | { readonly clase: 'ok'; readonly procesados: number; readonly repetidos: number; readonly errores: number }
  | { readonly clase: 'no_encontrado' };
export type AccionLegales = 'tomar' | 'escalar' | 'marcar_listo' | 'completar';
export interface PedidoAccion { readonly requestId: string; readonly tipo: AccionLegales; readonly pedidoId: string }
export interface PedidoVersion { readonly requestId: string; readonly pedidoId: string; readonly contenido: Uint8Array }
export type ResultadoAccion =
  | { readonly clase: 'aplicado'; readonly version?: number }
  | { readonly clase: 'sin_cambio' }
  | ({ readonly clase: 'error' } & ErrorGestor)
  | { readonly clase: 'error'; readonly error: 'contenido_vacio' | 'muy_grande' }
  | { readonly clase: 'no_encontrado' };
export interface FilaPedido {
  readonly id: string; readonly tipo: TipoPedido;
  readonly estado?: EstadoPedido; readonly responsable?: UsuarioId | null; readonly falta?: readonly Faltante[];   // según camposVisibles, nunca contenido
}
export interface Tablero { readonly incompletos: readonly FilaPedido[]; readonly colas: Readonly<Record<Ruta, readonly FilaPedido[]>>; readonly mios: readonly FilaPedido[] }

export interface Circuito {
  readonly permisos: Dependencias;
  recibir(por: Usuario, m: MensajeSimulado): Promise<ResultadoEnvio>;
  enviados(por: Usuario): Promise<readonly Enviado[]>;
  archivosDemo(): Promise<readonly ArchivoDemo[]>;
  cargarDemo(archivo?: string): Promise<ResultadoDemo>;
  accion(por: Usuario, p: PedidoAccion): Promise<ResultadoAccion>;
  subirVersion(por: Usuario, p: PedidoVersion): Promise<ResultadoAccion>;
  misPedidos(u: Usuario): Promise<readonly string[]>;
  tablero(u: Usuario): Promise<Tablero | undefined>;
  notificaciones(u: Usuario): Promise<readonly Notificacion[]>;
  auditoria(u: Usuario, pedidoId?: string): Promise<readonly EntradaAuditoria[] | undefined>;
  metricas(u: Usuario): Promise<Indicadores | undefined>;
}
export interface OpcionesCircuito { readonly reloj?: () => string; readonly bandejaDemo: string; readonly avisar?: (linea: string) => void }
export function crearCircuito(o: OpcionesCircuito): Circuito;
export const TOPE_VERSION = 1024 * 1024;   // bytes decodificados
```
Reglas:
- **`enSerie`**: una cadena de promesas; cada método público y cada `permisos.lectura.ficha` / `permisos.contenido.detalle` corre después del anterior. Un rechazo no corta la cadena.
- **Bombeo** (después de cada `procesarNuevos`): `leerDesde(cursorIntake)`; por cada hecho, `for (const c of comandosDeTriage(h)) await gestor.ejecutar(c)`; después `cursorIntake = l.cursor`. `cursor_invalido` → lanza (error interno).
- **`recibir(por, m)`**: `por.rol === 'admin'` → `no_encontrado`. `m.cuerpo.trim() === ''` → `cuerpo_vacio`. `respondeA` definido y (no está en el mapa o su `remitente !== por.email`) → `no_encontrado`. Si no: `n = ++contador`; `idOrigen = canal === 'correo' ? 'sim-' + n + '@empresa.test' : 'chat:sim-' + n`; `MensajeEntrante { canal, idOrigen, hiloOrigen: respondeA ? [mapa[respondeA].idOrigen] : [], remitente: por.email.toLowerCase(), recibidoEn: reloj(), asunto (solo correo y si no está vacío), cuerpo, adjuntos: [] }`; `procesarNuevos({ mensajes: [m] })`; bombeo; registra `m-<k>` → `{ idOrigen, remitente, canal, pedidoId, en }` y devuelve `{ clase: 'procesado', pedidoId, mensaje: 'm-<k>' }`.
- **`enviados(por)`**: entradas del mapa con `remitente === por.email.toLowerCase()`, en orden de `k`, como `Enviado`.
- **`archivosDemo()`**: `listarDemo(bandejaDemo)`.
- **`cargarDemo(archivo?)`**: sin `archivo` → `leerBandeja(bandejaDemo)` y `procesarNuevos({ mensajes, errores })`. Con `archivo` → si no está exactamente en `listarDemo` → `no_encontrado`; si no, `leerArchivoDemo`. Conteos: `procesados` = resultados `procesado`, `repetidos` = `ya_procesado`, `errores` = errores de lectura. Por cada `procesado` se registra un `m-<k>` con el remitente del mensaje. Después, bombeo.
- **`accion(por, p)`**: `!esDeLegales(por)` → `no_encontrado`. Si no: `gestor.ejecutar({ requestId: p.requestId, pedidoId: p.pedidoId, tipo: p.tipo, por: por.id })`; `aplicado` → `{clase:'aplicado'}`, `sin_cambio` → `{clase:'sin_cambio'}`, error → `{clase:'error', ...error}`.
- **`subirVersion(por, p)`**: `!esDeLegales(por)` → `no_encontrado`; `contenido.length === 0` → `contenido_vacio`; `> TOPE_VERSION` → `muy_grande`; `ejecutar({ tipo: 'subir_version', requestId, pedidoId, por: por.id, sha256, bytes })`; solo si `aplicado` → `repo.subirVersion({ requestId, pedidoId, por: por.id, contenido })` y devuelve `{ clase: 'aplicado', version: r.version.version }`.
- **`misPedidos(u)`**: IDs de `store.leerResultado().pedidos` con `rolSobre(u, fichaDe(i, await gestor.pedido(i.id))) === 'solicitante'`, ordenados.
- **`tablero(u)`**: `!esDeLegales(u)` → `undefined`. `fila(f, tipo) = { id, tipo, ...(c.includes('estado') ? { estado } : {}), ...responsable, ...falta }` con `c = camposVisibles(u, f)`; nunca agrega `contenido` ni `adjuntos`. `incompletos` = pedidos del Intake con `estado === 'incompleto'` y sin pedido en el Gestor; `colas[r]` = `gestor.cola(r)`; `mios` = `gestor.pedidos()` con responsable `u.id` (incluye listos y completados).
- **`notificaciones(u)`**: `await notificaciones.sincronizar()`; admin → `bandeja()`; resto → `bandeja().filter((n) => n.para === u.email.toLowerCase())`.
- **`auditoria(u, pedidoId?)`** y **`metricas(u)`**: `!esAdmin(u)` → `undefined`; si no, `sincronizar()` y `entradas(pedidoId === undefined ? undefined : { pedidoId })` / `calcular()`.
- **`permisos.lectura.ficha(id)`**: pedido del Intake con ese id → `fichaDe(i, await gestor.pedido(id))`; si no, `undefined`. **`permisos.contenido.detalle(id)`**: `detalleDe(i, await repo.historial(id))` o `undefined`.

### 4.5 `src/servidor/ficha.ts`
```ts
import type { Pedido as PedidoIntake } from '../../../intake/src/tipos.ts';
export function fichaDe(i: PedidoIntake, g: PedidoGestor | undefined): FichaEstado {
  if (g === undefined) return { id: i.id, estado: i.estado, responsable: null, falta: i.faltantes, solicitantes: i.solicitantes };
  return { id: i.id, estado: g.estado, responsable: 'responsable' in g ? g.responsable : null, falta: g.falta, solicitantes: i.solicitantes };
}
export function detalleDe(i: PedidoIntake, versiones: readonly VersionDocumento[]): DetallePedido {
  return { contenido: { campos: { ...i.campos }, versiones }, adjuntos: i.adjuntos.map(({ nombre, tipoMime, bytes }) => ({ nombre, tipoMime, bytes })) };
}
```
Son los únicos lugares de `src/servidor` que leen `.campos` o `.adjuntos` de un pedido del Intake (lo chequea `test/reglas.test.ts`).

### 4.6 `src/servidor/demo.ts`
```ts
export function listarDemo(ruta: string): Promise<readonly ArchivoDemo[]>;    // correo/*.eml y chat/*.json, solo archivos regulares (lstat), ordenados: correo primero
export function leerArchivoDemo(ruta: string, archivo: string): Promise<{ mensajes: MensajeEntrante[]; errores: ErrorLectura[] }>;
```
`leerArchivoDemo` solo recibe un `archivo` que ya está en `listarDemo`. Correo: `leerCorreo(nombre, await readFile(...))`. Chat: `leerChat(nombre, json, directorio)`, con `directorio` leído de `directorio.json` igual que `intake/src/bandeja.ts:41-53` (objeto sin prototipo, emails en minúsculas). Un `ErrorDeLectura` va a `errores` como `{ archivo, motivo }`. No se cambia nada en `intake/`.

### 4.7 `src/servidor/estaticos.ts`
- `GET /` → `publico/index.html` (`text/html; charset=utf-8`). `GET /estilos.css` → `publico/estilos.css` (`text/css; charset=utf-8`).
- `GET /navegador/<nombre>` con `<nombre>` que cumple `^[a-z]+\.ts$` y existe en `src/navegador/` → `stripTypeScriptTypes(texto)` de `node:module`, `text/javascript; charset=utf-8`.
- Cualquier otra ruta estática → 404 único. Nunca sirve `src/servidor/` ni rutas con `..`, `%` o `/` extra.
- Cabeceras de lo estático: `cache-control: no-store`, `x-content-type-options: nosniff`, `content-security-policy: default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`.

### 4.8 Rutas HTTP (`src/servidor/http.ts`)
Respuestas JSON con las cabeceras de #22 (`content-type: application/json; charset=utf-8`, `content-length`, `cache-control: no-store`). «404 único» = cuerpo `{"error":"no encontrado"}`, el mismo para toda denegación. Cuerpo de request: JSON; más de 16 KiB (1,5 MiB en `/api/legales/versiones`) → 413 `{"clase":"error","error":"muy_grande"}` sin parsear; JSON inválido o con tipos incorrectos → 400 `{"clase":"error","error":"json_invalido"}`. Error inesperado → 500 `{"error":"error interno"}` y stderr `front: error inesperado` (sin datos). `X-User`: string exacto de `usuarioPorId`; si no, 404 único (salvo `/api/usuarios`, estáticos y `/pedidos/…`, que resuelve `api-permisos`).

| Método y ruta | Request | Respuestas |
|---|---|---|
| `GET /api/usuarios` | — | 200 `[{id, nombre, rol, tarea?}]` (`tarea` solo en Legales; nunca `email`) |
| `POST /api/simulador/mensajes` | `{canal: 'correo'\|'chat', asunto?: string ≤ 200, cuerpo: string, respondeA?: string}` | 200 `{pedidoId, mensaje}` · 400 `cuerpo_vacio` / `canal_invalido` / `json_invalido` · 413 · 404 único (identidad, admin, `respondeA` ajeno o inexistente) |
| `GET /api/simulador/enviados` | — | 200 `[{mensaje, canal, pedidoId, en}]` |
| `GET /api/simulador/demo` | — | 200 `[{archivo, canal}]` |
| `POST /api/simulador/demo` | `{archivo?: string}` | 200 `{procesados, repetidos, errores}` · 404 único (archivo fuera de la lista) · 400 |
| `GET /pedidos/{id}/estado` | — | `api-permisos` (§3) |
| `GET /pedidos/{id}` | — | `api-permisos` (§3) |
| `GET /api/mis-pedidos` | — | 200 `["P-0001", …]` |
| `GET /api/legales/tablero` | — | 200 `{incompletos, colas: {plantilla, redaccion, revision_especializada}, mios}` con filas `{id, tipo, estado, responsable, falta}` · 404 único (no Legales) |
| `POST /api/legales/acciones` | `{requestId: string 1..100, tipo: AccionLegales, pedidoId: /^P-\d{4,}$/}` | 200 `{clase: 'aplicado'\|'sin_cambio'}` · 409 `{clase: 'error', error, …detalle de ErrorGestor}` · 400 · 404 único (no Legales) |
| `POST /api/legales/versiones` | `{requestId, pedidoId, contenidoBase64: string}` | 200 `{clase: 'aplicado', version}` o `{clase: 'sin_cambio'}` · 400 `contenido_vacio` / `json_invalido` (base64 inválido) · 413 `muy_grande` · 409 error de `decidir` · 404 único (no Legales) |
| `GET /api/notificaciones` | — | 200 `Notificacion[]` (claves de #23) |
| `GET /api/auditoria[?pedidoId=P-…]` | — | 200 `EntradaAuditoria[]` · 404 único (no admin) |
| `GET /api/metricas` | — | 200 `Indicadores` · 404 único (no admin) |
| otra ruta o método | — | 404 único |

`/pedidos/…` se delega a `manejadorPermisos(req, res)` sin tocar request ni respuesta.

### 4.9 Navegador (`src/navegador/`)
- Solo `import type` de fuera de la carpeta; imports de valor solo `./<nombre>.ts`. No usa `camposVisibles`, `QUE_VE`, `rolSobre`, `decidir`, `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write` ni `eval`. Todo texto va por `textContent` (helper `el()` de `dom.ts`).
- `api.ts`: `pedir(metodo, ruta, cuerpo?)` con `fetch`, cabecera `X-User` del estado y `content-type: application/json`; devuelve `{status, cuerpo}`; un error de red da `{status: 0}` y la vista muestra «No se pudo conectar con el servidor».
- `app.ts`: `estado = { usuario: string | null, usuarios: UsuarioPublico[], vista }`, selector, navegación y render. Las pestañas visibles dependen del `rol` de `/api/usuarios` (comodidad, D18): Simulador, Mis pedidos y Avisos para todos; Legales para `legales`; Auditoría y Métricas para `admin`.
- `requestId` = `crypto.randomUUID()` por clic; el botón queda `disabled` hasta la respuesta.
- `legales.ts`: el detalle llama a `GET /pedidos/{id}` y dibuja las secciones `contenido` (campos y versiones) y `adjuntos` solo si la respuesta tiene esas claves.
- `pedidos.ts`: «Mis pedidos» pide `/api/mis-pedidos` y, por cada ID, `GET /pedidos/{id}/estado`. «Buscar por ID» usa `/estado`; 404 → «No encontrado».
- `textos.ts`: etiquetas de estados y mensajes de error: `otra_tarea` «Es de otra tarea», `ya_tomado` «Ya lo tomó <nombre>», `no_es_responsable` «Solo puede hacerlo quien lo tomó», `transicion_invalida` «No se puede en este estado», `faltan_datos` «Faltan datos», `request_id_reusado` «Pedido repetido con otros datos», `pedido_inexistente` «No encontrado», `contenido_vacio` «El archivo está vacío», `muy_grande` «El archivo supera 1 MB», `cuerpo_vacio` «El mensaje está vacío», 404 «No encontrado».
- `publico/index.html`: `<script type="module" src="/navegador/app.ts">`, `<link rel="stylesheet" href="/estilos.css">`, `lang="es"`, `meta viewport`. `estilos.css`: variables de la guía visual (03, D17) y el corte a dos columnas en `min-width: 720px`.

**Contrato de selectores para el E2E** (`data-testid`, estable; T10 depende solo de esta tabla):

| Pantalla | `data-testid` |
|---|---|
| Global | `identidad` (select, `value` = id), `nav-simulador`, `nav-mis-pedidos`, `nav-legales`, `nav-avisos`, `nav-auditoria`, `nav-metricas`, `mensaje-global` (`aria-live="polite"`) |
| Simulador | `sim-canal` (select `correo`/`chat`), `sim-asunto`, `sim-cuerpo`, `sim-responde-a` (select, `value` = `m-<n>`, vacío = nuevo), `sim-enviar`, `sim-resultado` (texto «Pedido P-NNNN»), `sim-enviados` con filas `enviado`; `demo-archivo` (select), `demo-enviar`, `demo-cargar-todo`, `demo-resultado` |
| Mis pedidos | `mis-pedidos` con tarjetas `pedido-<ID>`; dentro, `[data-campo="estado"]`, `[data-campo="responsable"]`, `[data-campo="falta"]`; `mis-pedidos-vacio`; `buscar-id`, `buscar-enviar`, `buscar-resultado` |
| Legales | `legales-incompletos`, `cola-plantilla`, `cola-redaccion`, `cola-revision_especializada`, `legales-mios`; filas `fila-<ID>` con botones `[data-accion="ver|tomar|escalar|marcar_listo|completar|subir"]` e `input[type=file][data-testid="archivo-<ID>"]`; `legales-abrir-id`, `legales-abrir`; `detalle` con `[data-campo="estado|responsable|falta|contenido|versiones|adjuntos"]`; `vacio-<seccion>` |
| Avisos | `avisos` con filas `aviso` (`[data-campo="motivo|pedido|estado|faltan|para"]`, `para` solo si viene), `avisos-vacio` |
| Auditoría | `auditoria-filtro`, `auditoria-aplicar`, `auditoria` con filas `entrada` (`[data-campo="origen|accion|quien|pedido|en"]`) |
| Métricas | `metricas` con filas `[data-indicador="<nombre del indicador>"]` |

### 4.10 Playwright (`playwright.config.ts`)
```ts
export default defineConfig({
  testDir: 'e2e', workers: 1, fullyParallel: false, retries: 0, reporter: 'list',
  use: { trace: 'off' },
  webServer: [
    { command: 'node src/servidor/main.ts', env: { PUERTO: '8124' }, url: 'http://127.0.0.1:8124/', reuseExistingServer: false },
    { command: 'node src/servidor/main.ts', env: { PUERTO: '8125' }, url: 'http://127.0.0.1:8125/', reuseExistingServer: false },
  ],
  projects: [
    { name: 'telefono', use: { baseURL: 'http://127.0.0.1:8124', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
    { name: 'escritorio', use: { baseURL: 'http://127.0.0.1:8125', viewport: { width: 1280, height: 800 } } },
  ],
});
```
Cada ancho tiene su servidor (estado vacío propio). Los specs usan `test.describe.configure({ mode: 'serial' })` y nunca fijan IDs: los leen de `sim-resultado`. No se usa `connectOverCDP` ni ningún navegador personal: solo el Chromium de Playwright.

## 5 · Seguridad y privacidad
- **Identidad falsificable**: `X-User` se puede inventar, por eso el servidor escucha solo en `127.0.0.1`, sin CORS, y toda decisión usa la identidad resuelta en el servidor, nunca un campo del body (`por` sale de `X-User`).
- **Permisos de lectura de un pedido**: solo `api-permisos/` (`camposVisibles`). El servidor local no tiene ninguna ruta que devuelva contenido.
- **Permisos de escritura**: `decidir`, con 404 previo para quien no es de Legales (sin oráculo de existencia).
- **Listas**: `camposVisibles` por fila, sin contenido; tablero solo Legales; auditoría y métricas solo admin; avisos por email salvo admin.
- **Fusión entre solicitantes**: `respondeA` solo sobre mensajes propios (D11); ID en el texto ya exige ser solicitante (Intake); similitud documentada y fijada (D21).
- **Contenido fuera de logs**: stdout solo la línea de arranque; stderr solo líneas fijas (`front: …`, `api-permisos: …`) y el `ExperimentalWarning` de Node. Ningún `console.` en `src/`.
- **XSS**: el navegador solo usa `textContent` y la CSP de §4.7 bloquea scripts en línea.
- **Archivos**: la demo solo acepta nombres de su lista; los estáticos solo `^[a-z]+\.ts$` dentro de `src/navegador/`.
- **Tamaños**: 16 KiB por request JSON, 1,5 MiB en versiones, 1 MiB por archivo decodificado.
- **Datos**: solo ficticios `@empresa.test`; ningún recurso externo (sin CDN ni fuentes web); el único download posible es `npx playwright install chromium`, sin datos de pedidos.

## 6 · Migraciones, compatibilidad y rollback
- Sin migraciones ni datos persistentes: todo vive en memoria por proceso.
- `Usuario` suma una variante: no hay `switch` exhaustivo sobre `rol` en `app/src`, `intake/src` ni `api-permisos/src` (grep de `.rol` en la discusión: solo `permisos.ts` y `esDeLegales`). `decidir` responde `no_es_de_legales` al admin sin cambios.
- `Dependencias.contenido` es opcional: `api-permisos/src/main.ts` y los tests actuales siguen compilando y pasando. `consultarEstado` no cambia de comportamiento.
- `GET /pedidos/{id}` era 404 y pasa a responder: el único consumidor que lo asumía es el test CA-P10, que se actualiza.
- Rollback: revertir la PR. No queda estado que limpiar.

## 7 · Cambios de documentación
- **`README.md` raíz**: cambia la línea de estado (ya no «El código de las piezas todavía no está»), suma `## Cómo levantarlo` (los cuatro `npm ci`, `cd front && npm start`, `http://127.0.0.1:8024`, nota de Playwright) y `## Cómo recorrer el flujo` (Laura manda `T-INC` y `T-RESP`, Julia y Carla toman, Carla sube, marca listo y completa, Pablo abre por ID, Laura ve el estado, Beto busca el ID, Irene mira auditoría, métricas y avisos, Diego manda `T-DUP-1` y `T-DUP-2`). Tabla de piezas: Intake «Hecho: `cd intake && npm start`»; Triage queda «Mock sin estado en …»; Gestor «En memoria en [app/src/gestor/](app/src/gestor/) (`crearGestorEnMemoria`, #24); mocks sin estado de #21 para tests»; API de permisos «… hecha: `cd api-permisos && npm start`» (sin «pendiente»), y menciona `GET /pedidos/{id}`; nueva fila `| Front y servidor local | … | Hecho: \`cd front && npm start\` ([\`front/\`](front/)) |`. Estructura: `src/gestor/` dice «en memoria con decidir (#24) y mocks sin estado (#21)», `front/` dice «front y servidor local que conecta los módulos (#24)». «Próximos pasos» sin los puntos ya hechos.
- **`front/README.md`** (nuevo): comandos (`npm ci`, `npm start`, `npm run typecheck`, `npm test`, `npm run test:unit`, `npm run test:e2e`), `PUERTO` y `8024`, `@playwright/test` `1.64.1` y `npx playwright install chromium`, rutas HTTP (§4.8), qué ve cada rol (incluido el admin), la guía visual (D17), el límite del Intake con respuestas de la demo mandadas antes que su original, y que todo vive en memoria.
- **`app/README.md`**: en contrato, roles con `admin` y `LecturaContenido`/`DetallePedido`; en Gestor, `crearGestorEnMemoria` y `crearRepositorioEnMemoria` (con `decidir`, en memoria) y que `crearGestor`/`crearRepositorioMock` siguen como mocks sin estado para tests. Sin la frase «queda pendiente». Mantener todas las cadenas de CA-C3 (`app/test/contrato/paquete.test.ts`) y de CA-N24.
- **`api-permisos/README.md`**: sección de `GET /pedidos/{id}` con ejemplo `curl -i -H 'X-User: carla' http://127.0.0.1:8022/pedidos/P-0004`, tabla de claves por rol (filas `| \`carla\` | \`P-0004\` | legales_responsable | 200 | \`adjuntos, contenido, estado, falta, id, responsable\` |`, etc.), reemplaza «No se sirven contenido ni adjuntos, ni siquiera al responsable» por «`GET /pedidos/{id}/estado` nunca sirve contenido ni adjuntos» y «Solo el responsable recibe `contenido` y `adjuntos`, por `GET /pedidos/{id}`», y agrega «Nunca se sirven los bytes del documento».
- **`docs/decisiones.md`**: un punto en «Decisiones principales»: «**Admin de la demo.** Ve la auditoría, las métricas y todos los avisos. Sobre un pedido es otro empleado: 404 y nunca contenido.» «Dentro de la v1»: «API de permisos (lectura de estado y, para quien tomó el pedido, de su contenido)». La tabla «Qué ve cada uno» no cambia (4 filas, CA-C27).
- **`docs/issue-workflow.md`, «Perfil rstack»** (sin `|` dentro de las celdas, dos columnas):
  - `preparar`: agrega `y \`cd front && npm ci\` (el E2E usa el Chromium de \`@playwright/test\` 1.64.1; si falta, \`cd front && npx playwright install chromium\`)`.
  - `verificar`: agrega `y \`cd front && npm run typecheck && npm test\` (incluye el E2E en navegador)`; «de punta a punta» queda `\`cd intake && npm start\` y el E2E de \`front\``.
  - `probar la PR`: agrega `y \`(cd front && npm ci && npm test)\``.
  - Los comandos actuales quedan textuales (los leen CA-C2 y CA-P2).

## 8 · Tests

### 8.1 Tests existentes que hay que actualizar
| Archivo | Test | Por qué | Cambio |
|---|---|---|---|
| `app/test/contrato/tipos.test.ts` | CA-C6 (línea 24) | `'admin'` pasa a ser un `Rol` válido y el `@ts-expect-error` rompe el typecheck | usar `'superusuario'`; sumar un `Usuario` admin válido |
| `app/test/contrato/ficticios.test.ts` | CA-C9 | `USUARIOS` pasa de 10 a 11 | 11 ids y emails únicos y 1 admin `irene` |
| `app/test/contrato/gestor.test.ts` | CA-C25 | cuenta usuarios × casos | `7 * 8 * 12 * 2` |
| `app/test/gestor/docs.test.ts` | CA-T31 (las dos) | lee README raíz y `app/README.md` | Triage sigue «Mock sin estado en»; Gestor «En memoria en»; cadenas de `app/README.md`: sacar `queda pendiente`, sumar `crearGestorEnMemoria`, `crearRepositorioEnMemoria` |
| `api-permisos/test/http.e2e.test.ts` | CA-P10 | `/pedidos/P-0003` deja de ser 404 | reemplazar por `/pedidos/P-0003/` y `/pedidos/P-0003/contenido`; sumar `POST`, `PUT`, `DELETE` y `HEAD` sobre `/pedidos/P-0003` |
| `api-permisos/test/docs.test.ts` | CA-P3 | lee la frase «No se sirven contenido ni adjuntos, ni siquiera al responsable» | exigir las frases nuevas (§7) y las filas de `GET /pedidos/{id}` |

### 8.2 Tests que leen docs o claves exactas y tienen que seguir pasando sin cambios
`app/test/contrato/docs.test.ts` (CA-C2, CA-C3), `app/test/contrato/paquete.test.ts` (CA-C3), `app/test/contrato/permisos.test.ts` (CA-C27, tabla de 4 filas), `app/test/modulos/docs.test.ts` (CA-N24), `app/test/modulos/privacidad.test.ts` (CA-N25: emails de `USUARIOS`), `app/test/gestor/privacidad.test.ts`, `app/test/gestor/reglas.test.ts` (imports de `memoria.ts`), `app/test/contrato/reglas.test.ts` (CA-C4/C5), `api-permisos/test/consulta.test.ts`, `api-permisos/test/privacidad.test.ts` (CA-P9, CA-P17), `api-permisos/test/paquete.test.ts` (CA-P21: `consulta.ts` solo importa el index del contrato), `intake/test/docs.test.ts`.

### 8.3 Cómo se prueban los riesgos altos
- **Permisos** (`api-permisos/`): `api-permisos/test/pedido.test.ts` (unitario de `consultarPedido`: claves exactas por los 5 roles más desconocido e inexistente, espía que cuenta llamadas a `detalle` y exige 0 para quien no ve contenido, un hecho por consulta, fallo de `detalle` → 404 y aviso fijo, sin fuente → contenido vacío). `http.e2e.test.ts`: la tabla de §3.3 por HTTP y el 404 idéntico a `P-9999`. `front/test/legales.test.ts` y `front/test/transversales.test.ts`: cada ruta como cada rol (404 de tablero, acciones, versiones, auditoría y métricas).
- **Privacidad del contenido** (eventos, avisos, logs): `api-permisos/test/privacidad.test.ts` suma un `LecturaContenido` trampa (claves extra `texto`, `cuerpo`, `datos`, versiones con `contenido`) y verifica que solo salen las claves de §3.1, y que `/estado` no trae contenido aunque haya fuente. `front/test/privacidad.test.ts`: flujo con trampas en asunto y cuerpo, recorre todas las rutas como las 11 identidades y verifica claves exactas por ruta, ninguna clave de `CLAVES_CONTENIDO` salvo el detalle del responsable, ningún texto trampa y emails solo en `para`. `front/test/logs.test.ts`: lanza `node src/servidor/main.ts` como proceso hijo, corre el flujo por HTTP con trampas y verifica que stdout y stderr solo tienen líneas permitidas. `app/test/gestor/memoria.test.ts`: claves exactas de los hechos del Gestor en memoria, sin `CLAVES_CONTENIDO`.
- **Fusión entre solicitantes**: `front/test/fusion.test.ts`: (a) Beto menciona el ID de Laura → pedido nuevo de Beto, solicitantes de Laura iguales, 404 para Beto; (b) `respondeA` ajeno e inexistente → 404 idéntico, `procesarNuevos` no se llamó (conteo de pedidos y hechos igual) y solicitantes iguales; (c) Ana con `T-DUP-1` → mismo pedido que Diego, `solicitantes` = Diego y Ana, Ana ve 4 claves en `/estado` y en `/pedidos/{id}`, Sofía 404; (d) duplicado del mismo solicitante → un ID y una fila en `misPedidos`.

### 8.4 Tabla CA → test
| CA | Test (archivo) | Tipo |
|---|---|---|
| CA-F1 | `front/test/arranque.test.ts` | unit (proceso hijo + HTTP) |
| CA-F2 | `front/test/arranque.test.ts` | unit (proceso hijo, reinicio, sin `*.sqlite`/`*.db` nuevos en el repo) |
| CA-F3 | `front/test/paquete.test.ts` | unit |
| CA-F4 | `front/test/http.test.ts` · `front/e2e/circuito.spec.ts` | unit HTTP · E2E |
| CA-F5 | `app/test/contrato/ficticios.test.ts` · `permisos.test.ts` · `gestor.test.ts` · `tipos.test.ts` | unit |
| CA-F6 | `front/test/simulador.test.ts` · `front/e2e/circuito.spec.ts` | unit HTTP · E2E |
| CA-F7 | `front/test/simulador.test.ts` | unit HTTP |
| CA-F8 | `front/test/simulador.test.ts` · `front/test/fusion.test.ts` | unit HTTP |
| CA-F9 | `front/test/demo.test.ts` | unit HTTP |
| CA-F10 | `front/test/demo.test.ts` | unit HTTP |
| CA-F11 | `front/test/circuito.test.ts` · `front/test/transversales.test.ts` (aviso) · `front/e2e/circuito.spec.ts` | unit HTTP · E2E |
| CA-F12 | `front/test/circuito.test.ts` · `front/test/legales.test.ts` (cola) · `front/e2e/circuito.spec.ts` | unit HTTP · E2E |
| CA-F13 | `front/test/legales.test.ts` · `front/e2e/circuito.spec.ts` | unit HTTP · E2E |
| CA-F14 | `app/test/gestor/memoria.test.ts` · `front/test/legales.test.ts` · `front/e2e/circuito.spec.ts` | unit · unit HTTP · E2E |
| CA-F15 | `app/test/gestor/memoria.test.ts` · `front/test/legales.test.ts` | unit · unit HTTP |
| CA-F16 | `app/test/gestor/memoria.test.ts` · `front/test/legales.test.ts` · `front/e2e/circuito.spec.ts` | unit · unit HTTP · E2E |
| CA-F17 | `app/test/gestor/memoria.test.ts` · `front/test/legales.test.ts` · `front/e2e/circuito.spec.ts` | unit · unit HTTP · E2E |
| CA-F18 | `front/test/legales.test.ts` | unit HTTP |
| CA-F19 | `front/test/solicitante.test.ts` · `front/e2e/circuito.spec.ts` | unit HTTP · E2E |
| CA-F20 | `front/test/legales.test.ts` (estado de Laura tras el flujo) · `front/e2e/circuito.spec.ts` | unit HTTP · E2E |
| CA-F21 | `front/test/solicitante.test.ts` · `front/e2e/circuito.spec.ts` | unit HTTP · E2E |
| CA-F22 | `api-permisos/test/pedido.test.ts` · `api-permisos/test/http.e2e.test.ts` · `front/test/legales.test.ts` | unit · HTTP · unit HTTP |
| CA-F23 | `api-permisos/test/privacidad.test.ts` · `api-permisos/test/http.e2e.test.ts` | unit · HTTP |
| CA-F24 | `front/e2e/circuito.spec.ts` · `front/test/legales.test.ts` | E2E · unit HTTP |
| CA-F25 | `api-permisos/test/pedido.test.ts` | unit |
| CA-F26 | `front/test/transversales.test.ts` · `front/e2e/circuito.spec.ts` | unit HTTP · E2E |
| CA-F27 | `front/test/transversales.test.ts` · `front/e2e/circuito.spec.ts` | unit HTTP · E2E |
| CA-F28 | `front/test/transversales.test.ts` · `front/e2e/circuito.spec.ts` | unit HTTP · E2E |
| CA-F29 | `front/test/fusion.test.ts` · `front/e2e/circuito.spec.ts` | unit HTTP · E2E |
| CA-F30 | `front/test/fusion.test.ts` | unit HTTP |
| CA-F31 | `front/test/privacidad.test.ts` · `api-permisos/test/privacidad.test.ts` | unit HTTP · unit |
| CA-F32 | `front/test/logs.test.ts` | unit (proceso hijo) |
| CA-F33 | `front/test/reglas.test.ts` · `front/e2e/circuito.spec.ts` | unit (lectura de fuentes) · E2E (`page.request` por rol) |
| CA-F34 | `front/e2e/circuito.spec.ts` | E2E |
| CA-F35 | `front/e2e/diseno.spec.ts` | E2E (dos proyectos) |
| CA-F36 | `front/e2e/diseno.spec.ts` · `front/test/reglas.test.ts` | E2E · unit (botones `disabled`, `aria-live` en el HTML) |
| CA-F37 | `front/test/docs.test.ts` · `app/test/gestor/docs.test.ts` | unit (lee docs) |
| CA-F38 | `front/test/docs.test.ts` · `api-permisos/test/docs.test.ts` · `app/test/gestor/docs.test.ts` | unit (lee docs) |
| CA-F39 | `front/test/docs.test.ts` · `api-permisos/test/docs.test.ts` (CA-P2) · `app/test/contrato/docs.test.ts` (CA-C2) | unit (lee docs) |
| CA-F40 | `front/test/docs.test.ts` (el perfil lista el E2E) + corrida completa de «preparar» y «verificar» | unit + ejecución |

Nombres de test: empiezan con el CA (`test('CA-F14: …')`), como en el resto del repo. `front/test/ayudas.ts` exporta `levantar()` (`iniciar({ puerto: 0, reloj: relojFijo() })`), `pedir(puerto, { metodo, ruta, xUser, cuerpo })` sobre `node:http` (no `fetch`, como en `api-permisos`), `TRAMPAS` y `flujoBasico(s)` (`T-INC`, `T-RESP`, tomar, subir, listo y completar, devuelve el ID). `front/e2e/ayudas.ts` exporta `comoIdentidad(page, id)`, `mandar(page, {...})` y `sinScrollHorizontal(page)`.
