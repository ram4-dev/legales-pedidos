---
task: issue-20-contrato-app-pedidos
type: design-discussion
repo: ram4-dev/legales-pedidos
branch: agent/issue-20-app-de-pedidos-contrato-estructura-tipos-q4cp
sha: 9e8a1b7c32f0a99f9ecebbb7d82d7fcd123439af
---

# Design discussion · contrato de la app de pedidos

## Summary of change request
Un contrato en código que importan los módulos que vienen después (#21 Triage y Gestor, #22 API de permisos, #23 notificaciones, auditoría y métricas, #24 front). Incluye la estructura del repo y el perfil de verificación, los tipos del dominio posteriores al Intake (estado y ruta del Gestor, usuarios y roles, comandos con resultados como valores y `requestId`, lectura de estado para la API, repositorio de documentos), un canal de hechos con cursor (con el método nuevo del Intake) y datos ficticios `empresa.test` compartidos. El contrato no implementa ningún módulo.

## Current State
- Solo existe el Intake. Recibe correo y chat, arma pedidos con ID `P-0001`, los deja «recibido» o «incompleto», avisa qué falta y deja eventos de auditoría y derivaciones a Triage en su propia base.
- Si otro módulo quiere enterarse de lo que pasó, tiene que leer la base entera del Intake. No hay forma de pedir «lo nuevo desde la última vez».
- Los estados del Gestor, las rutas, las personas de Legales y la tabla «Qué ve cada uno» existen solo en los documentos y en el diagrama.
- Hay un solo paquete npm (`intake/`) y el perfil solo sabe preparar y verificar ese paquete.

## Desired End State
- Un paquete `app/` contiene el contrato en `app/src/contrato/`. #21 y #23 suman ahí sus módulos (`app/src/triage`, `app/src/gestor`, `app/src/notificaciones`, `app/src/auditoria`, `app/src/metricas`). `api-permisos/` y `front/` son paquetes aparte que importan el contrato con una ruta relativa.
- Cualquier módulo lee los hechos de otro con `leerDesde(cursor)`, recibe solo lo nuevo y un cursor para la próxima vez, y nunca ve asunto, cuerpo, valores de campos ni adjuntos.
- Las reglas del Gestor (qué comando vale en qué estado, quién puede hacerlo y qué pasa al reintentar) están escritas una sola vez, como una función pura con tests. #21 las usa y no las reescribe.
- La tabla «Qué ve cada uno» es una función pura, y la API de permisos responde 404 cuando esa función devuelve la lista vacía.
- El perfil dice cómo preparar, verificar y probar la PR de `intake/` y de `app/`, y qué tiene que agregar cada paquete nuevo.

## What we're not doing
- No se implementan el Triage, el Gestor con persistencia, la API HTTP, las notificaciones, la auditoría, las métricas ni el front. Solo sus interfaces, más la función pura de transiciones y la de visibilidad, que el ticket pide testear.
- No cambia el esquema SQLite del Intake ni su `VERSION`: no hay tablas, columnas, índices ni migraciones nuevas.
- No se exponen los avisos del Intake (`Aviso.texto`) ni sus fusiones como hechos (ver D7).
- No hay workspaces de npm, dependencias nuevas, CI (el repo no tiene `.github/workflows/`), login real ni servicios externos.
- No se migran los tests existentes del Intake a los datos ficticios nuevos. Quedan disponibles para los que vengan.

## Proposed End State Architecture

### 1. Forma de los datos (antes que nada)

Las dos fronteras que cruzan módulos son el canal de hechos y el estado del Gestor. Para cada una se esbozaron dos formas.

**Canal de hechos**

| | Forma A · tablas del Intake expuestas | Forma B · fuente genérica con cursor opaco (**elegida**) |
|---|---|---|
| Firma | `leerEventos(desdeOrden: number): EventoAuditoria[]` y `leerDerivaciones(desdeOrden: number): Derivacion[]` | `FuenteHechos<H>.leerDesde(cursor: Cursor \| null): Promise<LecturaHechos<H>>` |
| Cursor | Dos números, uno por tabla. Quien lee los guarda y los mezcla | Un string `'<origen>:<n>'` que es el `id` del último hecho leído. Quien lee no lo interpreta |
| Orden | No hay orden total entre las dos tablas (cada una tiene su propio rowid) | Total: sale solo de `eventos.orden` (D6) |
| Detalle | `DetalleEvento` con todas las claves opcionales, incluido `idOrigen` | Unión discriminada por `accion`, con solo los campos de esa acción |
| Qué tiene que saber quien lee | Las tablas, el formato del JSON y cómo mezclar los dos cursores | Nada del dueño: la misma interfaz para el Intake, el Gestor y la API |

Se elige B porque deja un solo dueño del formato del cursor (el contrato, con `cursor()` y `numeroDeCursor()`) y un solo dueño de cada base (su productor). También porque quien lee sabe menos: guarda un string y lo devuelve.

**Estado del Gestor**

| | Forma A · registro plano y métodos en #21 | Forma B · unión por estado y `decidir` puro en el contrato (**elegida**) |
|---|---|---|
| Registro | `{ estado: EstadoGestor; ruta: Ruta \| null; responsable: UsuarioId \| null }`: se pueden armar combinaciones inválidas (completado sin responsable, en triage con ruta) | Unión por `estado`: cada estado lleva exactamente sus campos |
| Reglas | `tomar()`, `escalar()`… como métodos de la implementación de #21. El contrato no puede testearlas | `decidir(pedido, comando, ctx): Decision`, pura, en el contrato. #21 persiste y publica |
| Idempotencia | Cada implementación la resuelve a su manera | Dentro de `decidir`: el pedido guarda los `requestId` aplicados con su huella |
| Test del contrato | Imposible sin implementar el Gestor | Tabla de estado × comando, y reintento con `deepEqual` |

Se elige B porque el registro es el único dueño de su estado, las reglas existen una sola vez y el ticket exige testear las transiciones y la idempotencia en este issue.

### 2. Tipos (esbozo de firmas)

```ts
// app/src/contrato/vocabulario.ts: vocabulario común. intake/src/tipos.ts lo re-exporta (D5).
export type Canal = 'correo' | 'chat';
export type TipoPedido = 'nda' | 'proveedor' | 'revision_documento' | 'desconocido';
export type TipoConocido = Exclude<TipoPedido, 'desconocido'>;
export type EstadoIntake = 'recibido' | 'incompleto';
export type MotivoFusion = 'hilo' | 'id_en_asunto' | 'duplicado';
export type NombreCampo = 'contraparte' | 'proposito' | 'objeto_servicio' | 'plazo' | 'documento_adjunto' | 'tipo';
export type AccionIntake = 'pedido_creado' | 'mensaje_asociado' | 'solicitante_agregado' | 'pedido_incompleto'
  | 'datos_completados' | 'derivado_a_triage' | 'posible_duplicado';
export type Ruta = 'plantilla' | 'redaccion' | 'revision_especializada';
export type EstadoEnRuta = 'en_plantilla' | 'en_redaccion' | 'en_revision_especializada';
export type EstadoGestor = 'en_triage' | EstadoEnRuta | 'listo_para_entrega' | 'completado';
export type EstadoPedido = EstadoIntake | EstadoGestor;          // lo que ve quien consulta
export type Faltante = NombreCampo;                               // D11
export const RUTA_DE: Readonly<Record<EstadoEnRuta, Ruta>>;
export const ESTADO_DE: Readonly<Record<Ruta, EstadoEnRuta>>;

// usuarios.ts
export type UsuarioId = string;                                   // 'ana', 'carla'…: el valor de X-User
export type Area = 'compras' | 'comercial' | 'otra';
interface BaseUsuario { id: UsuarioId; email: string; nombre: string }
export type Usuario =
  | BaseUsuario & { rol: 'solicitante'; area: 'compras' | 'comercial' }
  | BaseUsuario & { rol: 'legales'; tarea: Ruta }                  // una sola tarea (D10)
  | BaseUsuario & { rol: 'empleado'; area: 'otra' };

// hechos.ts
export type Origen = 'intake' | 'gestor' | 'permisos';
export type Cursor = string;                                      // `${Origen}:${n}`, n ≥ 1. Opaco para quien lee
export function cursor(origen: Origen, n: number): Cursor;
export function numeroDeCursor(origen: Origen, c: Cursor): number | undefined;   // undefined = mal formado u otro origen
export type LecturaHechos<H> =
  | { clase: 'ok'; hechos: readonly H[]; cursor: Cursor | null }  // cursor = id del último; sin novedades, el mismo que se pasó
  | { clase: 'cursor_invalido' };                                 // mal formado, de otro origen o posterior al último
export interface FuenteHechos<H> { leerDesde(desde: Cursor | null): Promise<LecturaHechos<H>> }

interface SinContenido { asunto?: never; cuerpo?: never; campos?: never; adjuntos?: never; texto?: never; idOrigen?: never }
interface BaseIntake extends SinContenido { id: Cursor; origen: 'intake'; en: string; pedidoId: string }
export type HechoIntake = BaseIntake & (
  | { accion: 'pedido_creado'; canal: Canal; tipo: TipoPedido; solicitante: string }
  | { accion: 'mensaje_asociado'; canal: Canal; motivo: MotivoFusion; confianza: number }
  | { accion: 'solicitante_agregado'; solicitante: string; motivo: MotivoFusion; confianza: number }
  | { accion: 'pedido_incompleto'; faltan: readonly NombreCampo[] }
  | { accion: 'datos_completados'; motivo: MotivoFusion; completados: readonly NombreCampo[] }
  | { accion: 'derivado_a_triage'; tipo: TipoConocido }
  | { accion: 'posible_duplicado'; candidato: string; confianza: number });

export type Actor = { clase: 'usuario'; id: UsuarioId } | { clase: 'modulo'; modulo: 'gestor' | 'triage' };
export type CambioGestor =
  | { accion: 'ingresado'; tipo: TipoConocido } | { accion: 'ruta_asignada'; ruta: Ruta }
  | { accion: 'tomado' } | { accion: 'escalado' } | { accion: 'datos_pedidos'; faltan: readonly Faltante[] }
  | { accion: 'version_subida' } | { accion: 'listo' } | { accion: 'completado' };
export type DatosHechoGestor = SinContenido & { origen: 'gestor'; en: string; pedidoId: string; requestId: string;
  actor: Actor; de: EstadoGestor | null; a: EstadoGestor } & CambioGestor;
export type HechoGestor = { id: Cursor } & DatosHechoGestor;     // el id lo pone quien persiste

export type HechoPermisos = SinContenido & { id: Cursor; origen: 'permisos'; en: string; pedidoId: string;
  usuario: UsuarioId | null; accion: 'acceso_permitido' | 'acceso_denegado' };
export type Hecho = HechoIntake | HechoGestor | HechoPermisos;

// gestor.ts
interface BasePedidoGestor { id: string; tipo: TipoConocido; falta: readonly Faltante[]; aplicados: readonly Aplicado[] }
export interface Aplicado { requestId: string; huella: string }
export type PedidoGestor = BasePedidoGestor & (
  | { estado: 'en_triage' }
  | { estado: EstadoEnRuta; responsable: UsuarioId | null }       // null = en la cola de su ruta
  | { estado: 'listo_para_entrega' | 'completado'; ruta: Ruta; responsable: UsuarioId });

export type ComandoGestor =
  | { tipo: 'ingresar'; requestId: string; pedidoId: string; tipoPedido: TipoConocido }   // por cada derivado_a_triage
  | { tipo: 'asignar_ruta'; requestId: string; pedidoId: string; ruta: Ruta }             // Triage
  | { tipo: 'tomar' | 'escalar' | 'marcar_listo' | 'completar'; requestId: string; pedidoId: string; por: UsuarioId }
  | { tipo: 'pedir_datos'; requestId: string; pedidoId: string; por: UsuarioId; faltan: readonly Faltante[] }
  | { tipo: 'subir_version'; requestId: string; pedidoId: string; por: UsuarioId; sha256: string; bytes: number };

export type ErrorGestor =
  | { error: 'pedido_inexistente' } | { error: 'usuario_desconocido' } | { error: 'no_es_de_legales' }
  | { error: 'transicion_invalida'; estado: EstadoGestor; comando: ComandoGestor['tipo'] }
  | { error: 'otra_tarea'; tarea: Ruta; ruta: Ruta } | { error: 'ya_tomado'; responsable: UsuarioId }
  | { error: 'no_es_responsable' } | { error: 'faltan_datos'; falta: readonly Faltante[] }
  | { error: 'request_id_reusado' };
export type Decision =
  | { clase: 'aplicado'; pedido: PedidoGestor; hecho: DatosHechoGestor }
  | { clase: 'sin_cambio'; motivo: 'repetido' | 'ya_estaba'; pedido: PedidoGestor }
  | ({ clase: 'error' } & ErrorGestor);
export interface Contexto { ahora: string; usuario(id: UsuarioId): Usuario | undefined }
export function decidir(actual: PedidoGestor | undefined, c: ComandoGestor, ctx: Contexto): Decision;

export interface Gestor extends FuenteHechos<HechoGestor> {      // lo implementa #21
  ejecutar(c: ComandoGestor): Promise<Decision>;
  cola(ruta: Ruta): Promise<readonly PedidoGestor[]>;             // tomables: en esa ruta y sin responsable, por orden de ingreso
}

// permisos.ts
export interface FichaEstado { id: string; estado: EstadoPedido; responsable: UsuarioId | null;
  falta: readonly Faltante[]; solicitantes: readonly string[] }  // solicitantes: emails, como los da el Intake
export interface LecturaEstado { ficha(pedidoId: string): Promise<FichaEstado | undefined> }
export type CampoVisible = 'estado' | 'responsable' | 'falta' | 'contenido' | 'adjuntos';
export type RolSobrePedido = 'solicitante' | 'otro_empleado' | 'legales_responsable' | 'legales_otro';
export const QUE_VE: Readonly<Record<RolSobrePedido, readonly CampoVisible[]>>;               // la tabla, literal
export function rolSobre(u: Usuario, f: FichaEstado): RolSobrePedido;
export function camposVisibles(u: Usuario | undefined, f: FichaEstado | undefined): readonly CampoVisible[];  // [] => 404

// documentos.ts
export type LinkInterno = `interno:documentos/${string}/v${number}`;   // no hay forma de tipar un https://
export interface VersionDocumento { pedidoId: string; version: number; sha256: string; bytes: number;
  subidoPor: UsuarioId; en: string; link: LinkInterno }
export type ResultadoSubida =
  | { clase: 'subida'; version: VersionDocumento }
  | { clase: 'sin_cambio'; motivo: 'repetido'; version: VersionDocumento }
  | { clase: 'error'; error: 'contenido_vacio' | 'request_id_reusado' };
export interface RepositorioDocumentos {                          // lo implementa #21 (ficticio, en memoria)
  subirVersion(p: { requestId: string; pedidoId: string; por: UsuarioId; contenido: Uint8Array }): Promise<ResultadoSubida>;
  vigente(pedidoId: string): Promise<VersionDocumento | undefined>;          // una sola vigente: la última
  historial(pedidoId: string): Promise<readonly VersionDocumento[]>;
  contenido(pedidoId: string, version: number): Promise<Uint8Array | undefined>;   // no autoriza: autoriza quien llama con camposVisibles
}
```

### 3. Máquina de estados del Gestor (lo que fija `decidir`)

```mermaid
stateDiagram-v2
  [*] --> en_triage: ingresar (Intake derivó)
  en_triage --> en_plantilla: asignar_ruta plantilla
  en_triage --> en_redaccion: asignar_ruta redaccion
  en_triage --> en_revision_especializada: asignar_ruta revision_especializada
  en_plantilla --> en_revision_especializada: escalar (responsable, vuelve a la cola sin responsable)
  en_plantilla --> listo_para_entrega: marcar_listo
  en_redaccion --> listo_para_entrega: marcar_listo
  en_revision_especializada --> listo_para_entrega: marcar_listo
  listo_para_entrega --> completado: completar (entregado)
```

`tomar`, `pedir_datos` y `subir_version` no cambian `estado`: cambian `responsable`, `falta` o nada (el hecho igual se publica con `de === a`). El orden de los chequeos es fijo y está en la spec:

1. `requestId` ya aplicado con la misma huella: `sin_cambio · repetido`. Con otra huella: `request_id_reusado`.
2. El pedido no existe: `pedido_inexistente`. Solo `ingresar` crea; `ingresar` sobre un pedido existente da `sin_cambio · ya_estaba`.
3. Comandos de persona: usuario desconocido (`usuario_desconocido`) o que no es de Legales (`no_es_de_legales`).
4. Comando que no vale en ese estado: `transicion_invalida`.
5. `tomar`: si la tarea no es la de la ruta, `otra_tarea`. Si ya lo tomó otro, `ya_tomado`. Si lo tomó él mismo, `sin_cambio · ya_estaba`. El resto de los comandos de persona exige ser el responsable (`no_es_responsable`).
6. `marcar_listo` con `falta` no vacía: `faltan_datos`. `pedir_datos` con la misma lista: `sin_cambio · ya_estaba`. `pedir_datos` con `[]` borra lo que faltaba.
7. Si pasa todos los chequeos: `aplicado`, con el pedido nuevo (`aplicados` suma `{requestId, huella}`) y el hecho sin `id`.

### 4. Diagrama de dependencias

```mermaid
flowchart LR
  subgraph app["app/ (un paquete)"]
    C["src/contrato/ · tipos, decidir, camposVisibles, ficticios"]
    T["src/triage, src/gestor (#21)"] --> C
    N["src/notificaciones, auditoria, metricas (#23)"] --> C
  end
  I["intake/ · Store.leerDesde"] -->|import relativo| C
  P["api-permisos/ (#22)"] -->|import relativo| C
  F["front/ (#24)"] --> C
  C -.->|no importa nada fuera de contrato/ ni node:*| X(( ))
```

Archivos nuevos o tocados: `app/{package.json,package-lock.json,tsconfig.json,.gitignore,README.md}`, `app/src/contrato/{index,vocabulario,usuarios,hechos,gestor,permisos,documentos,ficticios}.ts`, `app/test/contrato/*.test.ts`, `intake/src/tipos.ts` (re-export), `intake/src/hechos.ts` (de evento a hecho, puro), `intake/src/store.ts` (`leerDesde`), `intake/test/hechos.test.ts`, `docs/issue-workflow.md`, `README.md` (estructura).

## Decisiones tomadas

- **D1 · Dónde vive el contrato: `app/src/contrato/`, dentro de un paquete `app/` que crea este issue** (Forma 2). La otra opción era un paquete `contrato/` en la raíz más un esqueleto `app/`, que suma un paquete y un `npm ci` sin dar nada a cambio. Motivo: `docs/decisiones.md` dice «una aplicación con módulos». #21 y #23 trabajan en paralelo en carpetas distintas de `app/src/` sin pelearse por crear `app/package.json`. La API, que es un servicio aparte, importa solo `app/src/contrato/index.ts`, nunca `gestor/`. Un test del contrato verifica que `src/contrato/` no importa nada fuera de sí mismo.
- **D2 · `app/package.json` con `"type": "module"`, el mismo `tsconfig` que `intake/` y los mismos `devDependencies` (`typescript 7.0.2`, `@types/node 26.6.11`), con scripts `typecheck` y `test` iguales.** Evidencia (prototipo descartable p1, ya borrado): con `"type":"module"` en `app/`, el `tsc --noEmit` de `intake/` sigue el import `../../app/src/contrato/*.ts` y pasa, y `node --test` lo ejecuta (1/1). Sin ese `package.json`, da TS1287. Una `Ruta` inválida falla en el typecheck de `intake/`, así que el chequeo cruza la carpeta.
- **D3 · Lo que está en `app/src/contrato/` no importa `node:*` ni paquetes.** Motivo: así el typecheck y los tests de `intake/` no dependen de `app/node_modules`, y alcanza con `cd intake && npm ci`. La huella del `requestId` es un string canónico armado campo por campo, sin `crypto`. El `sha256` del documento lo calcula quien llama.
- **D4 · Perfil.** preparar: `cd intake && npm ci && cd ../app && npm ci`. verificar: `cd intake && npm run typecheck && npm test && cd ../app && npm run typecheck && npm test` · de punta a punta: `cd intake && npm start`. probar la PR: `gh pr checkout <PR> && (cd intake && npm ci && npm test && npm start) && (cd app && npm ci && npm test)`. Se suma una regla: «cada paquete nuevo (`api-permisos/`, `front/`) tiene `npm ci`, `npm run typecheck` y `npm test`, y se agrega a estas tres filas en su PR». #21 y #23 no tocan el perfil. Motivo: es la solución más chica sin script de descubrimiento, y el único paquete nuevo en paralelo es `api-permisos/`.
- **D5 · El vocabulario común (`Canal`, `TipoPedido`, `TipoConocido`, `EstadoIntake`, `MotivoFusion`, `NombreCampo` y `AccionIntake` como `AccionAuditoria`) pasa a ser del contrato, e `intake/src/tipos.ts` lo re-exporta con `export type { … } from`.** Motivo: un solo dueño, sin copias que se desincronicen y sin import circular. El resto del Intake no cambia. Probado en el prototipo con `verbatimModuleSyntax`.
- **D6 · El canal del Intake lee solo la tabla `eventos`.** Cursor `intake:<orden>`, orden total por `eventos.orden`, sin tocar el esquema ni `VERSION = 2`. Evidencia: `derivar()` siempre escribe la derivación y enseguida el evento `derivado_a_triage` con el mismo `pedidoId`, `tipo` y `en` (`intake.ts:67-72`, y lo mismo en el código anterior a d6b9b88). En la bandeja de demo hay 9 derivaciones y 9 eventos `derivado_a_triage` idénticos (prototipo descartable p2 sobre `procesarBandeja`). La derivación ya es un hecho del canal, así que no hace falta mezclar rowids. La consulta es `SELECT orden, json FROM eventos WHERE orden > ? ORDER BY orden`, sobre la clave primaria.
- **D7 · Los avisos no van al canal.** `Aviso.texto` es texto generado y `para` es reconstruible: los destinatarios de un `pedido_incompleto` son los solicitantes acumulados hasta ese hecho (`pedido_creado.solicitante` más los `solicitante_agregado`), que es justo lo que usa `marcarIncompleto` (`intake.ts:57-65`). En la demo, 6 avisos con 6 `pedido_incompleto`. #23 pide solo «ID, estado, qué falta y cuándo».
- **D8 · Privacidad del hecho del Intake.** El mapeo `intake/src/hechos.ts` arma cada hecho campo por campo con un `switch` exhaustivo sobre `accion`, sin spread. No copia `idOrigen` (no lo necesita nadie) y renombra `detalle.campos` (nombres de campo) a `faltan` o `completados`. `SinContenido` tipa como `never` las claves `asunto`, `cuerpo`, `campos`, `adjuntos`, `texto` e `idOrigen`. Si una fila no trae un campo obligatorio de su acción, lanza `BaseIncompatible`, como el resto de las lecturas de la base. El test usa mensajes trampa en el asunto, el cuerpo y los valores de campo, y verifica que no aparecen en `JSON.stringify` y que las claves de cada hecho son exactamente las de su acción.
- **D9 · Cursor opaco (`Cursor = string`, el `id` del último hecho), no un número.** Si está mal formado, es de otro origen o es mayor que el último `orden` (la base se recreó), devuelve `{ clase: 'cursor_invalido' }` como valor. Con `null` se lee desde el principio. Sin novedades, devuelve `hechos: []` y el mismo cursor. Motivo: el patrón del repo es devolver resultados por `clase`, y quien lee no puede confundir cursores de dos orígenes. El `id` del hecho también sirve de `requestId` para quien reacciona (por ejemplo, Triage hace `ingresar` con `requestId = hecho.id`).
- **D10 · Las interfaces entre módulos (`FuenteHechos`, `LecturaEstado`, `Gestor`, `RepositorioDocumentos`) devuelven `Promise`. Las funciones de reglas (`decidir`, `camposVisibles`) son síncronas y puras.** Motivo: la API es «un servicio aparte» (`decisiones.md:8`) y puede leer al Gestor por red, así que una interfaz síncrona la ataría al mismo proceso. `Store.leerDesde` es un método `async` sobre SQLite síncrono y cumple `FuenteHechos<HechoIntake>` (probado en el prototipo).
- **D11 · `Faltante = NombreCampo` (lista cerrada) para `pedir_datos` y `falta`, no texto libre.** Motivo: «nada de `string` suelto», los hechos y las notificaciones no pueden llevar contenido, y lo que falta en el Intake ya se expresa así. Se amplía sumando miembros a la unión.
- **D12 · Usuarios ficticios.** Los solicitantes son los de la bandeja de demo: `laura`, `ana` y `sofia` en Compras, `martin` y `diego` en Comercial (`<nombre>.<apellido>@empresa.test`, como en `directorio.json`). `beto` (`beto.sosa@empresa.test`, área otra) es el otro empleado, como en `api-permisos/README.md`. Las 4 de Legales son `carla` (plantilla), `pablo` (plantilla), `julia` (redacción) y `tomas` (revisión especializada). Cada una tiene una sola tarea, porque los docs dicen «la cola de **su** tarea». La 4.ª persona va a plantilla porque «un porcentaje alto de pedidos encaja en plantilla» (`decisiones.md:30`), y además da el caso de prueba «dos personas con la misma tarea compiten por tomar». Es dato ficticio: cambiarlo es editar `ficticios.ts`.
- **D13 · Los IDs de pedido usan el formato del Intake, `P-0001`** (no el `P-001` del README de la API). El Intake es la fuente del ID.
- **D14 · Escalar devuelve el pedido a la cola de revisión especializada sin responsable.** Motivo: la operadora de plantillas no tiene esa tarea y «cada persona toma de la cola de su tarea». Quién conserva acceso al contenido después de escalar es la pregunta Q1.
- **D15 · `marcar_listo` exige `falta` vacía. Solo el responsable puede escalar, pedir datos, subir versión, marcar listo y completar.** Se deduce del diagrama (Listo para entrega → Completado «entregado») y de #21 («completar uno que nadie tomó» es un error).
- **D16 · Idempotencia.** Cada comando lleva `requestId`. `decidir` guarda `{requestId, huella}` en el pedido solo cuando aplica. Un reintento igual devuelve `sin_cambio · repetido` sin cambiar el pedido ni emitir un hecho. El mismo `requestId` con otro contenido devuelve `request_id_reusado`. El reloj (`ctx.ahora`) no entra en el comando, así que un reintento es byte a byte igual. `RepositorioDocumentos.subirVersion` sigue la misma regla. Test: aplicar, reaplicar y comparar con `deepEqual`.
- **D17 · «Qué ve cada uno» va como constante literal (`QUE_VE`) más `rolSobre` y `camposVisibles`.** El orden de precedencia es responsable, después Legales, después solicitante (por email) y por último otro empleado. Un usuario `undefined` o una ficha `undefined` dan `[]`, igual que «otro empleado», así que el 404 es indistinguible y se niega por defecto. Un test reproduce las 4 filas × 5 columnas de `decisiones.md:19-24` y los dos casos de `undefined`.
- **D18 · `FichaEstado.estado` usa `EstadoPedido` (estados del Intake y del Gestor)** para que el solicitante vea «incompleto» y qué falta antes de que el pedido se derive. Quien implementa `LecturaEstado` (#21) arma la ficha con los hechos del Intake hasta que llega `derivado_a_triage`, y desde ahí con su propio estado. «Fusionado» no es un estado de pedido: el mensaje se asocia a un pedido que ya existe.
- **D19 · Datos ficticios compartidos en `app/src/contrato/ficticios.ts`, no en `test/`**, porque los importan tests de otros paquetes. Exporta `USUARIOS`, `usuarioPorId`, `FICHAS` (una por estado de `EstadoPedido`) y `HECHOS_EJEMPLO` (la vida de un pedido en los tres orígenes, ordenada por cursor). Un test valida que los hechos de ejemplo cumplen las mismas reglas de claves que el Intake.
- **D20 · Reglas de la interfaz fijadas con tests del contrato.** Un test escanea `app/src/contrato/` y falla si encuentra `any` como palabra, `TODO`, `enum`, `namespace` o imports fuera de la carpeta. Los criterios del ticket quedan como tests en lugar de depender de una revisión.
- **D21 · Las uniones del esbozo se compilaron con el tsconfig del Intake:** `LinkInterno` rechaza `https://…`, un hecho con `cuerpo` no compila y un `PedidoGestor` completado sin responsable tampoco (los tres con `@ts-expect-error`, `tsc` = 0). Esos mismos casos van a los tests de tipos del contrato.

## Design Questions

### Q1 · Después de escalar o de que cambie el responsable, ¿quién cuenta como «persona de Legales que tomó P» y puede ver el contenido y los adjuntos?
La tabla de `decisiones.md` da contenido a la «persona de Legales que tomó P», y los supuestos dicen «Los autorizados a ver el contenido son la persona de Legales que tomó el pedido (validar)». Cuando la operadora de plantillas escala, el pedido vuelve a la cola de revisión (D14). La pregunta es si ella sigue viendo el contrato. Es una decisión de permisos que ningún prototipo resuelve, y cambia `FichaEstado` y `camposVisibles`.

- **A · Solo el responsable actual.** `FichaEstado.responsable` alcanza. Entre que se escala y que el revisor lo toma, nadie de Legales ve el contenido. Mínimo privilegio y sin campos nuevos.
- **B · Cualquiera que lo haya tomado alguna vez.** `FichaEstado` suma `tomadoPor: readonly UsuarioId[]`. La operadora sigue viendo el borrador que hizo y puede ayudar al revisor, pero se amplía quién ve el contrato y la lista crece con cada escalamiento.
- **C · El responsable actual y el anterior solo mientras el pedido está en la cola de revisión sin responsable.** Cubre el traspaso, pero es una regla con tiempo, más difícil de testear y de explicar.

**Recommendation: A.** Es lo que pide «se niega por defecto». Si Legales necesita que la operadora siga viendo el borrador, se pasa a B sumando un campo, sin romper a quien ya consume la interfaz.

## Resolved Design Questions

## Patterns to follow

**Resultados como uniones por `clase`** (actual, `intake/src/store.ts:18-21`):
```ts
export type ResultadoEntrada =
  | { clase: 'procesado'; idOrigen: string; pedidoId: string }
  | { clase: 'ya_procesado'; idOrigen: string }
  | { clase: 'error'; archivo: string; motivo: MotivoErrorLectura };
```
Propuesto: `Decision`, `LecturaHechos` y `ResultadoSubida` usan la misma clave `clase` (`aplicado | sin_cambio | error`, `ok | cursor_invalido`).

**Claves de contenido prohibidas con `never`** (actual, `intake/src/tipos.ts:44-49`):
```ts
export interface DetalleEvento { …; cuerpo?: never; asunto?: never; adjuntos?: never }
```
Propuesto: `interface SinContenido { asunto?: never; cuerpo?: never; campos?: never; adjuntos?: never; texto?: never; idOrigen?: never }`, en la base de cada hecho.

**Re-export del vocabulario** (propuesto, `intake/src/tipos.ts`, probado en el prototipo p1):
```ts
export type { Canal, TipoPedido, TipoConocido, EstadoIntake, MotivoFusion, NombreCampo } from '../../app/src/contrato/vocabulario.ts';
export type { AccionIntake as AccionAuditoria } from '../../app/src/contrato/vocabulario.ts';
import type { Canal, NombreCampo, TipoPedido /* … */ } from '../../app/src/contrato/vocabulario.ts';
```

**Lectura del Store** (actual: `leerCursor(fuente)`, sentencia preparada y `texto()`, en `intake/src/store.ts:120-123`). Propuesto:
```ts
async leerDesde(desde: Cursor | null): Promise<LecturaHechos<HechoIntake>> {
  const n = desde === null ? 0 : numeroDeCursor('intake', desde);
  if (n === undefined || n > this.#ultimoOrdenEventos()) return { clase: 'cursor_invalido' };
  const filas = this.#db.prepare('SELECT orden, json FROM eventos WHERE orden > ? ORDER BY orden').all(n);
  const hechos = filas.map((f) => aHecho(Number(f['orden']), parsear(f['json'], 'eventos', this.#ruta)));
  return { clase: 'ok', hechos, cursor: hechos.at(-1)?.id ?? desde };
}
```

**Tests** (actual: `node:test` y `node:assert/strict`, nombres `CA-xx`, base en memoria con `enMemoria()` de `intake/test/ayudas.ts`, archivos en `mkdtempSync(tmpdir())` con `after(rmSync)`, como en `store.test.ts:21-24`, y búsqueda de cadenas trampa como en `privacidad.test.ts`). Propuesto: los tests del contrato son tablas (`for (const [estado, comando, esperado] of CASOS) test(...)`) y el de idempotencia hace `assert.deepEqual(decidir(d1.pedido, mismo, ctx), { clase: 'sin_cambio', motivo: 'repetido', pedido: d1.pedido })`.

**Paquete nuevo**: copiar `intake/tsconfig.json`, `intake/.gitignore` (`node_modules/`) y los scripts `typecheck` y `test` de `intake/package.json` a `app/`, con `"type": "module"` y `"engines": { "node": ">=26" }`.
