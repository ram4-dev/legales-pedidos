---
type: research
task: issue-24-front-servidor-local
section: B (preguntas 3 y 4)
---
# Intake (`intake/`) — estado actual

Todas las rutas son relativas al repo. Salidas observadas con `npm start` y un script en memoria (corrido desde el scratchpad, sin escribir en el repo); `npm test`: 315 pass, 0 fail (~37 s).

## `procesarNuevos` no es una función suelta: es un método de `Store`
- `intake/src/store.ts:133` `procesarNuevos(tanda: Tanda): ResultadoEntrada[]` (síncrono). Abre `BEGIN IMMEDIATE`, llama `#aplicar`, `COMMIT`; ante error `ROLLBACK` y relanza (`store.ts:133-143`).
- `#aplicar` (`store.ts:155-170`): verifica IDs contiguos (`#verificarIds`), llama `avanzar(new RepoSqlite(db, ruta), tanda.mensajes)`, inserta `errores` (INSERT OR IGNORE) y guarda `cursores` (upsert por fuente).
- Se crea con `abrirStore(ruta: string): Store` (`store.ts:49`). `':memory:'` está permitido en `abrirStore` (`store.ts:50`) pero `resolverRutaBase` lo rechaza para el CLI (`store.ts:36`). Un archivo debe quedar FUERA del repo (`dentroDelRepo`, `intake/src/rutas.ts`) o lanza `RutaBaseInvalida`.
- Env: `INTAKE_BASE` (`store.ts:13`). `Store` es sqlite (`node:sqlite` `DatabaseSync`), esquema `VERSION = 2` (`base.ts:9`).

## Entrada: `MensajeEntrante` ya normalizado (no hay "fuentes" que inyectar en `procesarNuevos`)
```ts
// intake/src/tipos.ts:187-196
interface MensajeEntrante { canal: 'correo'|'chat'; idOrigen: string; hiloOrigen: string[]; remitente: string /*email minúsculas*/;
  recibidoEn: string /*toISOString*/; asunto?: string; cuerpo: string; adjuntos: Adjunto[] }
interface Adjunto { nombre: string; tipoMime: string; sha256: string; bytes: number }   // solo metadatos+hash
// store.ts:16
interface Tanda { mensajes: readonly MensajeEntrante[]; errores?: readonly ErrorLectura[]; cursores?: Readonly<Record<string,string>> }
```
- Convención de IDs: correo `idOrigen` = Message-ID sin `<>`; hilo = In-Reply-To + References sin `<>` (`lectores/correo.ts:30-60`). Chat: `idOrigen = 'chat:<id>'`, `hiloOrigen = ['chat:<hilo>']` o `[]` (`lectores/chat.ts:46-54`).
- Los lectores son los que traducen; `procesarNuevos` solo recibe mensajes: `leerCorreo(archivo: string, contenido: Uint8Array|string): Promise<MensajeEntrante>` (`correo.ts:30`, usa `postal-mime`), `leerChat(_archivo: string, json: string, directorio: Directorio): MensajeEntrante` (`chat.ts:23`), `aAdjunto(nombre, tipoMime, bytes: Uint8Array): Adjunto` (`adjunto.ts:16`, calcula sha256 y descarta bytes). Errores: `ErrorDeLectura{motivo}` con `eml_invalido|sin_remitente|sin_fecha|json_invalido|campo_faltante|autor_desconocido` (`tipos.ts:223`).
- Fuente de producción: Gmail (`intake/src/fuentes/gmail.ts`, `sincronizar(cliente, store, ...)`, usa `Destino = Pick<Store,'leerCursor'|'procesarNuevos'>`, `gmail.ts:20`). `recibir.ts` es su CLI. Fuente de demo: carpeta (`bandeja.ts`).

## Alimentar con un mensaje armado en memoria (mail o chat)
Basta construir un `MensajeEntrante` y llamar `store.procesarNuevos({ mensajes: [m] })`. No hace falta pasar por carpeta ni lectores. Observado:
```ts
const s = abrirStore(':memory:');
const base = { canal:'chat', hiloOrigen:[], adjuntos:[], remitente:'ana@x.test' };
s.procesarNuevos({ mensajes:[{...base, idOrigen:'chat:a1', recibidoEn:'2026-11-16T12:00:00.000Z', cuerpo:'Necesito un NDA, me ayudan?'}] })
// -> [{"clase":"procesado","idOrigen":"chat:a1","pedidoId":"P-0001"}]
```
Para un `.eml` o chat JSON en crudo: `leerCorreo(nombre, buffer)` / `leerChat(nombre, json, directorio)` y pasar el resultado. Alternativa sin base persistente: `procesarBandeja(mensajes: readonly MensajeEntrante[]): ResultadoIntake` (`intake.ts:168`), base `:memory:` descartada cada llamada (sin estado entre llamadas, sin cursor de hechos).
- Requisito: `remitente` en minúsculas con `@` (`hechos.ts:17` lo exige al emitir hechos; si no, `leerDesde` lanza `BaseIncompatible`). `recibidoEn` debe ser ISO con año 4 dígitos (`hechos.ts:14`).
- Estado entre llamadas: persiste en el `Store` (misma instancia o archivo). Dos llamadas sobre el mismo Store ven los pedidos previos (hilo, ID en texto, duplicados).

## Salida
- `procesarNuevos` devuelve `ResultadoEntrada[]` (`store.ts:21`): `{clase:'procesado',idOrigen,pedidoId} | {clase:'ya_procesado',idOrigen} | {clase:'error',archivo,motivo}`. Un `idOrigen` repetido da `ya_procesado` (idempotente, `intake.ts:147`).
- Estado: `store.leerResultado(): ResultadoIntake` (`store.ts:117`) y `store.leerErroresLectura(): ErrorLectura[]`, `store.leerCursor(fuente): string|null`.
```ts
// tipos.ts:230
interface ResultadoIntake { pedidos: Pedido[]; fusiones: Fusion[]; posiblesDuplicados: PosibleDuplicado[]; derivaciones: Derivacion[]; avisos: Aviso[]; eventos: EventoAuditoria[] }
interface Pedido { id /*'P-0001'*/; tipo: 'nda'|'proveedor'|'revision_documento'|'desconocido'; solicitantes: string[]; estado: EstadoIntake /*'recibido'|'incompleto'*/;
  campos: Partial<Record<'contraparte'|'proposito'|'objeto_servicio'|'plazo',string>>; faltantes: NombreCampo[]; mensajes: string[]; adjuntos: Adjunto[] }
interface Aviso { pedidoId; para /*email*/; canal; faltantes: NombreCampo[]; texto: string; en: string }
interface Derivacion { pedidoId; tipo: TipoConocido; en: string }
```
- Los tipos de vocabulario (`Canal, TipoPedido, EstadoIntake, MotivoFusion, NombreCampo`) se reexportan desde `app/src/contrato/vocabulario.ts` (`tipos.ts:1-2`).

## Faltantes
- Mínimos por tipo (`validar.ts:4-9`): `nda`: contraparte, proposito; `proveedor`: contraparte, proposito, objeto_servicio, plazo; `revision_documento`: contraparte, proposito, documento_adjunto; `desconocido`: `tipo`.
- `camposFaltantes(tipo: TipoPedido, campos: Campos, cantidadAdjuntos: number): NombreCampo[]` (`validar.ts:13`). Campos extraídos por regex de etiquetas del texto (`extraer.ts:99` `extraerCampos(texto): Campos`); tipo por señales regex (`clasificar.ts:5-16`, `clasificar(texto): TipoPedido`, empate o 0 señales = `desconocido`). Texto = `asunto + cuerpo` sin citas/firmas (`normalizar.ts:244` `textoDe`).
- Si hay faltantes: `estado:'incompleto'`, evento `pedido_incompleto`, y un `Aviso` por solicitante (`intake.ts:58-65`) con texto: `Pedido P-0001: faltan datos (contraparte, proposito). Responda en este mismo hilo o incluya P-0001 en el asunto o el texto.` El Intake NO envía el aviso: solo lo registra en `avisos` (canal = el del último mensaje de ese solicitante).

## Responder en el hilo para completar (y fusión)
Orden de `asociar(m, q)` (`asociar.ts:5-39`):
1. Hilo: algún id de `m.hiloOrigen` es un mensaje conocido -> mismo pedido, `motivo:'hilo'`, confianza 1, sin exigir que el remitente sea solicitante.
2. ID `P-NNNN` (regex `\bP-\d{4}\b`, insensible a mayúsculas) en asunto o cuerpo, solo si el remitente ya es solicitante -> `motivo:'id_en_asunto'`.
3. Duplicado por similitud contra todos los pedidos (sin importar la fecha): confianza `min(1, .5*jaccard + .3*contraparte + .2*adjunto)` (`similitud.ts:6-9`); `>= 0.5` fusiona (`motivo:'duplicado'`); `>= 0.35` y `< 0.5` crea pedido nuevo con `posiblesDuplicados` + evento `posible_duplicado`; si no, pedido nuevo.
`aplicarExistente` (`intake.ts:95-137`): agrega el id al pedido, adjuntos sin repetir por sha256, suma solicitante si no estaba (`solicitante_agregado`), reclasifica solo si era `desconocido`, completa campos sin pisar los existentes, revalida; emite `datos_completados` si bajaron faltantes; si queda completo -> `estado:'recibido'` y `derivado_a_triage` (una sola vez por pedido); si sigue incompleto y cambió el conjunto de faltantes, nuevo `pedido_incompleto` + avisos.
Observado (misma instancia): tras `chat:a2` con `hiloOrigen:['chat:a1']` y texto "Es con Acme SA para evaluar integracion" el pedido P-0001 queda `recibido`, `campos:{contraparte:"Acme SA",proposito:"evaluar integracion"}`, `faltantes:[]`, `mensajes:["chat:a1","chat:a2"]`, `derivaciones:[{pedidoId:"P-0001",tipo:"nda",...}]`.
Orden de procesamiento dentro de una tanda: por `recibidoEn` y luego `idOrigen` (`intake.ts:27-31,146`); cada mensaje ve lo que dejaron los anteriores.

## Lo que emite hacia el resto de la app
- Eventos internos `EventoAuditoria {en, actor:'intake', pedidoId, accion, detalle}` (`tipos.ts:221`), acciones: `pedido_creado, mensaje_asociado, solicitante_agregado, pedido_incompleto, datos_completados, derivado_a_triage, posible_duplicado`. `detalle` tiene lista cerrada de claves, sin cuerpo/asunto/adjuntos (`tipos.ts:215-220`).
- Hechos públicos: `store.leerDesde(desde: Cursor|null): Promise<LecturaHechos<HechoIntake>>` (`store.ts:173`), `Store implements FuenteHechos<HechoIntake>`. Convierte eventos con `aHecho(orden, e, ruta)` (`hechos.ts:28`), sin `idOrigen`. Cursor `intake:<n>`; cursor inválido -> `{clase:'cursor_invalido'}`. Firmas en `app/src/contrato/hechos.ts:4-27`.
```json
{"clase":"ok","cursor":"intake:5","hechos":[
 {"id":"intake:1","origen":"intake","en":"2026-11-16T12:00:00.000Z","pedidoId":"P-0001","accion":"pedido_creado","canal":"chat","tipo":"nda","solicitante":"ana@x.test"},
 {"id":"intake:2",...,"accion":"pedido_incompleto","faltan":["contraparte","proposito"]},
 {"id":"intake:3",...,"accion":"mensaje_asociado","canal":"chat","motivo":"hilo","confianza":1},
 {"id":"intake:4",...,"accion":"datos_completados","motivo":"hilo","completados":["contraparte","proposito"]},
 {"id":"intake:5",...,"accion":"derivado_a_triage","tipo":"nda"}]}
```
- La derivación a Triage es solo un registro (`derivaciones` + hecho `derivado_a_triage`); no hay llamada al Gestor/Triage desde el Intake. Los avisos tampoco se entregan: son datos en `ResultadoIntake.avisos`. (Sin evidencia de ningún consumidor dentro de `intake/src`; los consumidores en `app/` y `api-permisos/` quedan fuera de esta sección.)

## ¿Importa el Intake el contrato de `app/`? Sí, solo tipos/utilidades del contrato
- `intake/src/tipos.ts:1-2` (vocabulario), `intake/src/hechos.ts:1-4` (`HechoIntake`, `cursor`, `CANALES, MOTIVOS_FUSION, NOMBRES_CAMPO, TIPOS_PEDIDO`), `intake/src/store.ts:6-7` (`Cursor, FuenteHechos, HechoIntake, LecturaHechos, numeroDeCursor`). Imports relativos `../../app/src/contrato/*.ts`. El Intake no importa Gestor, Triage ni otras carpetas de `app/`.

## Bandeja de demo `intake/fixtures/bandeja-demo`
- Estructura: `directorio.json` (U01..U05 -> `laura.gomez|martin.ruiz|sofia.paz|diego.alvarez|ana.torres@empresa.test`), `correo/m01..m12.eml` (RFC 822, UTF-8, asuntos a veces MIME base64, `m03` y `m10` multipart con PDF), `chat/c01..c08.json`, `esperado.json`.
- Chat: `{id, canal:'legales', autor:'U01', fecha, texto, hilo?, adjuntos?:[{nombre,tipoMime,contenidoBase64}]}`. Nota: `canal` del JSON no se lee; `leerChat` fija `canal:'chat'` y exige `autor` en el directorio.
- Casos (por contenido/cabeceras; resultado esperado en `esperado.json`): m01 NDA completo y c01 chat del mismo NDA (duplicado por chat); m02 proveedor y c02 chat equivalente, m11 mismo pedido 10 días después (duplicado); m03 y c03 mismo contrato con mismo PDF (duplicado por adjunto); m04 proveedor incompleto y m05 respuesta con `In-Reply-To` (hilo); c05 incompleto y c06 con `hilo:"c05"`; m06 asunto "P-0005 datos del NDA" (`id_en_asunto`) y m12 "Consulta P-0001"; m07 y c07 casos tipo Acme (m07 genera posible duplicado: P-0007 con P-0001); m09 -> m10 hilo con adjunto; c04 "Necesito un NDA, ¿me ayudan?" (incompleto/NDA sin datos); c08 autor `U99` desconocido (error de lectura).
- Salida real de `cd intake && npm start`:
```
19 mensajes, 11 pedidos
Errores de lectura: 1
  chat/c08.json: autor_desconocido
Pedidos por estado: recibido 9, incompleto 2
Pedidos por tipo: nda 5, proveedor 3, revision_documento 2, desconocido 1
Fusiones: hilo 3, id_en_asunto 1, duplicado 4
Posibles duplicados: 1
  P-0007 con P-0001
Avisos: 6 (P-0004, P-0005, P-0006, P-0009, P-0010, P-0011)
Derivaciones a Triage: 9
Incompletos al final: P-0009 [plazo], P-0011 [tipo]
Evaluación ... pedidos esperados 11, obtenidos 11, diferencias 0
```

## CLIs
- `npm start` = `node src/cli.ts fixtures/bandeja-demo` (`package.json`). `cli.ts`: `leerBandeja(ruta)` -> `procesarBandeja(mensajes)` -> `armarReporte` -> `resumen` a stdout; `--salida <archivo>` escribe `Reporte` JSON (`ResultadoIntake & {mensajesLeidos, erroresLectura, evaluacion}`, `tipos.ts:276`). Solo lectura local, sin red, sin persistencia; el resumen no imprime cuerpos, asuntos ni emails. Exit 1: bandeja inválida, argumentos inválidos, o `--salida` no escribible (`cli.ts:19-58`). `leerBandeja` firma: `(ruta: string) => Promise<{mensajes: MensajeEntrante[]; errores: ErrorLectura[]; esperado: Esperado|null}>` (`bandeja.ts:97`).
- `npm run recibir` = `node src/recibir.ts [--una-vez] [--intervalo 10..3600, def 60] [--base <ruta>] [--credenciales <ruta>] [--importar 1..500]` (`recibir.ts:15,34-61`). Lee Gmail de `legales@` (OAuth, red real) con `sincronizar`, y guarda en la base SQLite del Intake (ruta de `--base` o `INTAKE_BASE`, fuera del repo). Imprime línea de informe y resumen del estado acumulado. NO ejecutado aquí. `autorizar-gmail` tampoco.

## Testing patterns
- `node --test 'test/**/*.test.ts'` (`package.json`), Node >= 26, type stripping, sin build. `tsc --noEmit` para tipos (TypeScript 7.0.2).
- Helpers en `intake/test/ayudas.ts`: `mensaje(parcial?: Partial<MensajeEntrante>): MensajeEntrante` (defaults: correo, `laura.gomez@empresa.test`, `2026-11-16T13:00:00.000Z`), `eml(cabeceras, cuerpo)`, `enMemoria(vistas)`. Otros: `buzon-falso.ts` (Gmail falso), `suscriptor-falso.ts`, `vuelta-de-prueba.ts`.
- Patrón unitario/avance por tandas: `abrirBaseEnMemoria()` + `new RepoSqlite(db)` + `avanzar(repo, mensajes)` + `leerResultado(db, ':memory:')` (`test/intake.test.ts:7-13`). Store: `store.test.ts`, `store.e2e.test.ts` (usa `procesarNuevos`), `hechos.test.ts`, `hechos.e2e.test.ts`. Bandeja: `bandeja*.test.ts`, `cli.test.ts`, `escenario.test.ts`. Privacidad (sin contenido en salidas): `privacidad.test.ts`.

## Open Questions
- No hay una función pública única "ingresar un mensaje y devolver el pedido": hay que usar `Store.procesarNuevos` + `leerResultado().pedidos.find(...)`; no encontré un método `pedidoPorId` en `Store` (sí `RepoSqlite.pedido(id)` en `base.ts`, no expuesto por `Store`).
- `Store` solo se importa como tipo (`export type { Store }`, `store.ts:184`); la clase se obtiene vía `abrirStore`.
- `abrirStore(':memory:')` funciona programáticamente, pero un archivo dentro del repo es rechazado (`store.ts:66`).
- Quién entrega los `avisos` y quién lee `derivaciones`/`leerDesde` fuera de `intake/`: no encontrado dentro de `intake/src`.
- `esperado.json` no se leyó completo; el detalle fila por fila de qué mensaje cae en qué pedido se infiere de cabeceras y salida de `npm start`, no verificado mensaje a mensaje.
