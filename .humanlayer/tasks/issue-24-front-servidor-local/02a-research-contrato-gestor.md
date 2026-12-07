---
task: issue-24-front-servidor-local
type: research
alcance: preguntas A1 y A2 (contrato, Gestor, Triage)
---

# Research A: contrato, Gestor y Triage (estado actual)

Rutas relativas a `app/`. Todo se importa desde `app/src/contrato/index.ts` (re-exporta, líneas 1-7, `vocabulario`, `usuarios`, `hechos`, `permisos`, `documentos`, `ficticios`, `gestor`). Triage y Gestor NO se re-exportan ahí.

## 1. El contrato es tipos + reglas puras + datos ficticios, sin I/O
Paquete ESM, `engines node >=26`, TypeScript 7.0.2 (`package.json`). Imports con extensión `.ts`.

### Vocabulario (`src/contrato/vocabulario.ts:1-43`)
- `CANALES = ['correo','chat']`; `TIPOS_PEDIDO = ['nda','proveedor','revision_documento','desconocido']`; `TipoConocido = Exclude<TipoPedido,'desconocido'>` (:3-5)
- `ESTADOS_INTAKE = ['recibido','incompleto']`; `RUTAS = ['plantilla','redaccion','revision_especializada']` (:6,:18)
- `ESTADOS_EN_RUTA = ['en_plantilla','en_redaccion','en_revision_especializada']`
- `ESTADOS_GESTOR = ['en_triage', ...ESTADOS_EN_RUTA, 'listo_para_entrega','completado']` (:22-24)
- `type EstadoPedido = EstadoIntake | EstadoGestor`; `ESTADOS_PEDIDO: readonly EstadoPedido[]` (:26-27)
- `NOMBRES_CAMPO = ['contraparte','proposito','objeto_servicio','plazo','documento_adjunto','tipo']`; `type Faltante = NombreCampo` (:10,:28)
- `MOTIVOS_FUSION = ['hilo','id_en_asunto','duplicado']`; `ACCIONES_INTAKE` (7 acciones, :12-15)
- `RUTA_DE: Record<EstadoEnRuta,Ruta>`, `ESTADO_DE: Record<Ruta,EstadoEnRuta>` (:29-34)
- `esEstadoEnRuta(e: EstadoGestor): e is EstadoEnRuta`; `normalizarFaltantes(xs: readonly Faltante[]): readonly Faltante[]` (sin repetidos, orden de NOMBRES_CAMPO)

### Usuarios y roles (`src/contrato/usuarios.ts:1-17`)
- `type UsuarioId = string` (el valor de la cabecera `X-User`); `AREAS = ['compras','comercial','otra']`; `ROLES = ['solicitante','legales','empleado']`
- `Solicitante {rol:'solicitante'; area:'compras'|'comercial'}`, `PersonaLegales {rol:'legales'; tarea: Ruta}` (una sola tarea), `Empleado {rol:'empleado'; area:'otra'}`; todos con `id, email, nombre`
- `type Usuario = Solicitante | PersonaLegales | Empleado`; `esDeLegales(u: Usuario): u is PersonaLegales`

### Permisos / "Qué ve cada uno" (`src/contrato/permisos.ts:1-37`)
- `interface FichaEstado { id; estado: EstadoPedido; responsable: UsuarioId|null; falta: readonly Faltante[]; solicitantes: readonly string[] /*emails*/ }`
- `interface LecturaEstado { ficha(pedidoId: string): Promise<FichaEstado|undefined> }`
- `CAMPOS_VISIBLES = ['estado','responsable','falta','contenido','adjuntos']`; `ROLES_SOBRE_PEDIDO = ['solicitante','otro_empleado','legales_responsable','legales_otro']`
- `QUE_VE` (:15-20): solicitante `[estado,responsable,falta]`; otro_empleado `[]`; legales_responsable los 5; legales_otro `[estado,responsable,falta]`
- `rolSobre(u: Usuario, f: FichaEstado): RolSobrePedido` (:26): legales con `f.responsable===u.id` -> responsable; otro legales -> legales_otro; email en `f.solicitantes` (minúsculas, cualquier rol) -> solicitante; si no otro_empleado
- `camposVisibles(u: Usuario|undefined, f: FichaEstado|undefined): readonly CampoVisible[]` (:34): cualquiera undefined -> `[]` (404 indistinguible)
- Coincide con la tabla de `docs/decisiones.md:17-24` (Legales "otra persona" figura como supuesto; "Otro empleado" = todo ✘, 404).

### Hechos / eventos (`src/contrato/hechos.ts:1-79`)
- `ORIGENES = ['intake','gestor','permisos']`; `type Cursor = string` formato `${origen}:${n}`
- `cursor(origen: Origen, n: number): Cursor` (lanza RangeError si n no es entero >=1); `numeroDeCursor(origen: Origen, c: Cursor): number|undefined`
- `type LecturaHechos<H> = {clase:'ok'; hechos: readonly H[]; cursor: Cursor|null} | {clase:'cursor_invalido'}`
- `interface FuenteHechos<H> { leerDesde(desde: Cursor|null): Promise<LecturaHechos<H>> }`
- `SinContenido` y `CLAVES_CONTENIDO = ['asunto','cuerpo','campos','adjuntos','texto','idOrigen']`: los hechos nunca llevan contenido
- `HechoIntake` (unión por `accion`, :35-42, con `id, origen:'intake', en, pedidoId`): `pedido_creado{canal,tipo,solicitante}`, `mensaje_asociado{canal,motivo,confianza}`, `solicitante_agregado{solicitante,motivo,confianza}`, `pedido_incompleto{faltan}`, `datos_completados{motivo,completados}`, `derivado_a_triage{tipo: TipoConocido}`, `posible_duplicado{candidato,confianza}`. `CLAVES_HECHO_INTAKE` (:50) da las claves exactas por acción.
- `Actor = {clase:'usuario'; id} | {clase:'modulo'; modulo:'gestor'|'triage'}`
- `CambioGestor`: `ingresado{tipo}`, `ruta_asignada{ruta}`, `tomado`, `escalado`, `datos_pedidos{faltan}`, `version_subida`, `listo`, `completado`
- `DatosHechoGestor = SinContenido & {origen:'gestor'; en; pedidoId; requestId; actor: Actor; de: EstadoGestor|null; a: EstadoGestor} & CambioGestor`; `HechoGestor = {id: Cursor} & DatosHechoGestor`
- `HechoPermisos {id; origen:'permisos'; en; pedidoId; usuario: UsuarioId|null; accion:'acceso_permitido'|'acceso_denegado'}`; `Hecho = HechoIntake|HechoGestor|HechoPermisos`

### Forma del pedido (`src/contrato/gestor.ts:7-12`)
- `interface Aplicado {requestId; huella}`
- `PedidoGestor = {id; tipo: TipoConocido; falta: readonly Faltante[]; aplicados: readonly Aplicado[]} & (`
  `{estado:'en_triage'}` `| {estado: EstadoEnRuta; responsable: UsuarioId|null}` (null = en cola de su ruta) `| {estado:'listo_para_entrega'|'completado'; ruta: Ruta; responsable: UsuarioId})`
- Otra forma de pedido: `FichaEstado` (arriba), la que ve la API de permisos.

### Comandos y reglas (`src/contrato/gestor.ts:14-177`)
- `ComandoGestor` (unión por `tipo`, todos con `requestId, pedidoId`): `ingresar{tipoPedido}`, `asignar_ruta{ruta}`, `tomar|escalar|marcar_listo|completar{por}`, `pedir_datos{por,faltan}`, `subir_version{por,sha256,bytes}`. `TIPOS_COMANDO` (8).
- `ESTADOS_DONDE_VALE` (:26-34): asignar_ruta en `en_triage`; tomar/pedir_datos/subir_version/marcar_listo en los 3 estados de ruta; escalar solo `en_plantilla`; completar solo `listo_para_entrega`.
- `ErrorGestor`: pedido_inexistente, usuario_desconocido, no_es_de_legales, transicion_invalida{estado,comando}, otra_tarea{tarea,ruta}, ya_tomado{responsable}, no_es_responsable, faltan_datos{falta}, request_id_reusado
- `Decision = {clase:'aplicado'; pedido; hecho: DatosHechoGestor} | {clase:'sin_cambio'; motivo:'repetido'|'ya_estaba'; pedido} | ({clase:'error'} & ErrorGestor)`
- `interface Contexto { ahora: string; usuario(id: UsuarioId): Usuario|undefined }`
- `huellaDe(c: ComandoGestor): string`
- `decidir(actual: PedidoGestor|undefined, c: ComandoGestor, ctx: Contexto): Decision` (:74): función pura con la lógica real (idempotencia por requestId, orden de chequeos: requestId, ingresar, existencia, usuario/rol de Legales, estado, tarea/responsable, faltantes). Existe y está testeada en `test/contrato/gestor.test.ts`, pero el Gestor mock NO la usa.
- `interface Gestor extends FuenteHechos<HechoGestor> { ejecutar(c: ComandoGestor): Promise<Decision>; cola(ruta: Ruta): Promise<readonly PedidoGestor[]> }` (:174)

### Repositorio de documentos (`src/contrato/documentos.ts:1-22`)
- `LinkInterno = \`interno:documentos/${string}/v${number}\``; `linkInterno(pedidoId: string, version: number): LinkInterno`
- `VersionDocumento {pedidoId; version; sha256; bytes; subidoPor: UsuarioId; en; link}`
- `ResultadoSubida = {clase:'subida'; version} | {clase:'sin_cambio'; motivo:'repetido'; version} | {clase:'error'; error:'contenido_vacio'|'request_id_reusado'}`
- `interface RepositorioDocumentos { subirVersion(p:{requestId; pedidoId; por; contenido: Uint8Array}): Promise<ResultadoSubida>; vigente(pedidoId): Promise<VersionDocumento|undefined>; historial(pedidoId): Promise<readonly VersionDocumento[]>; contenido(pedidoId, version): Promise<Uint8Array|undefined> }` (no autoriza: lo hace quien llama con `camposVisibles`)

### Datos ficticios (`src/contrato/ficticios.ts:1-68`)
- `USUARIOS: readonly Usuario[]` (10): solicitantes `laura`, `ana`, `sofia` (compras), `martin`, `diego` (comercial); legales `carla`, `pablo` (plantilla), `julia` (redaccion), `tomas` (revision_especializada); empleado `beto`. Emails `<nombre.apellido>@empresa.test` (p.ej. `laura.gomez@empresa.test`, `carla.rios@empresa.test`).
- `usuarioPorId(id): Usuario|undefined`; `contextoFicticio(ahora: string): Contexto`
- `FICHAS: Record<EstadoPedido, FichaEstado>` (:28-41), una por estado: recibido P-0001 (laura), incompleto P-0002 (martin, falta contraparte), en_triage P-0003 (ana), en_plantilla P-0004 (laura+sofia, resp carla), en_redaccion P-0005 (diego, resp julia), en_revision_especializada P-0006 (sofia, sin resp), listo_para_entrega P-0007 (martin, resp tomas), completado P-0008 (ana, resp pablo)
- `HECHOS_EJEMPLO: readonly Hecho[]` (:44-68): vida de P-0004, 5 intake, 4 gestor (`gestor:1..4`: ingresado, ruta_asignada, tomado, version_subida), 2 permisos; fechas 2026-12-01T09:00-09:10Z.

## 2. Triage y Gestor son mocks sin estado: la salida sale del input o de datos fijos
### Triage (`src/triage/triage.ts:1-27`), sin estado, es una tabla
- `type SiNo = 'si'|'no'`; `interface Criterios {plantillaAprobada; cambiosContraparte; revisionEspecializada: SiNo}`
- `CRITERIOS_POR_TIPO: Record<TipoConocido, Criterios>`: nda -> si/no/no (plantilla); proveedor -> no/no/no (redaccion); revision_documento -> no/si/si (revision_especializada). Comentario: supuesto a validar con Legales.
- `rutaPara(c: Criterios): Ruta`: revisión especializada=si -> `revision_especializada`; plantilla=si y cambios=no -> `plantilla`; si no `redaccion`.
- `comandosDeTriage(h: HechoIntake): readonly ComandoGestor[]`: `derivado_a_triage` -> `[ingresar{requestId:h.id,pedidoId,tipoPedido:h.tipo}, asignar_ruta{requestId:'triage:'+h.id, ruta}]`; cualquier otra acción -> `[]`.
- Triage no ejecuta nada: alguien tiene que pasar esos comandos a `Gestor.ejecutar` (hoy solo lo hace `test/triage/demo.e2e.test.ts`).

### Gestor mock (`src/gestor/gestor.ts:44-64`)
- `crearGestor(o: { readonly ahora?: () => string } = {}): Gestor & LecturaEstado`. `ahora` por defecto `'2026-12-01T09:00:00.000Z'` fijo (:6).
- `ejecutar(c)` (:47): SIEMPRE `{clase:'aplicado', pedido, hecho}`; nunca `sin_cambio` ni `error`; no valida usuario, estado ni responsable. Tabla (`pedidoDe`, :15-27): ingresar -> `en_triage`; asignar_ruta -> `ESTADO_DE[ruta]`, responsable null; tomar/subir_version -> `en_plantilla`, responsable `por`; pedir_datos -> `en_plantilla`, `falta = c.faltan`, responsable `por`; escalar -> `en_revision_especializada`, null; marcar_listo -> `listo_para_entrega`, ruta 'plantilla'; completar -> `completado`, ruta 'plantilla'. `tipo` = `tipoPedido` en ingresar y `'nda'` en el resto. `aplicados = [{requestId, huella: huellaDe(c)}]`. El hecho (`hechoDe`, :29-41) lleva `de: null`, `a` = estado nuevo, `en: ahora()`, actor `modulo gestor` (ingresar), `modulo triage` (asignar_ruta) o `usuario por` (resto).
- `cola(ruta)` (:51): listas fijas (:9-13), `tipo:'nda'`, `falta:[]`, `aplicados:[]`, `responsable:null`, estado `ESTADO_DE[ruta]`: plantilla P-0001, P-0005, P-0006, P-0007, P-0008; redaccion P-0002, P-0004; revision_especializada P-0003, P-0010. Los ids de la cola no coinciden con el estado de `FICHAS` (p.ej. P-0005 está en cola de plantilla pero su ficha dice `en_redaccion`).
- `ficha(id)` (:56): busca en `Object.values(FICHAS)`; `undefined` si no existe (P-0009, P-0010 y P-0011 no tienen ficha, aunque P-0010 está en una cola).
- `leerDesde(desde)` (:59): `null` -> `{clase:'ok', hechos: los 4 HechoGestor de HECHOS_EJEMPLO, cursor:'gestor:4'}`; cualquier otro valor (incluso inválido) -> `{clase:'ok', hechos:[], cursor: desde}`. Nunca `cursor_invalido`.
- "Qué falta": ningún comando cambia nada; no hay `ver pedido` ni listado general; la cola es la única lectura de pedidos completos.
- Dónde vive el estado: en ningún lado. Solo constantes de módulo (`COLAS`, `FICHAS`, `HECHOS_EJEMPLO`). Dos llamadas `ejecutar` seguidas no se ven; `tomar` no saca el pedido de la cola.

### Documentos mock (`src/gestor/documentos.ts:10-28`)
- `crearRepositorioMock(ahora: () => string = () => AHORA_FIJO): RepositorioDocumentos`: `subirVersion` -> `error contenido_vacio` si `contenido.length===0`, si no `subida` versión 1 (sha256 real con `node:crypto`, `bytes = contenido.length`, `subidoPor = por`, link `interno:documentos/<id>/v1`); `vigente`/`historial` -> versión 1 ficticia (subidoPor 'carla', contenido `'Contenido ficticio del documento.'`); `contenido(_, 1)` -> esos bytes, otra versión `undefined`. No guarda lo subido. Nunca devuelve `sin_cambio` ni `request_id_reusado`.

### Qué decidieron los docs
- `.humanlayer/tasks/issue-21-triage-gestor/08-mocks.md:9`: "Triage y Gestor no tienen lógica real. Cada función devuelve un resultado armado solo con su input o con datos ficticios fijos. Nada guarda estado entre llamadas." Reemplaza specs 04/05/06 donde contradigan. Se borraron `ficha.ts`, `sincronizar`, `subirDocumento`, cursor de Intake y cola de promesas (:20-23). `contrato/gestor.ts` quedó igual que en `main` (incluye `decidir`).
- `app/README.md:39` y :48 repiten "mocks sin estado... la lógica real (estado, validaciones, idempotencia) queda pendiente". Nota: `app/README.md:20` todavía describe `decidir` como parte del contrato.
- `docs/decisiones.md`: una app de pedidos con módulos (:7); "Sin asignación central: el Gestor arma una cola por ruta y cada persona toma de la cola de su tarea" (:13); ruta la decide el Triage, tipo lo identifica el Intake (:11); "Triage por reglas simples" y "Gestor con estados y quién tomó cada pedido" (:43-44); reglas del Triage a validar con Legales (:76). No dice nada sobre mocks.

## Testing patterns
- Runner: `node --test 'test/**/*.test.ts'` y `tsc --noEmit` (`app/package.json`); `import { test } from 'node:test'` + `assert from 'node:assert/strict'`; imports `../../src/...ts`.
- `test/gestor/gestor.test.ts`: instancia `crearGestor({ahora: () => '2026-12-02T10:00:00.000Z'})`, recorre una tabla de 8 comandos y chequea estado, responsable, hecho, huella; tests aparte para `cola`, `ficha`, `leerDesde`, repositorio.
- `test/triage/triage.test.ts` (CA-T1..T3): 8 combinaciones de criterios y comandos por hecho. `test/triage/demo.e2e.test.ts`: corre el Intake real sobre la bandeja demo y aplica `comandosDeTriage` (importa `intake/src` solo desde el test).
- `test/gestor/{privacidad,reglas,docs}.test.ts`: claves de hechos sin `CLAVES_CONTENIDO`, reglas de import (sin `intake/`, sin `console.`, solo `@empresa.test`), cadenas de README.
- `test/contrato/*.test.ts`: `gestor.test.ts` cubre `decidir` (CA-C18..C26, incluye todas las combinaciones estado x comando x usuario).
- Helpers: `test/ayudas/escena.ts` (`enMin`, `numerar`, `escenaMixta`, `escenaMetricas`), `test/ayudas/fuente.ts` (`fuenteFicticia`, `fuentesFicticias`, `agregarHecho`).

## Open Questions
- Nada del mock guarda estado: no se vio dónde se aplicaría `decidir` ni qué persistencia usaría un servidor local (no encontrado en `app/src`).
- No encontrado ningún adaptador HTTP/UI sobre `Gestor`, `crearGestor` ni `crearRepositorioMock` dentro de `app/`.
- Inconsistencias entre cola y fichas: P-0010 está en una cola sin ficha; P-0005/P-0006/P-0007/P-0008 están en la cola de plantilla pero sus fichas tienen otros estados; `cola` siempre devuelve `tipo:'nda'`.
- `ejecutar` ignora usuario, estado y requestId repetidos (siempre `aplicado`, `de: null`), mientras que `decidir` los valida; no se vio cuál debería usar un front.
