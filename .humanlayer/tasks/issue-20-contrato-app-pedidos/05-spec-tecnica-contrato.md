---
task: issue-20-contrato-app-pedidos
type: spec-tecnica
precedencia: 03-design-discussion-contrato.md > 02-research-contrato.md > ticket.md
---

# Spec técnica · contrato de la app de pedidos

Implementa `04-spec-funcional-contrato.md`. Las decisiones D1–D21 y Q1 (resuelta: A) están en `03-design-discussion-contrato.md`. Acá van las firmas exactas, los archivos, los textos de documentación y la tabla CA → test.

## 1. Forma de los datos (resumen del 03)

Dos fronteras cruzan módulos. Para cada una se esbozaron dos formas:

- **Canal de hechos.** Forma A: `leerEventos(desdeOrden: number)` y `leerDerivaciones(desdeOrden: number)`, con dos cursores numéricos que mezcla quien lee. Forma B (**elegida**): `FuenteHechos<H>.leerDesde(cursor: Cursor | null): Promise<LecturaHechos<H>>`, con un cursor opaco `'<origen>:<n>'`. Se eligió B porque el formato del cursor tiene un solo dueño (el contrato, con `cursor` y `numeroDeCursor`), cada base tiene un solo dueño (su productor) y quien lee solo guarda un string y lo devuelve.
- **Estado del Gestor.** Forma A: un registro plano `{ estado; ruta | null; responsable | null }`, con métodos en #21. Forma B (**elegida**): `PedidoGestor` como unión por `estado` y `decidir(pedido, comando, ctx)` pura en el contrato. Se eligió B porque no admite combinaciones inválidas, las reglas existen una sola vez y el ticket exige testear transiciones e idempotencia en este issue.

## 2. Restricciones de código (valen para todos los archivos)

- TS 7.0.2 con el `tsconfig` de `intake/` (`strict`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `noUncheckedIndexedAccess`, `allowImportingTsExtensions`). No se usan `enum`, `namespace`, parameter properties ni decorators. Los imports llevan extensión `.ts` y los imports de solo tipos usan `import type`.
- `app/src/contrato/*.ts` importa solo `./*.ts` (D3, CA-C4): ni `node:*`, ni paquetes, ni `..`.
- No se usan `any`, `TODO` ni campos `boolean` en `app/src/contrato/`, ni `any` o `TODO` en `intake/src/hechos.ts` (CA-C5, CA-C6).
- No hay dependencias nuevas. Los datos ficticios usan solo `@empresa.test`. No se toca `.github/workflows/`.
- Las uniones de valores se definen como `const X = [...] as const` más `type T = (typeof X)[number]`, así hay una sola fuente para el tipo y la lista que recorren los tests.

## 3. Archivos

### Nuevos

| Archivo | Contenido |
|---|---|
| `app/package.json` | Ver §4.1 |
| `app/package-lock.json` | Lo genera `cd app && npm install` una vez |
| `app/tsconfig.json` | Copia byte a byte de `intake/tsconfig.json` |
| `app/.gitignore` | `node_modules/` |
| `app/README.md` | Ver §6.3 |
| `app/src/contrato/vocabulario.ts` | §4.2 |
| `app/src/contrato/usuarios.ts` | §4.3 |
| `app/src/contrato/hechos.ts` | §4.4 |
| `app/src/contrato/gestor.ts` | §4.5 |
| `app/src/contrato/permisos.ts` | §4.6 |
| `app/src/contrato/documentos.ts` | §4.7 |
| `app/src/contrato/ficticios.ts` | §4.8 |
| `app/src/contrato/index.ts` | `export * from './vocabulario.ts';` y lo mismo para `usuarios`, `hechos`, `gestor`, `permisos`, `documentos` y `ficticios` |
| `app/test/contrato/paquete.test.ts`, `reglas.test.ts`, `tipos.test.ts`, `ficticios.test.ts`, `hechos.test.ts`, `gestor.test.ts`, `permisos.test.ts`, `docs.test.ts` | Tabla §8 |
| `intake/src/hechos.ts` | §5.2 |
| `intake/test/hechos.test.ts`, `intake/test/hechos.e2e.test.ts` | Tabla §8 |

### Modificados

| Archivo | Cambio |
|---|---|
| `intake/src/tipos.ts` | Re-export del vocabulario (§5.1). Nada más |
| `intake/src/base.ts` | Dos funciones exportadas nuevas de solo lectura (§5.3). Nada más |
| `intake/src/store.ts` | `class Store implements FuenteHechos<HechoIntake>` y el método `leerDesde` (§5.4). Nada más |
| `intake/test/tipos.test.ts` | Suma un test (CA-C8). No cambia los existentes |
| `intake/test/docs.test.ts` | Suma un test (CA-C3, README del Intake). No cambia los existentes |
| `intake/README.md` | Un párrafo en «Estado persistente (para conectores)» (§6.4) |
| `docs/issue-workflow.md` | Perfil (§6.1) |
| `README.md` | «Estructura del repo» (§6.2) |

No se tocan otros archivos de `intake/src/` ni de `intake/test/`, ni `ESQUEMA`, ni `VERSION`, ni `.github/`.

## 4. Paquete `app/` y contrato

### 4.1 `app/package.json`

```json
{
  "name": "app",
  "private": true,
  "type": "module",
  "engines": { "node": ">=26" },
  "scripts": {
    "test": "node --test 'test/**/*.test.ts'",
    "typecheck": "tsc --noEmit"
  },
  "devDependencies": { "typescript": "7.0.2", "@types/node": "26.6.11" }
}
```

Sin `dependencies`. Si falta `"type": "module"`, el typecheck de `intake/` falla con TS1287 al seguir el import (D2).

### 4.2 `vocabulario.ts`

```ts
export const CANALES = ['correo', 'chat'] as const;
export type Canal = (typeof CANALES)[number];
export const TIPOS_PEDIDO = ['nda', 'proveedor', 'revision_documento', 'desconocido'] as const;
export type TipoPedido = (typeof TIPOS_PEDIDO)[number];
export type TipoConocido = Exclude<TipoPedido, 'desconocido'>;
export const ESTADOS_INTAKE = ['recibido', 'incompleto'] as const;
export type EstadoIntake = (typeof ESTADOS_INTAKE)[number];
export const MOTIVOS_FUSION = ['hilo', 'id_en_asunto', 'duplicado'] as const;   // id_en_asunto cubre asunto o texto
export type MotivoFusion = (typeof MOTIVOS_FUSION)[number];
export const NOMBRES_CAMPO = ['contraparte', 'proposito', 'objeto_servicio', 'plazo', 'documento_adjunto', 'tipo'] as const;
export type NombreCampo = (typeof NOMBRES_CAMPO)[number];
export const ACCIONES_INTAKE = [
  'pedido_creado', 'mensaje_asociado', 'solicitante_agregado', 'pedido_incompleto',
  'datos_completados', 'derivado_a_triage', 'posible_duplicado',
] as const;
export type AccionIntake = (typeof ACCIONES_INTAKE)[number];

export const RUTAS = ['plantilla', 'redaccion', 'revision_especializada'] as const;
export type Ruta = (typeof RUTAS)[number];
export const ESTADOS_EN_RUTA = ['en_plantilla', 'en_redaccion', 'en_revision_especializada'] as const;
export type EstadoEnRuta = (typeof ESTADOS_EN_RUTA)[number];
export const ESTADOS_GESTOR = [
  'en_triage', 'en_plantilla', 'en_redaccion', 'en_revision_especializada', 'listo_para_entrega', 'completado',
] as const;
export type EstadoGestor = (typeof ESTADOS_GESTOR)[number];
export type EstadoPedido = EstadoIntake | EstadoGestor;
export const ESTADOS_PEDIDO: readonly EstadoPedido[] = [...ESTADOS_INTAKE, ...ESTADOS_GESTOR];
export type Faltante = NombreCampo;                                   // D11: lista cerrada
export const RUTA_DE: Readonly<Record<EstadoEnRuta, Ruta>> = {
  en_plantilla: 'plantilla', en_redaccion: 'redaccion', en_revision_especializada: 'revision_especializada',
};
export const ESTADO_DE: Readonly<Record<Ruta, EstadoEnRuta>> = {
  plantilla: 'en_plantilla', redaccion: 'en_redaccion', revision_especializada: 'en_revision_especializada',
};
export function esEstadoEnRuta(e: EstadoGestor): e is EstadoEnRuta;   // ESTADOS_EN_RUTA.includes
// Sin repetidos y en el orden de NOMBRES_CAMPO. Devuelve un array nuevo.
export function normalizarFaltantes(xs: readonly Faltante[]): readonly Faltante[];
```

### 4.3 `usuarios.ts`

```ts
import type { Ruta } from './vocabulario.ts';
export type UsuarioId = string;                       // 'ana', 'carla'…: el valor de X-User
export const AREAS = ['compras', 'comercial', 'otra'] as const;
export type Area = (typeof AREAS)[number];
export const ROLES = ['solicitante', 'legales', 'empleado'] as const;
export type Rol = (typeof ROLES)[number];
interface BaseUsuario { readonly id: UsuarioId; readonly email: string; readonly nombre: string }
export type Solicitante = BaseUsuario & { readonly rol: 'solicitante'; readonly area: 'compras' | 'comercial' };
export type PersonaLegales = BaseUsuario & { readonly rol: 'legales'; readonly tarea: Ruta };   // una sola tarea (D12)
export type Empleado = BaseUsuario & { readonly rol: 'empleado'; readonly area: 'otra' };
export type Usuario = Solicitante | PersonaLegales | Empleado;
export function esDeLegales(u: Usuario): u is PersonaLegales;
```

### 4.4 `hechos.ts`

```ts
import type { AccionIntake, Canal, EstadoGestor, Faltante, MotivoFusion, NombreCampo, Ruta, TipoConocido, TipoPedido } from './vocabulario.ts';
import type { UsuarioId } from './usuarios.ts';

export const ORIGENES = ['intake', 'gestor', 'permisos'] as const;
export type Origen = (typeof ORIGENES)[number];
export type Cursor = string;                          // `${Origen}:${n}`, n entero ≥ 1. Opaco para quien lee (D9)
// Lanza RangeError si n no es un entero seguro ≥ 1: es un error del productor, no un resultado de dominio.
export function cursor(origen: Origen, n: number): Cursor;
// Acepta solo /^<origen>:[1-9][0-9]*$/ con un entero seguro. Si no, undefined.
export function numeroDeCursor(origen: Origen, c: Cursor): number | undefined;

export type LecturaHechos<H> =
  | { readonly clase: 'ok'; readonly hechos: readonly H[]; readonly cursor: Cursor | null }  // cursor: id del último; sin novedades, el que se pasó
  | { readonly clase: 'cursor_invalido' };                                                   // mal formado, de otro origen o posterior al último
export interface FuenteHechos<H> { leerDesde(desde: Cursor | null): Promise<LecturaHechos<H>> }

export interface SinContenido {
  asunto?: never; cuerpo?: never; campos?: never; adjuntos?: never; texto?: never; idOrigen?: never;
}
export const CLAVES_CONTENIDO = ['asunto', 'cuerpo', 'campos', 'adjuntos', 'texto', 'idOrigen'] as const satisfies readonly (keyof SinContenido)[];

interface BaseIntake extends SinContenido { readonly id: Cursor; readonly origen: 'intake'; readonly en: string; readonly pedidoId: string }
export type HechoIntake = BaseIntake & (
  | { readonly accion: 'pedido_creado'; readonly canal: Canal; readonly tipo: TipoPedido; readonly solicitante: string }
  | { readonly accion: 'mensaje_asociado'; readonly canal: Canal; readonly motivo: MotivoFusion; readonly confianza: number }
  | { readonly accion: 'solicitante_agregado'; readonly solicitante: string; readonly motivo: MotivoFusion; readonly confianza: number }
  | { readonly accion: 'pedido_incompleto'; readonly faltan: readonly NombreCampo[] }
  | { readonly accion: 'datos_completados'; readonly motivo: MotivoFusion; readonly completados: readonly NombreCampo[] }
  | { readonly accion: 'derivado_a_triage'; readonly tipo: TipoConocido }
  | { readonly accion: 'posible_duplicado'; readonly candidato: string; readonly confianza: number });

export type ClaveHechoIntake =
  | 'id' | 'origen' | 'en' | 'pedidoId' | 'accion'
  | 'canal' | 'tipo' | 'solicitante' | 'motivo' | 'confianza' | 'faltan' | 'completados' | 'candidato';
// Claves exactas de cada acción, base incluida. La usan los tests de privacidad del Intake y de los datos ficticios.
export const CLAVES_HECHO_INTAKE: Readonly<Record<AccionIntake, readonly ClaveHechoIntake[]>>;
//   base = ['id', 'origen', 'en', 'pedidoId', 'accion']
//   pedido_creado: base + canal, tipo, solicitante · mensaje_asociado: base + canal, motivo, confianza
//   solicitante_agregado: base + solicitante, motivo, confianza · pedido_incompleto: base + faltan
//   datos_completados: base + motivo, completados · derivado_a_triage: base + tipo
//   posible_duplicado: base + candidato, confianza

export type Actor =
  | { readonly clase: 'usuario'; readonly id: UsuarioId }
  | { readonly clase: 'modulo'; readonly modulo: 'gestor' | 'triage' };
export type CambioGestor =
  | { readonly accion: 'ingresado'; readonly tipo: TipoConocido }
  | { readonly accion: 'ruta_asignada'; readonly ruta: Ruta }
  | { readonly accion: 'tomado' } | { readonly accion: 'escalado' }
  | { readonly accion: 'datos_pedidos'; readonly faltan: readonly Faltante[] }
  | { readonly accion: 'version_subida' } | { readonly accion: 'listo' } | { readonly accion: 'completado' };
export type DatosHechoGestor = SinContenido & {
  readonly origen: 'gestor'; readonly en: string; readonly pedidoId: string; readonly requestId: string;
  readonly actor: Actor; readonly de: EstadoGestor | null; readonly a: EstadoGestor;
} & CambioGestor;
export type HechoGestor = { readonly id: Cursor } & DatosHechoGestor;   // el id lo pone quien persiste (#21)

export type HechoPermisos = SinContenido & {
  readonly id: Cursor; readonly origen: 'permisos'; readonly en: string; readonly pedidoId: string;
  readonly usuario: UsuarioId | null; readonly accion: 'acceso_permitido' | 'acceso_denegado';
};
export type Hecho = HechoIntake | HechoGestor | HechoPermisos;
```

### 4.5 `gestor.ts`

```ts
import type { EstadoEnRuta, EstadoGestor, Faltante, Ruta, TipoConocido } from './vocabulario.ts';
import type { Usuario, UsuarioId } from './usuarios.ts';
import type { DatosHechoGestor, FuenteHechos, HechoGestor } from './hechos.ts';

export interface Aplicado { readonly requestId: string; readonly huella: string }
interface BasePedidoGestor { readonly id: string; readonly tipo: TipoConocido; readonly falta: readonly Faltante[]; readonly aplicados: readonly Aplicado[] }
export type PedidoGestor = BasePedidoGestor & (
  | { readonly estado: 'en_triage' }
  | { readonly estado: EstadoEnRuta; readonly responsable: UsuarioId | null }          // null = en la cola de su ruta
  | { readonly estado: 'listo_para_entrega' | 'completado'; readonly ruta: Ruta; readonly responsable: UsuarioId });

export type ComandoGestor =
  | { readonly tipo: 'ingresar'; readonly requestId: string; readonly pedidoId: string; readonly tipoPedido: TipoConocido }
  | { readonly tipo: 'asignar_ruta'; readonly requestId: string; readonly pedidoId: string; readonly ruta: Ruta }
  | { readonly tipo: 'tomar' | 'escalar' | 'marcar_listo' | 'completar'; readonly requestId: string; readonly pedidoId: string; readonly por: UsuarioId }
  | { readonly tipo: 'pedir_datos'; readonly requestId: string; readonly pedidoId: string; readonly por: UsuarioId; readonly faltan: readonly Faltante[] }
  | { readonly tipo: 'subir_version'; readonly requestId: string; readonly pedidoId: string; readonly por: UsuarioId; readonly sha256: string; readonly bytes: number };
export type TipoComando = ComandoGestor['tipo'];
export const TIPOS_COMANDO = [
  'ingresar', 'asignar_ruta', 'tomar', 'escalar', 'pedir_datos', 'subir_version', 'marcar_listo', 'completar',
] as const satisfies readonly TipoComando[];
// En qué estados vale cada comando (chequeo 4). ingresar no está: solo crea.
export const ESTADOS_DONDE_VALE: Readonly<Record<Exclude<TipoComando, 'ingresar'>, readonly EstadoGestor[]>> = {
  asignar_ruta: ['en_triage'],
  tomar: ['en_plantilla', 'en_redaccion', 'en_revision_especializada'],
  escalar: ['en_plantilla'],
  pedir_datos: ['en_plantilla', 'en_redaccion', 'en_revision_especializada'],
  subir_version: ['en_plantilla', 'en_redaccion', 'en_revision_especializada'],
  marcar_listo: ['en_plantilla', 'en_redaccion', 'en_revision_especializada'],
  completar: ['listo_para_entrega'],
};

export type ErrorGestor =
  | { readonly error: 'pedido_inexistente' } | { readonly error: 'usuario_desconocido' } | { readonly error: 'no_es_de_legales' }
  | { readonly error: 'transicion_invalida'; readonly estado: EstadoGestor; readonly comando: TipoComando }
  | { readonly error: 'otra_tarea'; readonly tarea: Ruta; readonly ruta: Ruta }
  | { readonly error: 'ya_tomado'; readonly responsable: UsuarioId }
  | { readonly error: 'no_es_responsable' }
  | { readonly error: 'faltan_datos'; readonly falta: readonly Faltante[] }
  | { readonly error: 'request_id_reusado' };
export type Decision =
  | { readonly clase: 'aplicado'; readonly pedido: PedidoGestor; readonly hecho: DatosHechoGestor }
  | { readonly clase: 'sin_cambio'; readonly motivo: 'repetido' | 'ya_estaba'; readonly pedido: PedidoGestor }
  | ({ readonly clase: 'error' } & ErrorGestor);
export interface Contexto { readonly ahora: string; usuario(id: UsuarioId): Usuario | undefined }

// JSON.stringify de una tupla fija por tipo, sin requestId:
//   ingresar [tipo, pedidoId, tipoPedido] · asignar_ruta [tipo, pedidoId, ruta]
//   tomar|escalar|marcar_listo|completar [tipo, pedidoId, por] · pedir_datos [tipo, pedidoId, por, normalizarFaltantes(faltan)]
//   subir_version [tipo, pedidoId, por, sha256, bytes]
export function huellaDe(c: ComandoGestor): string;
export function decidir(actual: PedidoGestor | undefined, c: ComandoGestor, ctx: Contexto): Decision;

export interface Gestor extends FuenteHechos<HechoGestor> {   // lo implementa #21
  ejecutar(c: ComandoGestor): Promise<Decision>;
  cola(ruta: Ruta): Promise<readonly PedidoGestor[]>;          // en esa ruta y sin responsable, por orden de ingreso
}
```

**Algoritmo de `decidir`** (orden fijo, CA-C26). `actual`, si existe, tiene `actual.id === c.pedidoId` (lo garantiza quien llama).

1. Si `actual` tiene en `aplicados` una entrada con `c.requestId`: con `huella === huellaDe(c)` devuelve `{ clase: 'sin_cambio', motivo: 'repetido', pedido: actual }`; si no, `request_id_reusado`. La unicidad del `requestId` es por pedido.
2. `ingresar`: si `actual` existe, `sin_cambio · ya_estaba`. Si no existe y el comando no es `ingresar`, `pedido_inexistente`.
3. Comandos con `por`: `ctx.usuario(c.por)` `undefined` da `usuario_desconocido`; si no es `rol: 'legales'`, `no_es_de_legales`.
4. Si `actual.estado` no está en `ESTADOS_DONDE_VALE[c.tipo]`, `transicion_invalida` con `estado` y `comando`.
5. `tomar`: si `usuario.tarea !== RUTA_DE[estado]`, `otra_tarea { tarea, ruta }`. Si `responsable === c.por`, `sin_cambio · ya_estaba`. Si `responsable !== null`, `ya_tomado { responsable }`. El resto de los comandos con `por`: si `responsable !== c.por` (incluido `null`), `no_es_responsable`.
6. `marcar_listo` con `falta.length > 0` da `faltan_datos { falta }`. `pedir_datos` con `normalizarFaltantes(c.faltan)` igual a `falta` (elemento por elemento) da `sin_cambio · ya_estaba`.
7. Aplica. El pedido nuevo es un objeto nuevo, con `aplicados: [...actual.aplicados, { requestId, huella: huellaDe(c) }]`, y el hecho tiene `origen: 'gestor'`, `en: ctx.ahora`, `pedidoId`, `requestId`, `actor`, `de`, `a` y el `CambioGestor`.

| Comando | Pedido nuevo | Hecho (`accion`, extra) | `actor` | `de → a` |
|---|---|---|---|---|
| `ingresar` | `{ id, tipo: tipoPedido, falta: [], aplicados: [..], estado: 'en_triage' }` | `ingresado`, `tipo` | módulo `gestor` | `null → en_triage` |
| `asignar_ruta` | `estado: ESTADO_DE[ruta]`, `responsable: null` | `ruta_asignada`, `ruta` | módulo `triage` | `en_triage → ESTADO_DE[ruta]` |
| `tomar` | `responsable: por` | `tomado` | usuario `por` | `e → e` |
| `escalar` | `estado: 'en_revision_especializada'`, `responsable: null`, misma `falta` | `escalado` | usuario | `en_plantilla → en_revision_especializada` |
| `pedir_datos` | `falta: normalizarFaltantes(faltan)` | `datos_pedidos`, `faltan` (normalizada) | usuario | `e → e` |
| `subir_version` | solo `aplicados` | `version_subida` | usuario | `e → e` |
| `marcar_listo` | `estado: 'listo_para_entrega'`, `ruta: RUTA_DE[e]`, mismo `responsable` | `listo` | usuario | `e → listo_para_entrega` |
| `completar` | `estado: 'completado'`, misma `ruta` y `responsable` | `completado` | usuario | `listo_para_entrega → completado` |

`decidir` no valida `sha256` ni `bytes`: eso lo hace `RepositorioDocumentos.subirVersion`. No muta sus argumentos ni lee el reloj.

### 4.6 `permisos.ts`

```ts
import type { EstadoPedido, Faltante } from './vocabulario.ts';
import type { Usuario, UsuarioId } from './usuarios.ts';

export interface FichaEstado {
  readonly id: string; readonly estado: EstadoPedido; readonly responsable: UsuarioId | null;
  readonly falta: readonly Faltante[]; readonly solicitantes: readonly string[];   // emails, como los da el Intake
}
export interface LecturaEstado { ficha(pedidoId: string): Promise<FichaEstado | undefined> }   // la implementa #21, la consume #22
export const CAMPOS_VISIBLES = ['estado', 'responsable', 'falta', 'contenido', 'adjuntos'] as const;
export type CampoVisible = (typeof CAMPOS_VISIBLES)[number];
export const ROLES_SOBRE_PEDIDO = ['solicitante', 'otro_empleado', 'legales_responsable', 'legales_otro'] as const;
export type RolSobrePedido = (typeof ROLES_SOBRE_PEDIDO)[number];
export const QUE_VE: Readonly<Record<RolSobrePedido, readonly CampoVisible[]>> = {
  solicitante: ['estado', 'responsable', 'falta'],
  otro_empleado: [],
  legales_responsable: ['estado', 'responsable', 'falta', 'contenido', 'adjuntos'],
  legales_otro: ['estado', 'responsable', 'falta'],
};
// 1) legales y f.responsable === u.id -> legales_responsable (Q1 · A: solo el responsable actual)
// 2) legales -> legales_otro
// 3) f.solicitantes incluye u.email (comparando en minúsculas), cualquier rol -> solicitante
// 4) si no -> otro_empleado
export function rolSobre(u: Usuario, f: FichaEstado): RolSobrePedido;
// u o f undefined -> [] (404 indistinguible, niega por defecto). Si no, QUE_VE[rolSobre(u, f)].
export function camposVisibles(u: Usuario | undefined, f: FichaEstado | undefined): readonly CampoVisible[];
```

### 4.7 `documentos.ts`

```ts
import type { UsuarioId } from './usuarios.ts';
export type LinkInterno = `interno:documentos/${string}/v${number}`;   // un https:// no compila
export function linkInterno(pedidoId: string, version: number): LinkInterno;
export interface VersionDocumento {
  readonly pedidoId: string; readonly version: number; readonly sha256: string; readonly bytes: number;
  readonly subidoPor: UsuarioId; readonly en: string; readonly link: LinkInterno;
}
export type ResultadoSubida =
  | { readonly clase: 'subida'; readonly version: VersionDocumento }
  | { readonly clase: 'sin_cambio'; readonly motivo: 'repetido'; readonly version: VersionDocumento }
  | { readonly clase: 'error'; readonly error: 'contenido_vacio' | 'request_id_reusado' };
export interface RepositorioDocumentos {   // lo implementa #21 (ficticio, en memoria)
  subirVersion(p: { readonly requestId: string; readonly pedidoId: string; readonly por: UsuarioId; readonly contenido: Uint8Array }): Promise<ResultadoSubida>;
  vigente(pedidoId: string): Promise<VersionDocumento | undefined>;          // una sola vigente: la última
  historial(pedidoId: string): Promise<readonly VersionDocumento[]>;
  contenido(pedidoId: string, version: number): Promise<Uint8Array | undefined>;   // no autoriza: autoriza quien llama con camposVisibles
}
```

### 4.8 `ficticios.ts`

```ts
import type { Usuario, UsuarioId } from './usuarios.ts';
import type { EstadoPedido } from './vocabulario.ts';
import type { FichaEstado } from './permisos.ts';
import type { Hecho } from './hechos.ts';
import type { Contexto } from './gestor.ts';

export const USUARIOS: readonly Usuario[];
export function usuarioPorId(id: UsuarioId): Usuario | undefined;
export function contextoFicticio(ahora: string): Contexto;            // { ahora, usuario: usuarioPorId }
export const FICHAS: Readonly<Record<EstadoPedido, FichaEstado>>;
export const HECHOS_EJEMPLO: readonly Hecho[];                         // por origen, en orden de cursor
```

Datos (D12, todos `@empresa.test`):

| id | email | rol | área / tarea |
|---|---|---|---|
| `laura` | `laura.gomez@empresa.test` | solicitante | compras |
| `ana` | `ana.torres@empresa.test` | solicitante | compras |
| `sofia` | `sofia.paz@empresa.test` | solicitante | compras |
| `martin` | `martin.ruiz@empresa.test` | solicitante | comercial |
| `diego` | `diego.alvarez@empresa.test` | solicitante | comercial |
| `carla` | `carla.rios@empresa.test` | legales | plantilla |
| `pablo` | `pablo.medina@empresa.test` | legales | plantilla |
| `julia` | `julia.vega@empresa.test` | legales | redaccion |
| `tomas` | `tomas.leiva@empresa.test` | legales | revision_especializada |
| `beto` | `beto.sosa@empresa.test` | empleado | otra |

`FICHAS`:

| estado | id | solicitantes | responsable | falta |
|---|---|---|---|---|
| `recibido` | `P-0001` | laura | `null` | `[]` |
| `incompleto` | `P-0002` | martin | `null` | `['contraparte']` |
| `en_triage` | `P-0003` | ana | `null` | `[]` |
| `en_plantilla` | `P-0004` | laura, sofia | `carla` | `[]` |
| `en_redaccion` | `P-0005` | diego | `julia` | `[]` |
| `en_revision_especializada` | `P-0006` | sofia | `null` (escalado por carla, en cola) | `[]` |
| `listo_para_entrega` | `P-0007` | martin | `tomas` | `[]` |
| `completado` | `P-0008` | ana | `pablo` | `[]` |

`HECHOS_EJEMPLO`, la vida de `P-0004` (nda de laura), con `en` desde `2026-12-01T09:00:00.000Z` y creciente:
- intake: `intake:1` `pedido_creado` (correo, nda, laura) · `intake:2` `pedido_incompleto` (`faltan: ['contraparte']`) · `intake:3` `solicitante_agregado` (sofia, `hilo`, 1) · `intake:4` `datos_completados` (`hilo`, `['contraparte']`) · `intake:5` `derivado_a_triage` (nda);
- gestor: `gestor:1` `ingresado` (`requestId: 'intake:5'`, módulo gestor, `null → en_triage`) · `gestor:2` `ruta_asignada` plantilla (módulo triage) · `gestor:3` `tomado` (carla) · `gestor:4` `version_subida` (carla);
- permisos: `permisos:1` `acceso_permitido` (laura) · `permisos:2` `acceso_denegado` (beto).

## 5. Intake

### 5.1 `intake/src/tipos.ts`

Borrar las definiciones locales de `Canal`, `TipoPedido`, `TipoConocido`, `EstadoIntake`, `MotivoFusion`, `NombreCampo` y `AccionAuditoria`, y poner arriba:

```ts
import type { AccionIntake, Canal, EstadoIntake, MotivoFusion, NombreCampo, TipoConocido, TipoPedido } from '../../app/src/contrato/vocabulario.ts';
export type { Canal, TipoPedido, TipoConocido, EstadoIntake, MotivoFusion, NombreCampo } from '../../app/src/contrato/vocabulario.ts';
export type AccionAuditoria = AccionIntake;
```

El resto del archivo no cambia. Los demás archivos del Intake siguen importando desde `./tipos.ts`.

### 5.2 `intake/src/hechos.ts` (nuevo, puro salvo el error)

```ts
import type { HechoIntake } from '../../app/src/contrato/hechos.ts';
import { cursor } from '../../app/src/contrato/hechos.ts';
import type { EventoAuditoria } from './tipos.ts';
import { BaseIncompatible } from './base.ts';

// Arma el hecho campo por campo, con un switch exhaustivo sobre e.accion y sin spread (D8).
// No copia idOrigen. Renombra detalle.campos a faltan (pedido_incompleto) o completados (datos_completados), con copia del array.
// Si e.en o e.pedidoId no son string, si falta un campo obligatorio de la acción o tiene otro tipo, o si la acción
// no es una de las 7, lanza BaseIncompatible(`La base ${ruta} tiene un evento ilegible en eventos (orden ${orden}).`),
// sin copiar nada de la fila al mensaje.
export function aHecho(orden: number, e: EventoAuditoria, ruta: string): HechoIntake;
```

Campos obligatorios por acción (los que hoy escribe `intake.ts`): `pedido_creado` → `canal`, `tipo`, `solicitante`; `mensaje_asociado` → `canal`, `motivo`, `confianza`; `solicitante_agregado` → `solicitante`, `motivo`, `confianza`; `pedido_incompleto` → `campos`; `datos_completados` → `motivo`, `campos`; `derivado_a_triage` → `tipo` (distinto de `'desconocido'`); `posible_duplicado` → `candidato`, `confianza`.

### 5.3 `intake/src/base.ts`

```ts
// 0 si no hay eventos.
export function ultimoOrdenEventos(db: DatabaseSync): number;               // SELECT coalesce(max(orden), 0) AS n FROM eventos
// Eventos con orden > desde, en orden. Usa parsear (JSON ilegible -> BaseIncompatible).
export function eventosDesde(db: DatabaseSync, desde: number, ruta: string): { orden: number; evento: EventoAuditoria }[];
//   SELECT orden, json FROM eventos WHERE orden > ? ORDER BY orden
```

Se suma `EventoAuditoria` al `import type` de `./tipos.ts`. No cambian `ESQUEMA`, `VERSION`, `LISTAS`, `RepoSqlite` ni `leerResultado`.

### 5.4 `intake/src/store.ts`

```ts
import type { Cursor, FuenteHechos, HechoIntake, LecturaHechos } from '../../app/src/contrato/hechos.ts';
import { numeroDeCursor } from '../../app/src/contrato/hechos.ts';
import { aHecho } from './hechos.ts';
// + ultimoOrdenEventos, eventosDesde en el import de './base.ts'

class Store implements FuenteHechos<HechoIntake> {
  // … lo existente sin cambios …
  async leerDesde(desde: Cursor | null): Promise<LecturaHechos<HechoIntake>> {
    const n = desde === null ? 0 : numeroDeCursor('intake', desde);
    if (n === undefined || n > ultimoOrdenEventos(this.#db)) return { clase: 'cursor_invalido' };
    const hechos = eventosDesde(this.#db, n, this.#ruta).map(({ orden, evento }) => aHecho(orden, evento, this.#ruta));
    return { clase: 'ok', hechos, cursor: hechos.at(-1)?.id ?? desde };
  }
}
```

Solo lee. Como es `async`, un `BaseIncompatible` sale como promesa rechazada. Las filas de `eventos` solo se agregan y una tanda se ve entera o no se ve (`BEGIN IMMEDIATE`), así que leer el máximo y después las filas no pierde hechos: si entre las dos lecturas entra una tanda, se devuelve de más y el cursor es el `id` del último devuelto.

## 6. Documentación

### 6.1 `docs/issue-workflow.md` (filas del perfil)

| Clave | Valor nuevo |
|---|---|
| preparar | `cd intake && npm ci && cd ../app && npm ci` (en un paquete nuevo, `npm install` la primera vez para generar `package-lock.json`) |
| verificar | `cd intake && npm run typecheck && npm test && cd ../app && npm run typecheck && npm test` · de punta a punta: `cd intake && npm start` |
| probar la PR | `gh pr checkout <PR> && (cd intake && npm ci && npm test && npm start) && (cd app && npm ci && npm test)` |
| paquetes (fila nueva, después de `probar la PR`) | `intake/` y `app/` (la aplicación de pedidos: contrato en `app/src/contrato/`, un módulo por carpeta en `app/src/`). Cada paquete nuevo (`api-permisos/`, `front/`) tiene `package.json` con `"type": "module"`, `package-lock.json`, `npm ci`, `npm run typecheck` y `npm test`, importa el contrato con `../../app/src/contrato/index.ts`, y la PR que lo crea lo suma a `preparar`, `verificar` y `probar la PR`. Un módulo nuevo dentro de `app/src/` no toca el perfil |

El resto del perfil no cambia.

### 6.2 `README.md` raíz, «Estructura del repo»

Reemplazar las líneas de paquetes del bloque por:

```
app/             aplicación de pedidos: un paquete, un módulo por carpeta
  src/contrato/      tipos, reglas y datos ficticios que importan todos los módulos (#20)
  src/triage/        (#21, pendiente)
  src/gestor/        (#21, pendiente)
  src/notificaciones/, src/auditoria/, src/metricas/   (#23, pendiente)
intake/          pieza a construir (2)
api-permisos/    API de permisos obligatoria (3): paquete aparte que importa app/src/contrato (#22)
front/           front de pedidos: paquete aparte (#24, pendiente)
metricas/        cómo sabemos si funciona (4)
```

Las líneas de `docs/` quedan igual.

### 6.3 `app/README.md`

Secciones cortas: qué es (`app/` es la aplicación de pedidos; hoy solo tiene el contrato), comandos (`npm ci`, `npm run typecheck`, `npm test`), qué exporta `src/contrato/index.ts` (vocabulario, usuarios, hechos con `leerDesde`/`cursor`/`numeroDeCursor`, `decidir`/`huellaDe`, `camposVisibles`/`QUE_VE`, `RepositorioDocumentos`, datos ficticios `empresa.test`), cómo lo importa un paquete hermano (`import { decidir } from '../../app/src/contrato/index.ts'`, con `"type": "module"`), y las reglas: el contrato no importa nada fuera de su carpeta, los hechos nunca llevan contenido, `camposVisibles` vacío equivale a 404 y solo el responsable actual ve el contenido.

### 6.4 `intake/README.md`

En «Estado persistente (para conectores)», después de la viñeta de `leerResultado()`, sumar:

> - `leerDesde(cursor)` expone los eventos del Intake como hechos del contrato (`FuenteHechos<HechoIntake>`, en `app/src/contrato/`). Con `null` lee desde el principio; devuelve `{ clase: 'ok', hechos, cursor }`, y el `cursor` se guarda para la próxima vez (sin novedades vuelve el mismo). Un cursor mal formado, de otro origen o posterior al último evento da `{ clase: 'cursor_invalido' }`. Los hechos no llevan asunto, cuerpo, valores de campos, adjuntos ni `idOrigen`, y leer no escribe en la base.

## 7. Migraciones, compatibilidad y seguridad

- **Migraciones: ninguna.** `ESQUEMA` y `VERSION = 2` no cambian, y `leerDesde` solo lee. Una base creada antes de este cambio funciona igual. Un rollback del código deja la base intacta.
- **Compatibilidad del Intake.** Los tipos re-exportados son idénticos a los de hoy (mismos miembros). Los métodos existentes del Store no cambian. CA-C32 lo fija.
- **Privacidad.** Los hechos se arman campo por campo (sin spread), `SinContenido` tipa como `never` las claves de contenido, y los tests usan cadenas trampa (CA-C15). `BaseIncompatible` no copia datos de la fila.
- **Permisos.** `camposVisibles` niega por defecto (`undefined` → `[]`), el 404 no distingue inexistente de prohibido, y solo el responsable actual ve contenido y adjuntos (Q1 · A). `RepositorioDocumentos.contenido` no autoriza: quien llama tiene que pasar antes por `camposVisibles`.
- **Sin enlaces públicos.** `LinkInterno` no admite `https://`.
- **Superficie.** El contrato no importa `node:*` ni paquetes. No hay dependencias nuevas, y los datos son ficticios `@empresa.test`.

## 8. Tabla CA → test

Todos los tests usan `node:test` y `node:assert/strict`. El nombre empieza con el CA. Los «(typecheck)» llevan `@ts-expect-error` y fallan en `npm run typecheck` si el error de tipos desaparece.

| CA | Archivo | Test |
|---|---|---|
| CA-C1 | `app/test/contrato/paquete.test.ts` | `CA-C1: app/package.json es ESM, pide node >=26, no tiene dependencies y sus devDependencies son las de intake` |
| CA-C1 | `app/test/contrato/paquete.test.ts` | `CA-C1: existen package-lock.json y .gitignore con node_modules/, y tsconfig.json es igual al de intake` |
| CA-C2 | `app/test/contrato/docs.test.ts` | `CA-C2: el perfil de issue-workflow.md tiene preparar, verificar y probar la PR de intake y app, y la fila paquetes` |
| CA-C3 | `app/test/contrato/docs.test.ts` | `CA-C3: el README raíz ubica app/src/contrato, los módulos de #21 y #23, api-permisos/ y front/` |
| CA-C3 | `app/test/contrato/paquete.test.ts` | `CA-C3: app/README.md explica qué exporta el contrato y cómo importarlo desde un paquete hermano` |
| CA-C3 | `intake/test/docs.test.ts` | `CA-C3: el README del Intake documenta leerDesde, cursor_invalido y que los hechos no llevan contenido` |
| CA-C4 | `app/test/contrato/reglas.test.ts` | `CA-C4: los archivos de src/contrato solo importan ./*.ts de la misma carpeta` |
| CA-C4 | `app/test/contrato/reglas.test.ts` | `CA-C4: index.ts re-exporta todos los archivos de src/contrato` |
| CA-C5 | `app/test/contrato/reglas.test.ts` | `CA-C5: src/contrato no contiene any, TODO, enum, namespace ni boolean` |
| CA-C5 | `intake/test/hechos.test.ts` | `CA-C5: src/hechos.ts no contiene any ni TODO` |
| CA-C6 | `app/test/contrato/tipos.test.ts` | `CA-C6: estados, rutas, roles, áreas, orígenes y faltantes rechazan valores fuera del conjunto (typecheck)` |
| CA-C6 | `app/test/contrato/tipos.test.ts` | `CA-C6: PedidoGestor y Usuario rechazan combinaciones inválidas (typecheck)` |
| CA-C6 | `app/test/contrato/tipos.test.ts` | `CA-C6: los hechos de los tres orígenes rechazan claves de contenido (typecheck)` |
| CA-C6 | `app/test/contrato/tipos.test.ts` | `CA-C6: todo ComandoGestor exige requestId y los resultados son uniones por clase (typecheck)` |
| CA-C7 | `app/test/contrato/tipos.test.ts` | `CA-C7: las listas no tienen repetidos, ESTADOS_PEDIDO son 2 + 6 y RUTA_DE y ESTADO_DE son inversas` |
| CA-C8 | `intake/test/tipos.test.ts` | `CA-C8: tipos.ts re-exporta el vocabulario del contrato y no lo redefine (typecheck y fuente)` |
| CA-C9 | `app/test/contrato/ficticios.test.ts` | `CA-C9: USUARIOS tiene 5 solicitantes, 4 de Legales con su tarea y 1 empleado, con ids y emails únicos de empresa.test` |
| CA-C9 | `app/test/contrato/ficticios.test.ts` | `CA-C9: usuarioPorId encuentra a carla y devuelve undefined para un id desconocido` |
| CA-C10 | `app/test/contrato/ficticios.test.ts` | `CA-C10: FICHAS tiene una ficha coherente por estado de pedido` |
| CA-C10 | `app/test/contrato/ficticios.test.ts` | `CA-C10: HECHOS_EJEMPLO tiene cursores contiguos por origen, sin claves de contenido y con de/a encadenados` |
| CA-C11 | `app/test/contrato/hechos.test.ts` | `CA-C11: cursor y numeroDeCursor van y vuelven` |
| CA-C11 | `app/test/contrato/hechos.test.ts` | `CA-C11: numeroDeCursor rechaza cursores mal formados o de otro origen` |
| CA-C11 | `app/test/contrato/hechos.test.ts` | `CA-C11: cursor lanza RangeError con n que no es entero ≥ 1` |
| CA-C12 | `intake/test/hechos.test.ts` | `CA-C12: con la base vacía, leerDesde(null) devuelve ok sin hechos y cursor null` |
| CA-C12 | `intake/test/hechos.test.ts` | `CA-C12: leerDesde(null) devuelve un hecho por evento, en orden, con cursor = id del último` |
| CA-C12 | `intake/test/hechos.test.ts` | `CA-C12: leerDesde no escribe en la base y user_version sigue en 2` |
| CA-C12 | `intake/test/hechos.test.ts` | `CA-C12: el Store cumple FuenteHechos<HechoIntake> (typecheck)` |
| CA-C13 | `intake/test/hechos.test.ts` | `CA-C13: leer desde el último cursor devuelve solo lo nuevo` |
| CA-C13 | `intake/test/hechos.test.ts` | `CA-C13: sin novedades devuelve hechos vacíos y el mismo cursor, y leer no consume` |
| CA-C14 | `intake/test/hechos.test.ts` | `CA-C14: un cursor mal formado, de otro origen o posterior al último da cursor_invalido sin rechazar` |
| CA-C15 | `intake/test/hechos.test.ts` | `CA-C15: los hechos no contienen asunto, cuerpo, valores de campos ni nombres de adjuntos` |
| CA-C15 | `intake/test/hechos.test.ts` | `CA-C15: cada hecho tiene exactamente las claves de su acción y faltan/completados son nombres de campo` |
| CA-C16 | `intake/test/hechos.test.ts` | `CA-C16: aHecho mapea las 7 acciones con los datos de su evento` |
| CA-C16 | `intake/test/hechos.e2e.test.ts` | `CA-C16: sobre la bandeja de demo hay un hecho por evento, en orden, y los derivado_a_triage coinciden con las derivaciones` |
| CA-C16 | `intake/test/hechos.e2e.test.ts` | `CA-C13: sobre la bandeja de demo, leer en dos tandas da lo mismo que leer todo` |
| CA-C17 | `intake/test/hechos.test.ts` | `CA-C17: un evento sin campo obligatorio, con acción desconocida o JSON ilegible rechaza con BaseIncompatible sin contenido en el mensaje` |
| CA-C18 | `app/test/contrato/gestor.test.ts` | `CA-C18: <origen> + <comando> → <destino>` (un test por fila de la tabla de CA-C18, generado con `for` desde una tabla literal del test) |
| CA-C19 | `app/test/contrato/gestor.test.ts` | `CA-C19: tomar, pedir_datos y subir_version no cambian el estado y el hecho tiene de === a` |
| CA-C20 | `app/test/contrato/gestor.test.ts` | `CA-C20: <estado> + <comando> da transicion_invalida` (un test por par inválido, generado con `for` desde una matriz literal escrita en el test, no derivada de `ESTADOS_DONDE_VALE`) |
| CA-C21 | `app/test/contrato/gestor.test.ts` | `CA-C21: usuario_desconocido, no_es_de_legales, otra_tarea, ya_tomado y no_es_responsable` |
| CA-C21 | `app/test/contrato/gestor.test.ts` | `CA-C21: tomar lo propio e ingresar lo existente dan sin_cambio ya_estaba; lo inexistente da pedido_inexistente` |
| CA-C22 | `app/test/contrato/gestor.test.ts` | `CA-C22: escalar deja el pedido en la cola de revisión; carla no puede tomarlo y tomas sí` |
| CA-C23 | `app/test/contrato/gestor.test.ts` | `CA-C23: pedir_datos normaliza, repetirlo da ya_estaba, [] borra y marcar_listo con falta da faltan_datos` |
| CA-C24 | `app/test/contrato/gestor.test.ts` | `CA-C24: <comando> repetido con el mismo requestId da sin_cambio repetido y el mismo pedido` (uno por tipo de comando, con `deepEqual` y otro `ctx.ahora`) |
| CA-C24 | `app/test/contrato/gestor.test.ts` | `CA-C24: un requestId repetido después de que el pedido avanzó sigue siendo repetido` |
| CA-C24 | `app/test/contrato/gestor.test.ts` | `CA-C24: el mismo requestId con otro contenido da request_id_reusado` |
| CA-C24 | `app/test/contrato/gestor.test.ts` | `CA-C24: huellaDe ignora requestId y el orden de faltan` |
| CA-C25 | `app/test/contrato/gestor.test.ts` | `CA-C25: decidir nunca lanza, no muta sus argumentos y es determinista en todo estado × comando × usuario` |
| CA-C26 | `app/test/contrato/gestor.test.ts` | `CA-C26: con varias reglas violadas devuelve el primer error del orden fijo` |
| CA-C27 | `app/test/contrato/permisos.test.ts` | `CA-C27: QUE_VE coincide celda por celda con la tabla de docs/decisiones.md` |
| CA-C28 | `app/test/contrato/permisos.test.ts` | `CA-C28: camposVisibles por rol: responsable, otra de Legales, solicitante, solicitante de otro pedido y otro empleado` |
| CA-C28 | `app/test/contrato/permisos.test.ts` | `CA-C28: usuario o ficha undefined dan [] igual que otro empleado` |
| CA-C29 | `app/test/contrato/permisos.test.ts` | `CA-C29: sin responsable nadie de Legales ve contenido; después de escalar carla no lo ve y tomas, al tomarlo, sí` |
| CA-C30 | `app/test/contrato/tipos.test.ts` | `CA-C30: RepositorioDocumentos tiene una vigente, link interno y resultados como valores (typecheck)` |
| CA-C30 | `app/test/contrato/tipos.test.ts` | `CA-C30: linkInterno arma interno:documentos/<pedido>/v<n>` |
| CA-C31 | `app/test/contrato/tipos.test.ts` | `CA-C31: las interfaces entre módulos devuelven Promise y una LecturaEstado en memoria sobre FICHAS funciona` |
| CA-C32 | `intake/test/**` (suite completa) | Los 297 tests existentes sin modificar, más `cd intake && npm run typecheck`; la tarea final verifica con `git diff` que no se cambió ningún test existente, ni `ESQUEMA` ni `VERSION` |

Ningún CA queda sin test.
