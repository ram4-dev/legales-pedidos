---
task: issue-34-permisos-unica-decide
type: spec-tecnica
precedencia: 03-design-discussion-permisos-unica-decide.md > 02-research-permisos-unica-decide.md > ticket.md
---

# Spec técnica · API de permisos, única que decide

Implementa `04-spec-funcional-permisos-unica-decide.md` (CA-U1 a CA-U33). Las decisiones D1 a D26 están en `03-design-discussion-permisos-unica-decide.md` (D24 es el ajuste del coordinador a D21; D25 y D26 se tomaron al escribir esta spec). Acá van firmas exactas, archivos, algoritmos, orden de validación, flujo de cada uso y la tabla CA → test.

## 1. Forma de los datos

El cambio cruza dos límites: app → permisos (dos consultas nuevas con cuerpo) y, dentro de app, `http.ts` ↔ `circuito.ts`.

**Límite app ↔ permisos** (03 §1):

- **Forma A (descartada): transporte genérico.** El contrato exporta `llamarInterno(d, ruta, cuerpo)` y los validadores; cada uno de los cuatro usos de `circuito.ts` arma su cuerpo, llama, valida y traduce cada `FallaInterna` a «negar». Hay cuatro dueños del estado «la respuesta de permisos es válida o se niega»: olvidar uno es mostrar de más. Los tests de app necesitarían un servidor HTTP falso.
- **Forma B (elegida): puerto `DecisorPermisos`.** El contrato exporta además `DecisorPermisos { visibles(usuario, fichas) → DecisionVisible[]; acceso(a, usuario, ficha) → ResultadoAcceso }` y `decisorHttp(destino, avisar)`, que es el único lugar que arma cuerpos, firma, valida la vuelta y convierte cualquier falla en `[]` o `'denegado'`. `circuito.ts` no sabe de rutas, firma, `Llamada` ni `FallaInterna`. Es el mismo patrón que `fuenteHechosHttp` → `FuenteHechos<HechoPermisos>`.

**Límite `http.ts` ↔ `circuito.ts`:** o `circuito` expone «fotos» y `http.ts` orquesta la pregunta (dos dueños de la regla «nada de red dentro de `enSerie`»), o `circuito` recibe el decisor por `OpcionesCircuito` y la interfaz `Circuito` no cambia. Se elige lo segundo: `http.ts` solo pasa la dependencia y la regla queda en `circuito.ts`, que es lo que verifica `reglas.test.ts`.

Dueños de cada estado:
- Las reglas (`QUE_VE`, `rolSobre`, `camposVisibles`, `decidirVisibles`, `puedeAcceder`): `app/src/contrato/permisos.ts`; las ejecuta solo api-permisos.
- El formato del cable, la firma v1/v2 y «falla = negar»: `app/src/contrato/servicios.ts`.
- Los hechos: `RegistroAccesos` de api-permisos (un `listado` por lote, un hecho de acceso por consulta puntual).
- Candidatos, composición de pantallas y bytes a servir: `circuito.ts`, sacados en un solo tramo `enSerie` por uso.

## 2. Restricciones de código

- TS 7.0.2, `strict`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `noUncheckedIndexedAccess`. Sin `enum`, `namespace`, `any`, `TODO`. Imports con `.ts`; los de solo tipos con `import type`.
- **`app/src/contrato/`**: solo imports `./[a-z]+.ts` (CA-C4); sin la palabra `boolean`, tampoco en comentarios (CA-C5): por eso `puedeAcceder` y `DecisorPermisos.acceso` devuelven `ResultadoAcceso` (D25). Sin `node:*`: hash, HMAC y codificación con los globales `crypto.subtle`, `TextEncoder`, `fetch`, `AbortSignal`. Pertenencia a listas con `.find((e) => e === v)`; único cast `x as Record<string, unknown>` tras el chequeo de objeto (ya existe `objeto()`).
- **`api-permisos/src/`**: solo `node:*`, `./<x>.ts` y `../../app/src/contrato/index.ts` (CA-P21); sin `node:crypto` en `http.ts` (CA-H19); sin `dependencies`.
- **`front/`**: no importa nada de app ni de api-permisos. De `front/` solo cambia `front/test/http.test.ts`.
- **`app/src/servidor/`**: la cadena `.campos` o `.adjuntos` solo puede aparecer en `ficha.ts` (CA-F33, `/\.(campos|adjuntos)\b/`). En `circuito.ts` los campos de una decisión se toman por desestructuración (`({ id, campos }) => …`), nunca con `d.campos`.
- Respuestas, consultas, fichas y hechos se arman clave por clave, nunca con spread de lo que llegó por el cable.
- Datos de test: solo ficticios, correos `@empresa.test`, cadenas trampa. Todo escucha en `127.0.0.1`. Nada sale a servicios externos.
- No se tocan: `.github/workflows/`, el proxy del front (`front/src/`), `GET /pedidos/{id}` y `/estado` (`api-permisos/src/consulta.ts`), `app/package.json`, `api-permisos/package.json`.

## 3. Archivos

### Nuevos

| Archivo | Contenido |
|---|---|
| `api-permisos/src/cuerpo.ts` | `leerCuerpo` con tope (§4.5) |
| `api-permisos/src/decision.ts` | `decidirLote`, `decidirAcceso`, `AVISO_CONSULTA` (§4.6) |
| `app/test/contrato/consultas.test.ts` | CA-U4 a CA-U10 |
| `api-permisos/test/consultas.e2e.test.ts` | CA-U11, CA-U12, CA-U13, CA-U15, CA-U16 (HTTP), CA-U17, CA-U18 |
| `api-permisos/test/decision.test.ts` | CA-U16 (unidad: registro que falla, un hecho por lote) |
| `app/test/servidor/permisos-falso.ts` | API de permisos falsa para app (§5.2), sin sufijo `.test` |
| `app/test/servidor/permisos-decide.test.ts` | CA-U19 a CA-U25, CA-U29, CA-U30 (equivalencia), CA-U33 |

### Modificados

| Archivo | Cambio |
|---|---|
| `app/src/contrato/permisos.ts` | `ACCESOS`, `Acceso`, `RESULTADOS_ACCESO`, `ResultadoAcceso`, `DecisionVisible`, `decidirVisibles`, `puedeAcceder` (§4.1) |
| `app/src/contrato/hechos.ts` | `HechoPermisos` como unión; `CambioPermisos`, `DatosHechoPermisos` (§4.2) |
| `app/src/contrato/servicios.ts` | rutas, tope, aviso, tipos, validadores de ida y vuelta, firma v2, `llamarInterno` con cuerpo, `DecisorPermisos`, `decisorHttp`, `hechoPermisos` con `listado` (§4.3, §4.4) |
| `app/src/contrato/documentos.ts` | Solo el comentario de la línea 21: «autoriza quien llama con camposVisibles» → «autoriza la API de permisos» |
| `app/src/lectura/index.ts` | `ACCIONES_PERMISOS` suma `listado: null` (§4.8) |
| `app/src/auditoria/index.ts` | `EntradaAuditoria` con la variante `listado`; `aEntrada` por variante (§4.8) |
| `app/src/metricas/index.ts` | `listado` visto pero no contado (§4.8) |
| `app/src/servidor/circuito.ts` | `OpcionesCircuito.decisor`; los cuatro usos con foto → soltar → preguntar; sin `camposVisibles`/`rolSobre` (§4.9) |
| `app/src/servidor/http.ts` | `OpcionesServidor.decisor` obligatorio; se pasa a `crearCircuito` (§4.10) |
| `app/src/servidor/main.ts` | `decisor: decisorHttp(e.permisos, avisar)` (§4.10) |
| `api-permisos/src/registro.ts` | `registrar(d: DatosHechoPermisos)`; `DatosAcceso` queda como alias (§4.7) |
| `api-permisos/src/http.ts` | Las dos rutas `POST` nuevas, con el orden de §4.11 |
| `api-permisos/README.md` | §7 |
| `app/README.md` | §7 |
| `docs/decisiones.md` | §7 |
| `app/test/contrato/permisos.test.ts` | CA-U1, CA-U2, CA-U3 |
| `app/test/lectura/lectura.test.ts`, `app/test/auditoria/auditoria.test.ts`, `app/test/metricas/metricas.test.ts` | CA-U26 |
| `app/test/servidor/ayudas.ts` | `DECISOR_MEMORIA`, `DECISOR_CAIDO`, `decisorCambiable`, `levantar(secreto, { decisor })`, `levantarConPermisos` con decisor HTTP, `cortarPermisos` y `avisosDecisor` (§5.1) |
| `app/test/servidor/cola.test.ts` | Pasa `decisor` a `iniciar` en el test existente; test nuevo de CA-U27 |
| `app/test/servidor/reglas.test.ts` | El test de tramos suma `/\bdecisor\b/`; tests nuevos de CA-U28 y CA-U29 (fuente de `main.ts`) |
| `app/test/servidor/interno.test.ts` | Test nuevo de CA-U31 (lado app) |
| `app/test/servidor/privacidad.test.ts` | La lista de claves permitidas de las entradas de auditoría (líneas 118-122) suma `'cantidad'`. Nada más |
| `app/test/servidor/docs.test.ts` | Tests nuevos de CA-U32 (el test `#33` no cambia: `camposVisibles` y `rolSobre` siguen en la línea 21 del README de app, que describe el contrato) |
| `api-permisos/test/ayudas.ts` | `Pedido` suma `cuerpo?: string \| Uint8Array` y `pedir` lo manda con `req.end(cuerpo)` |
| `api-permisos/test/privacidad.test.ts` | CA-U14 |
| `api-permisos/test/registro.test.ts` | CA-U16 (forma del `listado` en el registro) |
| `api-permisos/test/paquete.test.ts` | Test nuevo: `http.ts` verifica la v2 antes de parsear (CA-U12) |
| `api-permisos/test/docs.test.ts` | CA-U32 |
| `front/test/http.test.ts` | Test nuevo de CA-U31 |

## 4. Código

### 4.1 `app/src/contrato/permisos.ts` (se agrega; lo existente no cambia)

```ts
export const ACCESOS = ['adjunto', 'entrega'] as const;
export type Acceso = (typeof ACCESOS)[number];
export const RESULTADOS_ACCESO = ['permitido', 'denegado'] as const;
export type ResultadoAcceso = (typeof RESULTADOS_ACCESO)[number];

// Lo que la API de permisos responde por cada pedido visible. Nunca datos de la ficha.
export interface DecisionVisible {
  readonly id: string;
  readonly rol: RolSobrePedido;                 // decidirVisibles nunca da otro_empleado
  readonly campos: readonly CampoVisible[];     // no vacío
}

// Una decisión por ficha con campos visibles, en el orden recibido. u undefined -> [].
export function decidirVisibles(u: Usuario | undefined, fichas: readonly FichaEstado[]): readonly DecisionVisible[] {
  if (u === undefined) return [];
  const r: DecisionVisible[] = [];
  for (const f of fichas) {
    const rol = rolSobre(u, f);
    const campos = QUE_VE[rol];
    if (campos.length > 0) r.push({ id: f.id, rol, campos: [...campos] });
  }
  return r;
}

// adjunto: camposVisibles(u, f) incluye 'adjuntos' (solo el responsable actual).
// entrega: u es solicitante de f y f.estado === 'completado'. El admin ya es otro_empleado en rolSobre.
// u undefined -> 'denegado'.
export function puedeAcceder(a: Acceso, u: Usuario | undefined, f: FichaEstado): ResultadoAcceso {
  if (u === undefined) return 'denegado';
  const si = a === 'adjunto' ? camposVisibles(u, f).includes('adjuntos') : rolSobre(u, f) === 'solicitante' && f.estado === 'completado';
  return si ? 'permitido' : 'denegado';
}
```

### 4.2 `app/src/contrato/hechos.ts`

Reemplaza `HechoPermisos` (líneas 75-78) por el patrón de `CambioGestor`/`DatosHechoGestor`:

```ts
export type CambioPermisos =
  | { readonly accion: 'acceso_permitido' | 'acceso_denegado'; readonly pedidoId: string; readonly cantidad?: never }
  | { readonly accion: 'listado'; readonly cantidad: number; readonly pedidoId?: never };   // cantidad = decisiones devueltas; sin ID de pedido
export type DatosHechoPermisos = SinContenido & { readonly usuario: UsuarioId | null } & CambioPermisos;   // lo que elige quien registra
export type HechoPermisos = { readonly id: Cursor; readonly origen: 'permisos'; readonly en: string } & DatosHechoPermisos;
```

`Hecho` no cambia de definición. Orden de claves en el JSON: acceso `id, origen, en, pedidoId, usuario, accion` (el de hoy); listado `id, origen, en, usuario, accion, cantidad`.

### 4.3 `app/src/contrato/servicios.ts`: consultas, validadores, decisor

Imports nuevos: `ACCESOS`, `CAMPOS_VISIBLES`, `ROLES_SOBRE_PEDIDO` (valores) y `Acceso`, `CampoVisible`, `DecisionVisible`, `ResultadoAcceso` (tipos) de `./permisos.ts`; `UsuarioId` (tipo) de `./usuarios.ts`.

```ts
export const RUTA_VISIBLES = '/interno/permisos/visibles';
export const RUTA_ACCESO = '/interno/permisos/acceso';
export const TOPE_CONSULTA = 1024 * 1024;                          // bytes del cuerpo de una consulta; más, el 404
export const AVISO_DECISOR = 'app: permisos no decidió, se niega';  // una línea por consulta negada por falla

// Ida: las arma app, las valida permisos.
export interface ConsultaVisibles { readonly usuario: UsuarioId | null; readonly fichas: readonly FichaEstado[] }
export interface ConsultaAcceso { readonly acceso: Acceso; readonly usuario: UsuarioId | null; readonly ficha: FichaEstado }
export function consultaVisibles(x: unknown): ConsultaVisibles | undefined;
export function consultaAcceso(x: unknown): ConsultaAcceso | undefined;

// Vuelta: las arma permisos, las valida app.
export type RespuestaVisibles = { readonly clase: 'ok'; readonly visibles: readonly DecisionVisible[] };
export type RespuestaAcceso = { readonly clase: 'permitido' } | { readonly clase: 'denegado' };
export function respuestaVisibles(x: unknown, pedidas: readonly FichaEstado[]): RespuestaVisibles | undefined;
export function respuestaAcceso(x: unknown): RespuestaAcceso | undefined;

// El puerto que usa app. Nunca rechaza: falla o fuera de contrato = negar.
export interface DecisorPermisos {
  visibles(usuario: UsuarioId | null, fichas: readonly FichaEstado[]): Promise<readonly DecisionVisible[]>;   // falla -> []
  acceso(a: Acceso, usuario: UsuarioId | null, ficha: FichaEstado): Promise<ResultadoAcceso>;                // falla -> 'denegado'
}
export function decisorHttp(d: DestinoInterno, avisar?: (linea: string) => void): DecisorPermisos;
```

**Validación de ida** (D9, D26; mismo criterio que `respuestaFicha`):
- `fichaPropia(x)` (privada): `const f = objeto(x); const id = texto(f?.id); return id === undefined ? undefined : ficha(x, id);` — reusa la `ficha(x, pedidoId)` existente, que copia las cinco claves y descarta las demás.
- `consultaVisibles`: `objeto`; `usuario = o.usuario === null ? null : texto(o.usuario)` (falta → `undefined` → inválida); `fichas = mapear(o.fichas, fichaPropia)`; si `new Set(fichas.map((f) => f.id)).size !== fichas.length` → `undefined`. Devuelve `{ usuario, fichas }`.
- `consultaAcceso`: `acceso = ACCESOS.find((a) => a === o.acceso)`; `usuario` igual; `ficha = fichaPropia(o.ficha)`. Devuelve `{ acceso, usuario, ficha }`.

**Validación de vuelta** (D10):
- `respuestaVisibles`: `o = objeto(x)`; exige `o.clase === 'ok'` y `Object.keys(o).length === 2`; `xs = lista(o.visibles)`; `pedidos = new Set(pedidas.map((f) => f.id))`, `vistos = new Set<string>()`. Por elemento: `objeto`, `Object.keys(e).length === 3`; `id = texto(e.id)` en `pedidos` y no en `vistos`; `rol = ROLES_SOBRE_PEDIDO.find(...)`; `campos = mapear(e.campos, (c) => CAMPOS_VISIBLES.find((k) => k === c))`, con `campos.length > 0` y `new Set(campos).size === campos.length`. Cualquier falla → `undefined`. Devuelve objetos nuevos `{ id, rol, campos }`.
- `respuestaAcceso`: `objeto`, `Object.keys(o).length === 1`, `clase = RESULTADOS_ACCESO.find(...)` → `{ clase }`.

(La pertenencia a `CAMPOS_VISIBLES` y `RESULTADOS_ACCESO` requiere importar esos valores; `RESULTADOS_ACCESO` también de `./permisos.ts`.)

**`decisorHttp`** (el único dueño de «falla = negar»):

```ts
export function decisorHttp(d: DestinoInterno, avisar: (linea: string) => void = () => {}): DecisorPermisos {
  // La ficha viaja clave por clave: nada que no sea de FichaEstado sale de app.
  const copia = (f: FichaEstado): FichaEstado => ({ id: f.id, estado: f.estado, responsable: f.responsable, falta: [...f.falta], solicitantes: [...f.solicitantes] });
  return {
    visibles: async (usuario, fichas) => {
      const l = await llamarInterno(d, RUTA_VISIBLES, { usuario, fichas: fichas.map(copia) });
      const v = l.clase === 'ok' ? respuestaVisibles(l.cuerpo, fichas) : undefined;
      if (v === undefined) { avisar(AVISO_DECISOR); return []; }
      return v.visibles;
    },
    acceso: async (acceso, usuario, ficha) => {
      const l = await llamarInterno(d, RUTA_ACCESO, { acceso, usuario, ficha: copia(ficha) });
      const v = l.clase === 'ok' ? respuestaAcceso(l.cuerpo) : undefined;
      if (v === undefined) { avisar(AVISO_DECISOR); return 'denegado'; }
      return v.clase;
    },
  };
}
```

**`hechoPermisos`** (privada, la usa `lecturaHechosPermisos`): exige `Object.keys(h).length === 6`; valida `id` (cursor `permisos`), `origen === 'permisos'`, `en` (`Date.parse`), `usuario` (texto o `null`) como hoy; si `h.accion === 'listado'`: `cantidad = entero(h.cantidad, 0)` y devuelve `{ id, origen, en, usuario, accion: 'listado', cantidad }`; si no: `accion` en `['acceso_permitido', 'acceso_denegado']` (la constante privada pasa a llamarse `ACCIONES_ACCESO`), `pedidoId = texto(h.pedidoId)` y devuelve `{ id, origen, en, pedidoId, usuario, accion }`. Con seis claves exactas y las seis nombradas válidas, un `listado` con `pedidoId` o un acceso con `cantidad` quedan afuera solos.

### 4.4 Firma v2 y `llamarInterno` con cuerpo (`servicios.ts`)

**Algoritmo** (D4, D5):

```
hashCuerpo = hex(SHA-256(bytes del cuerpo))                     // crypto.subtle.digest, 64 hex en minúsculas
texto      = "v2\n" + MÉTODO + "\n" + ruta + "\n" + t + "\n" + hashCuerpo
f          = hex(HMAC-SHA-256(clave = UTF-8(secreto), UTF-8(texto)))
cabecera   = "x-firma-servicio: t=" + t + ",f=" + f               // mismo FORMATO_FIRMA que v1
```

- `ruta` es lo que viaja en la línea de pedido (el `href` sin origen ni fragmento; en el receptor, `req.url` crudo). `t` en segundos Unix. v1 sigue siendo `v1\n<MÉTODO>\n<ruta>\n<t>`.
- La versión **no viaja**: el receptor elige cuál verificar según la ruta (`GET /interno/permisos/hechos` y `GET /interno/pedidos/*` → v1; `POST /interno/permisos/visibles|acceso` → v2). Los prefijos `v1`/`v2` separan los dominios: una firma no vale en la otra versión.

```ts
const textoFirmado = (metodo: string, ruta: string, t: number, hashCuerpo?: string): string =>
  hashCuerpo === undefined ? `v1\n${metodo}\n${ruta}\n${t}` : `v2\n${metodo}\n${ruta}\n${t}\n${hashCuerpo}`;
// new Uint8Array(cuerpo) copia a un Uint8Array<ArrayBuffer>, que es lo que pide subtle.digest en los tipos de TS 7.
const hashDe = async (cuerpo: Uint8Array): Promise<string> => hex(await crypto.subtle.digest('SHA-256', new Uint8Array(cuerpo)));

// Con secreto vacío, importKey rechaza y la promesa también.
export async function firmarConCuerpo(secreto: string, metodo: string, ruta: string, cuerpo: Uint8Array, t: number = segundosAhora()): Promise<string>;
// Nunca rechaza. Formato, ventana y subtle.verify igual que verificarFirma, sobre el texto v2 con el hash de los bytes recibidos.
export async function verificarFirmaConCuerpo(valor: unknown, secreto: string, metodo: string, ruta: string, cuerpo: Uint8Array, ahora: number = segundosAhora()): Promise<VerificacionFirma>;
```

`firmarPedido` y `verificarFirma` no cambian de firma ni de comportamiento (llaman a `textoFirmado` sin hash).

**`llamarInterno(d: DestinoInterno, ruta: string, cuerpo?: unknown): Promise<Llamada>`**:
- `cuerpo === undefined`: exactamente el `GET` de hoy (firma v1).
- `cuerpo !== undefined`: dentro del mismo `try` que hoy firma (cualquier excepción → `rechazado`), `bytes = new TextEncoder().encode(JSON.stringify(cuerpo))` una sola vez, `firma = await firmarConCuerpo(d.secreto, 'POST', viaja.href.slice(viaja.origin.length), bytes)`; después `fetch(u, { method: 'POST', headers: { [CABECERA_FIRMA]: firma, 'content-type': 'application/json' }, body: bytes, redirect: 'error', signal: senal })`.
- Lectura de la respuesta, status, timeout y clasificación de fallas: las de hoy, sin cambios.

### 4.5 `api-permisos/src/cuerpo.ts`

```ts
import type { IncomingMessage } from 'node:http';

// Lee el cuerpo entero. Pasado el tope sigue leyendo sin guardar (cortar a mitad le llega al cliente como ECONNRESET)
// y devuelve undefined. Un error del stream también da undefined. Nunca rechaza.
export async function leerCuerpo(req: IncomingMessage, tope: number): Promise<Uint8Array | undefined>;
```

Mismo patrón que `leerJson` de `app/src/servidor/http.ts:42-57`: suma `total`, guarda trozos mientras `total <= tope`, `try { for await … } catch { return undefined }`, y al final `total > tope ? undefined : new Uint8Array(Buffer.concat(trozos))`.

### 4.6 `api-permisos/src/decision.ts`

```ts
import { decidirVisibles, puedeAcceder, usuarioPorId } from '../../app/src/contrato/index.ts';
import type { ConsultaAcceso, ConsultaVisibles, RespuestaAcceso, RespuestaVisibles, Usuario } from '../../app/src/contrato/index.ts';
import { AVISO_REGISTRO, avisarPorDefecto } from './consulta.ts';
import type { Dependencias } from './consulta.ts';

export const AVISO_CONSULTA = 'api-permisos: consulta interna fuera de contrato';
type DepsDecision = Pick<Dependencias, 'registro' | 'avisar'>;

// usuario null o desconocido -> undefined (decide como nadie y registra usuario null).
const resolver = (usuario: string | null): Usuario | undefined => (usuario === null ? undefined : usuarioPorId(usuario));

// Decide, registra UN listado y responde solo decisiones copiadas clave por clave. undefined = el 404 (falló el registro).
export async function decidirLote(c: ConsultaVisibles, deps: DepsDecision): Promise<RespuestaVisibles | undefined>;
// Decide, registra un hecho de acceso con pedidoId = c.ficha.id. undefined = el 404 (falló el registro).
export async function decidirAcceso(c: ConsultaAcceso, deps: DepsDecision): Promise<RespuestaAcceso | undefined>;
```

- `decidirLote`: `u = resolver(c.usuario)`; `ds = decidirVisibles(u, c.fichas)`; `registrar({ usuario: u?.id ?? null, accion: 'listado', cantidad: ds.length })`; si rechaza → `avisar(AVISO_REGISTRO)` y `undefined`; si no → `{ clase: 'ok', visibles: ds.map(({ id, rol, campos }) => ({ id, rol, campos: [...campos] })) }`.
- `decidirAcceso`: `u = resolver(c.usuario)`; `r = puedeAcceder(c.acceso, u, c.ficha)`; `registrar({ pedidoId: c.ficha.id, usuario: u?.id ?? null, accion: r === 'permitido' ? 'acceso_permitido' : 'acceso_denegado' })`; si rechaza → aviso y `undefined`; si no → `{ clase: r }`.
- No usa `deps.lectura` ni `deps.contenido` (CA-U17): `DepsDecision` ni siquiera los incluye.

### 4.7 `api-permisos/src/registro.ts`

```ts
export type DatosAcceso = DatosHechoPermisos;   // se conserva el nombre

async registrar(d: DatosHechoPermisos): Promise<HechoPermisos> {
  // Sin await entre el id y el push (como hoy). Clave por clave, nunca spread de d.
  const id = cursor('permisos', this.#hechos.length + 1);
  const en = this.#reloj();
  const hecho: HechoPermisos = Object.freeze(d.accion === 'listado'
    ? { id, origen: 'permisos', en, usuario: d.usuario, accion: 'listado', cantidad: d.cantidad } as const
    : { id, origen: 'permisos', en, pedidoId: d.pedidoId, usuario: d.usuario, accion: d.accion } as const);
  this.#hechos.push(hecho);
  return hecho;
}
```

Los `@ts-expect-error` de `CA-P18` (id, origen, en y `cuerpo`) siguen dando error de tipos.

### 4.8 app: lectura, Auditoría, Métricas

- `app/src/lectura/index.ts:22`: `ACCIONES_PERMISOS = { acceso_permitido: null, acceso_denegado: null, listado: null }` (el `Record<HechoPermisos['accion'], null>` lo exige).
- `app/src/auditoria/index.ts`:
  ```ts
  type BaseEntrada = { readonly id: Cursor; readonly en: string; readonly quien: Quien };
  export type EntradaAuditoria = BaseEntrada & (
    | { readonly origen: 'gestor'; readonly pedidoId: string; readonly accion: HechoGestor['accion']; readonly de: EstadoGestor | null; readonly a: EstadoGestor }
    | { readonly origen: 'intake'; readonly pedidoId: string; readonly accion: HechoIntake['accion'] }
    | { readonly origen: 'permisos'; readonly pedidoId: string; readonly accion: 'acceso_permitido' | 'acceso_denegado' }
    | { readonly origen: 'permisos'; readonly accion: 'listado'; readonly cantidad: number; readonly pedidoId?: never });
  ```
  `aEntrada`, caso `'permisos'`: `quien` igual que hoy; si `h.accion === 'listado'` → `Object.freeze({ id, origen: 'permisos', en, quien, accion: 'listado', cantidad: h.cantidad })`; si no, la entrada de hoy (`id, origen, en, pedidoId, quien, accion`). `entradas({ pedidoId })` no cambia: `e.pedidoId === pedidoId` excluye los `listado`.
- `app/src/metricas/index.ts:151-152`: `if (h.accion === 'acceso_permitido') permitidos += 1; else if (h.accion === 'acceso_denegado') denegados += 1;` — el `listado` queda en `vistas` y suma a `nuevos`, pero no a la proporción. `Indicadores` no cambia.

### 4.9 `app/src/servidor/circuito.ts`: foto en la cola → soltar → preguntar

- Import de reglas: `import { esAdmin, esDeLegales } from '../contrato/index.ts';` (se van `camposVisibles` y `rolSobre`). Tipos nuevos: `CampoVisible`, `DecisorPermisos`.
- `export interface OpcionesCircuito { readonly reloj?: () => string; readonly bandejaDemo: string; readonly permisos: FuenteHechos<HechoPermisos>; readonly decisor: DecisorPermisos }` (obligatorio, D20).
- El comentario de `FilaPedido` («según camposVisibles») pasa a «según lo que decide la API de permisos».
- Privados nuevos:
  ```ts
  interface Candidato { readonly ficha: FichaEstado; readonly tipo: TipoPedido }
  const fila = (c: Candidato, campos: readonly CampoVisible[]): FilaPedido => ({
    id: c.ficha.id, tipo: c.tipo,
    ...(campos.includes('estado') ? { estado: c.ficha.estado } : {}),
    ...(campos.includes('responsable') ? { responsable: c.ficha.responsable } : {}),
    ...(campos.includes('falta') ? { falta: c.ficha.falta } : {}),
  });
  ```

Patrón de los cuatro (D11): **un** tramo `enSerie` saca una foto con todo lo necesario; se suelta la cola; `o.decisor` pregunta; se devuelve lo de la foto o nada. Ningún tramo contiene `decisor` (CA-U27). Cada uso sigue teniendo un solo tramo, así que siguen siendo ≥ 15.

| Uso | Antes de la cola | Foto (un tramo `enSerie`) | Después de soltar | Resultado |
|---|---|---|---|---|
| `tablero(u)` | `!esDeLegales(u)` → `undefined` (404, sin consulta) | `{ incompletos: Candidato[], mios: Candidato[] }` con los mismos candidatos que hoy: Intake `incompleto` sin Gestor (`fichaDe(i, undefined)`, `tipo: i.tipo`) y Gestor con `responsable === u.id` (`fichaDe(i, g)`, `tipo: i.tipo`) | `ds = await o.decisor.visibles(u.id, [...incompletos, ...mios].map((c) => c.ficha))` (una consulta, también con lote vacío); `campos = new Map(ds.map(({ id, campos }) => [id, campos]))` | por lista, en el orden de la foto, `fila(c, campos.get(id))` solo si hay decisión |
| `misPedidos(u)` | — | `FichaEstado[]` de **todos** los pedidos del Intake (`fichaDe(i, await gestor.pedido(i.id))`) | `ds = await o.decisor.visibles(u.id, fichas)` | `ds.filter((d) => d.rol === 'solicitante').map((d) => d.id).sort()` |
| `adjunto(u, id, n)` | — | `undefined` si el pedido no existe; si no `{ ficha: fichaDe(i, await gestor.pedido(id)), descarga }` con `descarga = { nombre, contenido }` del adjunto `n` (`adjuntoDelPedido`, `archivos.get(a.sha256)`) o `undefined` | sin foto → `undefined` sin consulta; si no `r = await o.decisor.acceso('adjunto', u.id, foto.ficha)` | `r === 'permitido' ? foto.descarga : undefined` |
| `entrega(u, id)` | — | `undefined` si el pedido no existe; si no `{ ficha, entrega }` con `entrega = { nombre: nombreEntrega(id, v.version), contenido }` de `repo.vigente`/`repo.contenido`, o `undefined` | igual, con `'entrega'` | `r === 'permitido' ? foto.entrega : undefined` |

- Invariante: los IDs de un lote no se repiten (incompletos y mios son disjuntos; el Intake no repite IDs). Si se repitieran, permisos daría el 404 y la pantalla saldría vacía, nunca de más.
- Se pregunta aunque el índice del adjunto o la versión no existan (D16), para que quede el hecho.
- Por qué no se re-verifica en un segundo tramo: decisión y datos salen de la misma foto (03 D11).

### 4.10 `app/src/servidor/http.ts` y `main.ts`

- `OpcionesServidor` suma `readonly decisor: DecisorPermisos;   // decide qué ve cada uno de cada pedido; main.ts usa decisorHttp`. `iniciar` lo pasa a `crearCircuito({ …, decisor: o.decisor })`. Nada más cambia en `http.ts` (no hay rutas nuevas en app; `POST /interno/*` sigue en el 404 de app porque `interno()` exige `GET`).
- `main.ts`: `const avisar = (linea: string): void => { process.stderr.write(\`${linea}\n\`); };` y `iniciar({ puerto: e.puerto, secreto: e.permisos.secreto, permisos: fuenteHechosHttp(e.permisos), decisor: decisorHttp(e.permisos, avisar), avisar })`. `AVISO_DECISOR` empieza con `app: ` y no tiene `@`, así que cumple `LINEA_FIJA` de `logs.test.ts`.

### 4.11 `api-permisos/src/http.ts`: orden de validación de las rutas nuevas

Va antes del bloque de `RUTA_HECHOS`. `url = req.url ?? ''`, `ruta = url.split('?', 1)[0] ?? ''`.

```ts
if (ruta === RUTA_VISIBLES || ruta === RUTA_ACCESO) {
  const interno = deps.interno;
  // 1. Método, ruta exacta (sin query: url crudo igual a la ruta) e interno configurado. No se lee nada.
  if (req.method !== 'POST' || url !== ruta || interno === undefined) { noEncontrado(res); return; }
  // 2. Cuerpo con tope. Pasado el tope o con error del stream: el 404.
  const bytes = await leerCuerpo(req, TOPE_CONSULTA);
  // 3. Firma v2 sobre método, url crudo, t y los bytes recibidos, ANTES de parsear: nada sin autenticar se parsea.
  if (bytes === undefined || (await verificarFirmaConCuerpo(req.headers[CABECERA_FIRMA], interno.secreto, 'POST', url, bytes)) !== 'valida') { noEncontrado(res); return; }
  // 4. JSON y forma de la consulta. Inválido: aviso fijo y el 404, sin hecho.
  const valor = parsear(bytes);   // privada: try { JSON.parse(Buffer.from(bytes).toString('utf8')) } catch { undefined }
  const lote = ruta === RUTA_VISIBLES ? consultaVisibles(valor) : undefined;
  const puntual = ruta === RUTA_ACCESO ? consultaAcceso(valor) : undefined;
  if (lote === undefined && puntual === undefined) { (deps.avisar ?? avisarPorDefecto)(AVISO_CONSULTA); noEncontrado(res); return; }
  // 5. Decidir y registrar (decision.ts). Registro fallido -> undefined -> el 404 (el aviso lo da decision.ts).
  const r = lote !== undefined ? await decidirLote(lote, deps) : puntual !== undefined ? await decidirAcceso(puntual, deps) : undefined;
  if (r === undefined) { noEncontrado(res); return; }
  // 6. 200 con solo la decisión, armada clave por clave en decision.ts.
  const cuerpo = Buffer.from(JSON.stringify(r));
  res.writeHead(200, cabeceras(cuerpo.length));
  res.end(cuerpo);
  return;
}
```

Pasos y resultados (todo lo que no llega al 6 es el 404 fijo de siempre, `noEncontrado`):

| Paso | Qué mira | Si falla | Hecho | Aviso |
|---|---|---|---|---|
| 1 | `POST`, `url === ruta`, `deps.interno` | 404 | no | no |
| 2 | cuerpo ≤ `TOPE_CONSULTA` bytes, stream sano | 404 | no | no |
| 3 | `verificarFirmaConCuerpo(...) === 'valida'` | 404 | no | no |
| 4 | `JSON.parse` + `consultaVisibles`/`consultaAcceso` | 404 | no | `AVISO_CONSULTA` |
| 5 | `registrar` | 404 | no (falló) | `AVISO_REGISTRO` |
| 6 | — | `200` | uno | no |

El `catch` general existente (`AVISO_INESPERADO` + 404) cubre cualquier excepción. Imports nuevos de `http.ts`: `RUTA_VISIBLES`, `RUTA_ACCESO`, `TOPE_CONSULTA`, `consultaVisibles`, `consultaAcceso`, `verificarFirmaConCuerpo` del contrato; `leerCuerpo` de `./cuerpo.ts`; `decidirLote`, `decidirAcceso`, `AVISO_CONSULTA` de `./decision.ts`. Sigue usando `verificarFirma` para hechos (CA-H19).

## 5. Ayudas de test

### 5.1 `app/test/servidor/ayudas.ts`

```ts
// Las reglas del contrato en memoria: lo que hoy decide app. Los tests sí pueden importar decidirVisibles y puedeAcceder.
export const DECISOR_MEMORIA: DecisorPermisos = {
  visibles: async (usuario, fichas) => decidirVisibles(usuario === null ? undefined : usuarioPorId(usuario), fichas),
  acceso: async (a, usuario, ficha) => puedeAcceder(a, usuario === null ? undefined : usuarioPorId(usuario), ficha),
};
export const DECISOR_CAIDO: DecisorPermisos = { visibles: async () => [], acceso: async () => 'denegado' };
// Un decisor que delega en otro que se puede cambiar en medio del test.
export function decisorCambiable(inicial: DecisorPermisos): { readonly decisor: DecisorPermisos; usar(d: DecisorPermisos): void };

export async function levantar(secreto: string = nuevoSecreto(), o: { readonly decisor?: DecisorPermisos } = {}): Promise<Servidor>;
// iniciar({ …, permisos: SIN_PERMISOS, decisor: o.decisor ?? DECISOR_MEMORIA })

export interface ConPermisos extends Servidor {
  readonly permisos: number;
  readonly avisosDecisor: readonly string[];   // lo que avisó decisorHttp
  cortarPermisos(): Promise<void>;             // termina el proceso hijo; cerrar() sigue funcionando
}
export async function levantarConPermisos(): Promise<ConPermisos>;
// app arranca con decisorCambiable(DECISOR_CAIDO); al tener el puerto del hijo: usar(decisorHttp({ url, secreto }, (l) => avisos.push(l)))
```

Los tests que hoy usan `levantar()` no cambian (siguen con las reglas en memoria, D21). Los que usan `levantarConPermisos()` pasan a decidir con el proceso real (D24).

### 5.2 `app/test/servidor/permisos-falso.ts`

```ts
export type ModoPermisos = 'vacio' | 'clave_de_mas' | 'id_ajeno' | 'basura' | 'error500';
export interface PermisosFalso { readonly url: string; readonly recibidos: readonly unknown[]; cerrar(): Promise<void> }
export async function levantarPermisosFalso(modo: ModoPermisos): Promise<PermisosFalso>;
```

Servidor `node:http` en `127.0.0.1:0`; guarda en `recibidos` el JSON de cada cuerpo; no verifica firma. Respuestas por modo:

| Modo | `POST /interno/permisos/visibles` | `POST /interno/permisos/acceso` |
|---|---|---|
| `vacio` | `200 {"clase":"ok","visibles":[]}` | `200 {"clase":"denegado"}` |
| `clave_de_mas` | `200`, por cada ficha pedida `{id, rol:'legales_responsable', campos:[los 5], estado:'x'}` | `200 {"clase":"permitido","extra":1}` |
| `id_ajeno` | `200`, por cada ficha pedida `{id, rol:'legales_responsable', campos:[los 5]}` más `{id:'P-9999', …}` | `200 {"clase":"si"}` |
| `basura` | `200 no es json` | igual |
| `error500` | `500` | igual |

### 5.3 `api-permisos/test/consultas.e2e.test.ts` (ayudas locales)

`firmadoV2(ruta, cuerpo, { metodo?, t?, secreto? })` → `{ 'x-firma-servicio': await firmarConCuerpo(secreto ?? SECRETO_TEST, metodo ?? 'POST', ruta, bytes, t ?? ahora()) }`; `igualA404` y `referencia404` copiados de `interno.e2e.test.ts` (no se exportan desde allí); servidor con `depsFicticias({ lectura: contadora, contenido: contadora })` y `interno: { secreto: SECRETO_TEST, hechos: registro }`.

## 6. Flujo

```mermaid
sequenceDiagram
  participant N as Navegador
  participant F as front (proxy)
  participant A as app (circuito)
  participant Q as cola enSerie
  participant P as api-permisos
  N->>F: GET /api/legales/tablero (x-user)
  F->>A: igual
  A->>A: esDeLegales(u) o 404
  A->>Q: foto: candidatos con ficha y tipo
  Q-->>A: foto (cola libre)
  A->>P: POST /interno/permisos/visibles, firma v2, {usuario, fichas}
  P->>P: 1 ruta y método · 2 tope · 3 firma v2 · 4 validar · 5 decidirVisibles + listado
  P-->>A: 200 {clase:ok, visibles:[{id,rol,campos}]} o 404
  A->>A: respuestaVisibles(x, fichas) o [] + AVISO_DECISOR
  A-->>N: filas de la foto con los campos decididos
  Note over F,P: el front responde 404 a /interno/* sin llamar a nadie
```

## 7. Docs

- **`docs/decisiones.md`**:
  - En «Decisiones principales», después de la de la API de permisos, un punto nuevo que empieza con `**La API de permisos decide qué ve cada uno de cada pedido.**` y dice: app elige los candidatos, compone las pantallas y controla el acceso a pantallas por rol (`esDeLegales`, `esAdmin`); le manda a la API las fichas en la pregunta con una **consulta por lote** (`POST /interno/permisos/visibles`, una por carga de pantalla) o puntual (`POST /interno/permisos/acceso`, para adjuntos y entrega), y la API responde solo decisiones; por qué app manda las fichas (**B3**: con **B2** la API igual confiaba en los datos de app y costaba una ida y vuelta, un endpoint de lista y el riesgo de bloqueo mutuo; **A** dejaba la decisión en app; **B1** eran N llamadas por pantalla); si la API no responde, app niega.
  - En «Entrega», una frase: la regla vive en `puedeAcceder` de `app/src/contrato/permisos.ts` y la aplica la API de permisos.
  - Tabla «Controles de privacidad», tres filas exactas: `| Autorización por pedido en la API | Hecho en la API de permisos |`, `| 404 indistinguible para no autorizados | Hecho en la API de permisos y en app |`, `| Ver estado ≠ ver contenido | Hecho en la API de permisos |`. La tabla «Qué ve cada uno» no cambia.
- **`api-permisos/README.md`**: sección nueva `## Consultas internas de app` con `POST /interno/permisos/visibles` (ejemplo de cuerpo `{"usuario":"carla","fichas":[…]}` y respuesta `{"clase":"ok","visibles":[{"id":"P-0004","rol":"legales_responsable","campos":[…]}]}`) y `POST /interno/permisos/acceso` (ejemplo `{"acceso":"entrega","usuario":"ana","ficha":{…}}` → `{"clase":"permitido"}` o `{"clase":"denegado"}`); el tope de `1 MiB`; que la firma, el cuerpo, la consulta inválida o pasada del tope dan el 404 igual a cualquier otro; el texto firmado `v2\n<MÉTODO>\n<ruta>\n<t>\n<sha256 del cuerpo>`; que v1 es para los `GET` y v2 para los `POST`, y que la versión la elige la ruta, no la cabecera; el aviso `api-permisos: consulta interna fuera de contrato`; que no llama a app para responderlas. En «Auditoría», el hecho `listado` (`usuario`, `cantidad`, `en`, sin `pedidoId`), uno por consulta por lote, y que las puntuales dejan `acceso_permitido`/`acceso_denegado`. En «Fuera de la v1» se quita «consultas por lote». Se conservan todas las cadenas de `CA-P3` y `CA-H23` (incluida `v1\n<MÉTODO>\n<ruta con query>\n<t>`).
- **`app/README.md`**: el punto de `/api/*` (línea 107) reemplaza «Hasta la autorización por lote…» por: el tablero, los adjuntos, la entrega y «mis pedidos» los decide la API de permisos con `DecisorPermisos` (`decisorHttp` del contrato, `/interno/permisos/visibles` y `/interno/permisos/acceso`): app saca una foto en `enSerie`, suelta la cola y pregunta; si la API no responde o responde fuera de contrato, esas pantallas quedan vacías o en 404 y stderr dice `app: permisos no decidió, se niega`. El párrafo de Auditoría y Métricas (línea 111) deja de decir «el resto de `/api/*` no depende de ella». La línea 21 suma `decidirVisibles` y `puedeAcceder` a la lista del contrato.

## 8. Migraciones, compatibilidad, seguridad y rollback

- **Sin migraciones de datos**: todo vive en memoria; nada persistido cambia de forma.
- **Compatibilidad del cable**: los `GET` de #32 (firma v1) no cambian; un app viejo que nunca llama a las rutas nuevas sigue funcionando contra una API nueva. Un app nuevo contra una API vieja recibe el 404 en las rutas nuevas → niega (pantallas vacías, 404): falla cerrada, nunca de más. Los hechos `listado` solo los emite una API nueva y solo los lee un app nuevo (los validadores de un app viejo rechazarían la lectura: `hecho_invalido` → 500 en Auditoría y Métricas, igual que hoy ante algo fuera de contrato). Los tres servicios se despliegan juntos (`front/src/levantar.ts`), así que el rollback es volver los tres a la versión anterior; no hay estado que deshacer.
- **Seguridad**: firma v2 con el hash del cuerpo (cuerpo, método, ruta y `t` atados a la firma); la versión la decide la ruta (no hay degradación por cabecera); verificación en tiempo constante (`crypto.subtle.verify`); firma antes de parsear; tope de 1 MiB leído sin cortar la conexión; toda falla es el 404 fijo sin hecho; la respuesta lleva solo `{id, rol, campos}` o `{clase}`; el decisor de app valida la vuelta con claves exactas e IDs pedidos; avisos fijos sin URL, secreto, IDs ni correos. Repetición dentro de los 60 s: solo duplica un hecho (D23). La ida lleva fichas (correos `@empresa.test` de solicitantes) solo entre procesos en `127.0.0.1`.
- **Límite conocido**: más de ~4000 pedidos superan el tope → la API da el 404 y app muestra vacío; documentado (03 D6).

## 9. Riesgos y cómo se cubren

| Riesgo | Cobertura |
|---|---|
| Un uso olvida negar ante una falla | Un solo dueño (`decisorHttp`), CA-U9; de punta a punta CA-U23, CA-U24 |
| La cola queda tomada esperando a permisos | CA-U27 (fuente y comportamiento) |
| La firma no cubre el cuerpo o acepta v1 por v2 | CA-U7, CA-U12 |
| Permisos devuelve datos de la ficha | CA-U14 y el validador de vuelta (CA-U6) |
| Cambia lo que ve alguien | CA-U19 a CA-U22, CA-U30 (equivalencia con las reglas en memoria) |
| `listado` rompe Auditoría o Métricas | CA-U10, CA-U25, CA-U26 |

## 10. Tabla CA → test

Todos usan `node:test` y `node:assert/strict`; los nombres son literales. «Igual al 404» se verifica como en `interno.e2e.test.ts` (`igualA404` contra `beto` en `GET /pedidos/P-9999/estado`). «El 404 de app» es `status 404` y texto `{"error":"no encontrado"}`. Los tests marcados *(real)* usan `levantarConPermisos()`, es decir, el proceso real de api-permisos (D24).

| CA | Archivo | Test |
|---|---|---|
| CA-U1 | `app/test/contrato/permisos.test.ts` | `CA-U1: puedeAcceder entrega: solo el solicitante con el pedido completado; los otros estados, otro empleado, admin con su email, Legales responsable y otra de Legales no` |
| CA-U2 | `app/test/contrato/permisos.test.ts` | `CA-U2: puedeAcceder adjunto coincide con camposVisibles incluye adjuntos para cada ficha y usuario, y niega sin usuario` |
| CA-U3 | `app/test/contrato/permisos.test.ts` | `CA-U3: decidirVisibles devuelve id, rol y campos de las fichas visibles en el orden recibido, sin otro_empleado ni campos vacíos, y [] sin usuario` |
| CA-U4 | `app/test/contrato/consultas.test.ts` | `CA-U4: el contrato exporta las rutas internas nuevas, el tope, el aviso del decisor, ACCESOS y RESULTADOS_ACCESO` |
| CA-U4 | `app/test/contrato/consultas.test.ts` | `CA-U4: consultas, respuestas y DecisorPermisos son uniones de tipos sin boolean (typecheck)` |
| CA-U5 | `app/test/contrato/consultas.test.ts` | `CA-U5: consultaVisibles y consultaAcceso copian la consulta válida sin claves extra y dan undefined ante cualquier pieza inválida o un id repetido` |
| CA-U6 | `app/test/contrato/consultas.test.ts` | `CA-U6: respuestaVisibles exige claves exactas, ids pedidos sin repetir, rol y campos válidos y no vacíos` |
| CA-U6 | `app/test/contrato/consultas.test.ts` | `CA-U6: respuestaAcceso acepta solo permitido o denegado, sin claves de más` |
| CA-U7 | `app/test/contrato/consultas.test.ts` | `CA-U7: firmarConCuerpo da t=<t>,f=<hex> igual a createHmac sobre v2, método, ruta, t y el SHA-256 del cuerpo, y rechaza con secreto vacío` |
| CA-U7 | `app/test/contrato/consultas.test.ts` | `CA-U7: verificarFirmaConCuerpo acepta solo el mismo método, ruta, cuerpo y secreto dentro de ±60 s y da invalida sin rechazar en cualquier otro caso` (tabla de filas `[desc, valor, método, ruta, cuerpo, ahora, secreto, esperado]`, como CA-H26) |
| CA-U7 | `app/test/contrato/consultas.test.ts` | `CA-U7: una firma v1 no vale como v2 ni una v2 como v1, y verificarFirmaConCuerpo usa crypto.subtle.verify` |
| CA-U8 | `app/test/contrato/consultas.test.ts` | `CA-U8: llamarInterno con cuerpo hace POST JSON firmado v2 sobre los bytes que recibe un node:http real, también con ñ y é, y clasifica las fallas como el GET` |
| CA-U9 | `app/test/contrato/consultas.test.ts` | `CA-U9: decisorHttp pregunta por POST y devuelve lo validado; ante cada falla y cada respuesta fuera de contrato niega con AVISO_DECISOR sin URL, secreto ni IDs` |
| CA-U10 | `app/test/contrato/consultas.test.ts` | `CA-U10: lecturaHechosPermisos acepta listado con seis claves exactas y rechaza listado con pedidoId, sin cantidad o con cantidad inválida, y acceso con cantidad` |
| CA-U11 | `api-permisos/test/consultas.e2e.test.ts` | `CA-U11: con firma v2 válida, visibles responde las decisiones en orden y acceso permitido o denegado, con los headers de siempre` |
| CA-U12 | `api-permisos/test/consultas.e2e.test.ts` | `CA-U12: sin firma, con firma v1, de otro secreto, vencida, de otro cuerpo, de otra ruta, con otro método, con query o barra final, o sin interno, las rutas nuevas dan el 404 sin hecho ni aviso` |
| CA-U12 | `api-permisos/test/paquete.test.ts` | `CA-U12: http.ts verifica las consultas con verificarFirmaConCuerpo antes de JSON.parse y no importa node:crypto` |
| CA-U13 | `api-permisos/test/consultas.e2e.test.ts` | `CA-U13: un cuerpo de TOPE_CONSULTA + 1 bytes da el 404 completo sin hecho; uno de exactamente TOPE_CONSULTA firmado da 200` |
| CA-U13 | `api-permisos/test/consultas.e2e.test.ts` | `CA-U13: JSON inválido o consulta inválida firmados dan el 404 sin hecho y un solo aviso fijo` |
| CA-U14 | `api-permisos/test/privacidad.test.ts` | `CA-U14: las consultas internas devuelven solo id, rol y campos o clase, sin correos, trampas, estados ni faltantes de las fichas recibidas` |
| CA-U15 | `api-permisos/test/consultas.e2e.test.ts` | `CA-U15: usuario null o desconocido recibe la misma respuesta byte a byte que el admin y deja un listado con usuario null y cantidad 0; en acceso, denegado` |
| CA-U16 | `api-permisos/test/consultas.e2e.test.ts` | `CA-U16: un lote deja un solo listado con la cantidad de decisiones, también vacío; una consulta puntual deja un hecho de acceso con su pedidoId; los dos se leen por /interno/permisos/hechos` |
| CA-U16 | `api-permisos/test/decision.test.ts` | `CA-U16: si el registro falla, decidirLote y decidirAcceso dan undefined y avisan una línea fija aunque la decisión fuera permitir` |
| CA-U16 | `api-permisos/test/registro.test.ts` | `CA-U16: registrar un listado guarda exactamente id, origen, en, usuario, accion y cantidad, congelado y con cursor contiguo` |
| CA-U17 | `api-permisos/test/consultas.e2e.test.ts` | `CA-U17: las consultas internas, válidas o no, no llaman a ficha ni a detalle` |
| CA-U18 | `api-permisos/test/consultas.e2e.test.ts` | `CA-U18: los GET de #32 siguen respondiendo igual y GET /interno/permisos/hechos con firma v2 da el 404` (más: toda la suite existente de `api-permisos/test/` sin cambios de expectativa) |
| CA-U19 | `app/test/servidor/permisos-decide.test.ts` | `CA-U19 (real): el tablero de cada persona de Legales sale de la API de permisos con las mismas filas que hoy; laura, beto e irene reciben el 404 sin listado; una carga deja un listado` |
| CA-U20 | `app/test/servidor/permisos-decide.test.ts` | `CA-U20 (real): mis pedidos de laura y diego trae solo los suyos ordenados; beto, irene, carla y pablo reciben []; una carga deja un listado` |
| CA-U21 | `app/test/servidor/permisos-decide.test.ts` | `CA-U21 (real): el adjunto lo descarga solo quien tomó el pedido; Legales no responsable, solicitante, otro empleado, admin y sin identidad reciben el 404; cada consulta deja su hecho y P-9999 ninguno` |
| CA-U22 | `app/test/servidor/permisos-decide.test.ts` | `CA-U22 (real): la entrega la recibe solo laura con el pedido completado; antes de completar, carla, pablo, beto, irene y sin identidad reciben el 404; cada consulta deja su hecho` |
| CA-U23 | `app/test/servidor/permisos-decide.test.ts` | `CA-U23 (real): con la API de permisos terminada, tablero y mis pedidos quedan vacíos, adjunto y entrega dan el 404, el resto responde y cada consulta avisa AVISO_DECISOR` |
| CA-U24 | `app/test/servidor/permisos-decide.test.ts` | `CA-U24: con una API de permisos fuera de contrato (clave de más, id ajeno, basura, 500), tablero y mis pedidos quedan vacíos y adjunto y entrega dan el 404` |
| CA-U25 | `app/test/servidor/permisos-decide.test.ts` | `CA-U25 (real): el listado del tablero y el de mis pedidos llegan a /api/auditoria con id, origen, en, quien, accion y cantidad, sin IDs de pedido; el filtro por pedido no los trae y métricas no los cuenta` |
| CA-U26 | `app/test/lectura/lectura.test.ts` | `CA-U26: leerNuevos acepta hechos de permisos con accion listado` |
| CA-U26 | `app/test/auditoria/auditoria.test.ts` | `CA-U26: un listado da una entrada con id, origen, en, quien, accion y cantidad, sin pedidoId, que el filtro por pedido excluye` |
| CA-U26 | `app/test/metricas/metricas.test.ts` | `CA-U26: los listado no cuentan en accesosDenegados y releerlos no cambia nada` |
| CA-U27 | `app/test/servidor/cola.test.ts` | `CA-U27: tablero, mis pedidos, adjunto y entrega esperan a permisos sin tener tomada la cola: la ficha que pide permisos sale sin esperar` |
| CA-U27 | `app/test/servidor/reglas.test.ts` | `#33: en circuito.ts nada dentro de enSerie( llama a otro servicio (espejo, fetch, permisos)` (existente; suma `/\bdecisor\b/` a la lista prohibida) |
| CA-U28 | `app/test/servidor/reglas.test.ts` | `CA-U28: app/src fuera de contrato/ no menciona camposVisibles, rolSobre, QUE_VE, decidirVisibles ni puedeAcceder` |
| CA-U29 | `app/test/servidor/permisos-decide.test.ts` | `CA-U29: iniciar y crearCircuito exigen decisor (typecheck)` |
| CA-U29 | `app/test/servidor/reglas.test.ts` | `CA-U29: main.ts arma el decisor con decisorHttp sobre el mismo destino que fuenteHechosHttp` |
| CA-U30 | `app/test/servidor/permisos-decide.test.ts` | `CA-U30 (real): para la misma secuencia, tablero, mis pedidos, adjunto y entrega de las 11 identidades dan lo mismo con la API de permisos real que con las reglas en memoria` |
| CA-U30 | suites existentes | `app/test/servidor/{legales,solicitante,adjuntos,entrega,privacidad,transversales,circuito,fusion}.test.ts` sin cambios de expectativa (salvo `cantidad` en `privacidad.test.ts`), `front/e2e/*.spec.ts` sin cambios, y `cd app && npm run demo-intake` |
| CA-U31 | `front/test/http.test.ts` | `CA-U31: POST a /interno/permisos/visibles y /interno/permisos/acceso da el 404 del front sin llamar a ningún servicio` |
| CA-U31 | `app/test/servidor/interno.test.ts` | `CA-U31: app no atiende POST /interno/permisos/visibles ni /interno/permisos/acceso: el 404 único` |
| CA-U32 | `app/test/servidor/docs.test.ts` | `CA-U32: docs/decisiones.md dice quién decide qué, la consulta por lote, por qué app manda las fichas y la tabla de controles al día` |
| CA-U32 | `app/test/servidor/docs.test.ts` | `CA-U32: app/README.md documenta el decisor de permisos y ya no dice que app decide las cuatro pantallas` |
| CA-U32 | `api-permisos/test/docs.test.ts` | `CA-U32: el README de api-permisos documenta las consultas internas con ejemplos, el tope, la firma v2 y el hecho listado` |
| CA-U33 | `app/test/servidor/permisos-decide.test.ts` | `CA-U33: las consultas que manda app llevan solo usuario y fichas de cinco claves, sin textos trampa, nombres ni bytes de adjuntos` |

Detalles de los tests:
- **CA-U1/U2/U3**: `FICHAS` y `usuarioPorId` del contrato; para CA-U1 la ficha de entrega se arma con `{ ...FICHAS.completado, estado }` para cada uno de los ocho estados, y el caso admin con `solicitantes: ['irene.blanco@empresa.test']`.
- **CA-U5**: tabla de casos inválidos como CA-H3, con una consulta base válida y una mutación por fila.
- **CA-U7**: referencia con `createHmac('sha256', secreto).update(\`v2\nPOST\n${ruta}\n${t}\n${createHash('sha256').update(cuerpo).digest('hex')}\`)`; la verificación de `crypto.subtle.verify` como CA-H19 (texto fuente de `verificarFirmaConCuerpo`).
- **CA-U8/U9**: servidores `node:http` mínimos en `127.0.0.1:0`, `tiempoMs: 200` para el modo lento; el servidor verifica con `verificarFirmaConCuerpo` sobre `req.url` y los bytes recibidos.
- **CA-U13**: el cuerpo grande se manda con `pedir` y `cuerpo: Buffer.alloc(TOPE_CONSULTA + 1, 0x20)` firmado; el de exactamente el tope es `JSON.stringify(consulta).padEnd(TOPE_CONSULTA, ' ')`.
- **CA-U19 a CA-U22, CA-U25** *(real)*: datos con `mandar`, `subir`, `accion` y, para el adjunto, un mensaje con `adjuntos: [{ nombre, tipoMime: 'text/plain', base64 }]` como `adjuntos.test.ts`; los hechos se leen con `GET /api/auditoria` como `irene`, contando las entradas `origen: 'permisos'` antes y después de cada pedido.
- **CA-U23** *(real)*: datos con la API arriba; después `await s.cortarPermisos()`; `s.avisosDecisor` crece en uno por cada consulta.
- **CA-U24 y CA-U33**: `const c = decisorCambiable(DECISOR_MEMORIA); const s = await levantar(secreto, { decisor: c.decisor })`; datos; después `c.usar(decisorHttp({ url: falso.url, secreto }))` con `levantarPermisosFalso(modo)`, un modo por vuelta (CA-U24) o `'vacio'` (CA-U33).
- **CA-U27**: la API falsa del test existente atiende además las dos rutas `POST`: antes de responder (`{"clase":"ok","visibles":[]}` o `{"clase":"denegado"}`) pide `rutaFicha('P-0001')` con `llamarInterno`; `iniciar` recibe `decisor: decisorHttp({ url: urlPermisos, secreto })`.
- **CA-U29 (typecheck)**: `// @ts-expect-error falta decisor` sobre una llamada a `iniciar` sin `decisor` dentro de una función que no se ejecuta.
- **CA-U30**: la misma secuencia (mensajes de `laura` con adjunto y de `diego`, flujo hasta completado por el responsable) en `levantar()` y en `levantarConPermisos()`, con `relojFijo()`; para cada identidad y sin identidad se compara status y texto de `GET /api/legales/tablero`, `/api/mis-pedidos`, `/api/adjuntos/{id}/0` y `/api/entregas/{id}`.
