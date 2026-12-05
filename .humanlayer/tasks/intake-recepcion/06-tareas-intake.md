---
task: intake-recepcion
type: tareas
repo: legales-pedidos
fuentes: 04-spec-funcional-intake.md (CA), 05-spec-tecnica-intake.md (§)
---

# Tareas: Intake

Todas las rutas son relativas a `intake/` y todos los comandos se corren ahí. Cada tarea termina con `npm run typecheck` en verde, además de su test. Respetar las restricciones de sintaxis de §2.4 (sin `enum`, sin parameter properties, imports con `.ts`, `import type`).

`src/tipos.ts` (T1) es el contrato: las tareas siguientes lo importan y no lo cambian. Si una tarea necesita cambiarlo, se para y se resuelve con quien hizo T1.

**Grupos acoplados (los hace el mismo implementador):**
- **G1 · Lectores: T5, T6 y T7.** T7 usa las firmas y `ErrorDeLectura` que crean T5 y T6.
- **G2 · Asociación: T8, T9, T10 y T13.** T9 usa `candidatoDe` y `confianzaDuplicado` de T8; T10 usa `asociar` de T9; T13 recalibra constantes de T8 y puede tocar reglas de T3 y T4 si la bandeja lo pide.

## T1 · Esqueleto del proyecto y tipos

- **Archivos:** `package.json`, `package-lock.json`, `tsconfig.json`, `.gitignore` (`node_modules/`), `src/tipos.ts`, `test/ayudas.ts`, `test/tipos.test.ts`.
- **Estado que escribe:** ninguno (solo tipos).
- **Qué hacer:** `package.json` y `tsconfig.json` tal cual §2.2 y §2.3; `npm install`. `src/tipos.ts` con todo §4. `test/ayudas.ts` exporta `mensaje(parcial: Partial<MensajeEntrante>): MensajeEntrante` con valores por defecto (canal `correo`, `idOrigen` único, `remitente` `laura.gomez@empresa.test`, `recibidoEn` `2026-11-16T13:00:00.000Z`, `cuerpo` vacío, `hiloOrigen` y `adjuntos` vacíos). `test/tipos.test.ts` verifica que `mensaje({})` devuelve los valores por defecto.
- **CA:** ninguno directo (base de todos).
- **Verificación:** `npm run typecheck && npm test`.
- **Depende de:** nada.

## T2 · Normalización de texto

- **Archivos:** `src/normalizar.ts`, `test/normalizar.test.ts`.
- **Estado:** ninguno (funciones puras).
- **Qué hacer:** §5.2 completo.
- **Test:** quita citas `>` y firma `-- `; corta en «El … escribió:»; «Logística S.A.» → `logistica s a`; `palabras` descarta stopwords y palabras cortas; `mismaContraparte('Acme Logística', 'Acme Logística S.A.')` es `true`; contra «Beta Transportes S.A.» es `false`; con un nombre vacío es `false`.
- **CA:** base de CA-8, CA-16 a CA-19.
- **Verificación:** `node --test test/normalizar.test.ts`.
- **Depende de:** T1.

## T3 · Clasificación por tipo

- **Archivos:** `src/clasificar.ts`, `test/clasificar.test.ts`.
- **Estado:** ninguno.
- **Qué hacer:** §5.4.
- **Test:** «Necesitamos un NDA con…» → `nda`; «Contrato de servicio con…» y «contrato con el proveedor…» → `proveedor`; «Revisar el contrato que nos mandó…» → `revision_documento`; «Tengo que firmar algo» → `desconocido`; un texto con una señal de `nda` y una de `proveedor` → `desconocido`; mayúsculas y acentos no cambian el resultado.
- **CA:** CA-8, CA-9 (parte de clasificación).
- **Verificación:** `node --test test/clasificar.test.ts`.
- **Depende de:** T2.

## T4 · Extracción y validación de campos

- **Archivos:** `src/extraer.ts`, `src/validar.ts`, `test/extraer.test.ts`, `test/validar.test.ts`.
- **Estado:** ninguno.
- **Qué hacer:** §5.3 y §5.5.
- **Test extraer:** cada etiqueta de la tabla de §5.3 (incluida «Razón social:» con acento); la etiqueta gana al patrón; contraparte con sufijo («… de Gamma Software S.A.») y con «con» («con Acme Logística para…» → `Acme Logística`); propósito con «para…»; objeto con «servicio de…»; plazo «12 meses»; un texto sin nada → `{}`.
- **Test validar:** `nda` sin nada → `['contraparte', 'proposito']`; `proveedor` sin plazo → `['plazo']`; `revision_documento` con 0 adjuntos → incluye `documento_adjunto` y con 1 no; `desconocido` → `['tipo']`.
- **CA:** CA-10.
- **Verificación:** `node --test test/extraer.test.ts test/validar.test.ts`.
- **Depende de:** T2.

## T5 · Lector de correo (G1)

- **Archivos:** `src/lectores/adjunto.ts`, `src/lectores/correo.ts`, `test/lectores/correo.test.ts`.
- **Estado:** ninguno.
- **Qué hacer:** §5.1 (`sanearNombre`, `aAdjunto`, `ErrorDeLectura`, `leerCorreo`). `ErrorDeLectura` declara `motivo` como campo de clase y lo asigna en el constructor.
- **Test:** con un `.eml` multipart armado en el test (From con nombre y mayúsculas, Date, Message-ID, In-Reply-To, References con dos IDs, texto y un PDF chico en base64): remitente en minúsculas, `recibidoEn` ISO, `idOrigen` sin `<>`, `hiloOrigen` sin repetidos, adjunto con SHA-256 correcto (calculado en el test con `node:crypto`) y sin contenido. Sin From → `sin_remitente`; sin Date → `sin_fecha`; sin Message-ID → `eml:<archivo>`. `sanearNombre('../../x/evil\u0000.pdf')` → `evil.pdf`; `sanearNombre('')` → `adjunto`.
- **CA:** CA-1, CA-2.
- **Verificación:** `node --test test/lectores/correo.test.ts`.
- **Depende de:** T1.

## T6 · Lector de chat (G1)

- **Archivos:** `src/lectores/chat.ts`, `test/lectores/chat.test.ts`.
- **Estado:** ninguno.
- **Qué hacer:** §3.1 y §5.1 (`leerChat`), reutilizando `aAdjunto` y `ErrorDeLectura` de T5.
- **Test:** mensaje con hilo → `idOrigen` `chat:c06`, `hiloOrigen` `['chat:c05']`; sin hilo → `[]`; `U01` se traduce a `laura.gomez@empresa.test`; adjunto en base64 con hash correcto; sin `adjuntos` → `[]`; autor ausente del directorio → `autor_desconocido`; JSON roto → `json_invalido`; sin `fecha` o fecha inválida → `campo_faltante`.
- **CA:** CA-3, CA-4, CA-5.
- **Verificación:** `node --test test/lectores/chat.test.ts`.
- **Depende de:** T5.

## T7 · Lectura de la bandeja (G1)

- **Archivos:** `src/bandeja.ts`, `test/bandeja.test.ts`.
- **Estado:** ninguno.
- **Qué hacer:** §5.1 (`leerBandeja`, `BandejaInvalida`) y §3.2. El test arma carpetas temporales.
- **Test:** bandeja con un `.eml` válido, un `.eml` sin From y un chat con autor desconocido → 1 mensaje y 2 errores con `archivo` relativo (`correo/…`, `chat/…`); sin `chat/` → se trata como vacía; sin `directorio.json` o ruta inexistente → `BandejaInvalida`; con `esperado.json` → lo devuelve; sin él → `null`.
- **CA:** CA-2, CA-5, CA-6 (parte de lectura).
- **Verificación:** `node --test test/bandeja.test.ts`.
- **Depende de:** T5, T6.

## T8 · Similitud y confianza (G2)

- **Archivos:** `src/similitud.ts`, `test/similitud.test.ts`.
- **Estado:** constantes `PESO_*`, `UMBRAL_*`, `VENTANA_HORAS`.
- **Qué hacer:** §5.6 completo.
- **Test:** `jaccard` con conjuntos iguales (1), disjuntos (0) y vacíos (0). Con `VistaPedido` armadas a mano y los textos de la bandeja de demo (filas 1–2, 3–4, 5–6, 13, 14, 15 y 18 de la tabla de la spec funcional): correo + chat del mismo pedido ≥ `UMBRAL_FUSION`; entre solicitantes ≥ `UMBRAL_FUSION`; mismo PDF + misma contraparte ≥ `UMBRAL_FUSION`; misma contraparte con otro propósito en `[UMBRAL_REVISION, UMBRAL_FUSION)`; otra contraparte, otro tipo conocido o fuera de la ventana → 0; un tipo `desconocido` no veta.
- **CA:** CA-16, CA-18, CA-19 (unitario).
- **Verificación:** `node --test test/similitud.test.ts`.
- **Depende de:** T2, T3, T4.

## T9 · Asociación (G2)

- **Archivos:** `src/asociar.ts`, `test/asociar.test.ts`.
- **Estado:** ninguno (lee `VistaPedido`).
- **Qué hacer:** §5.7.
- **Test:** `In-Reply-To` de un mensaje del pedido → `hilo`; `References` también; chat con `hiloOrigen` del pedido → `hilo`; `P-0002` en el asunto → `id_en_asunto`; en el cuerpo también; `P-9999` se ignora y se sigue a duplicado; hilo e ID de un remitente que no es solicitante no asocian; si aplican hilo e ID a pedidos distintos, gana hilo; duplicado sobre umbral → `existente`; zona gris → `nuevo` con `posibleDuplicado`; empate de confianza → el pedido creado antes.
- **CA:** CA-12, CA-13, CA-14 (unitario).
- **Verificación:** `node --test test/asociar.test.ts`.
- **Depende de:** T8.

## T10 · Orquestación del Intake (G2)

- **Archivos:** `src/intake.ts`, `test/intake.test.ts`.
- **Estado:** el estado de la corrida (pedidos, contador de IDs, derivados, salidas); único dueño (§1).
- **Qué hacer:** §5.8 completo.
- **Test (con `mensaje()` de `test/ayudas.ts`):**
  - Un NDA completo → `P-0001`, `recibido`, eventos `pedido_creado` y `derivado_a_triage`, una derivación.
  - Un proveedor sin plazo → `incompleto`, `pedido_incompleto` con `['plazo']`, un aviso con solo ID, destinatario, canal, faltantes y el texto fijo.
  - Respuesta en hilo con «Plazo: 6 meses» → `mensaje_asociado` (hilo, 1), `datos_completados` `['plazo']`, `recibido`, una derivación.
  - Desconocido → faltante `tipo` y aviso; respuesta «Es un NDA para…» → tipo `nda`, `datos_completados` incluye `tipo`.
  - Un campo existente no se pisa; aviso repetido solo si cambian los faltantes; un tipo conocido no cambia.
  - Duplicado del mismo solicitante → no crea pedido, no suma solicitante.
  - Duplicado de otro solicitante → lo suma al final y emite `solicitante_agregado`.
  - Zona gris → pedido nuevo con `posible_duplicado` y entrada en `posiblesDuplicados`.
  - ID de un no solicitante → pedido nuevo; no lo suma al pedido mencionado.
  - Un pedido completo al que se le fusiona otro mensaje no se deriva dos veces.
  - Mensajes desordenados → IDs por orden cronológico; `idOrigen` repetido se ignora.
  - Todo evento tiene `actor: 'intake'`, `en` igual al `recibidoEn` del mensaje y solo claves de `DetalleEvento`.
- **CA:** CA-7, CA-9, CA-11, CA-12, CA-14, CA-15, CA-16, CA-17, CA-18, CA-20, CA-21.
- **Verificación:** `node --test test/intake.test.ts`.
- **Depende de:** T3, T4, T9.

## T11 · Evaluación

- **Archivos:** `src/evaluar.ts`, `test/evaluar.test.ts`.
- **Estado:** ninguno.
- **Qué hacer:** §5.9 y formato §3.3.
- **Test:** con un `ResultadoIntake` y un `Esperado` armados a mano: una fusión esperada y obtenida (VP), una obtenida no esperada (FP), una esperada no obtenida (FN); precisión 0,5 y recall 0,5; sin fusiones ni esperadas → 1 y 1; faltantes al ingresar desde el primer `pedido_incompleto`; diferencias por tipo, estado, solicitantes, faltantes, pedido faltante y sobrante; errores de lectura que coinciden.
- **CA:** CA-23.
- **Verificación:** `node --test test/evaluar.test.ts`.
- **Depende de:** T1 (usa solo tipos; se puede hacer en paralelo con T2–T10).

## T12 · Resumen y CLI

- **Archivos:** `src/resumen.ts`, `src/cli.ts`, `test/cli.test.ts`.
- **Estado:** ninguno (arma el `Reporte` y lo imprime o escribe).
- **Qué hacer:** §5.10 y §3.4. El test lanza `node src/cli.ts` con `child_process.spawnSync` sobre carpetas temporales.
- **Test:** bandeja vacía con `directorio.json` → código 0, stdout con `0 mensajes, 0 pedidos` y `Sin esperado.json`; ruta inexistente → código 1 y stderr con la ruta; sin `directorio.json` → código 1; bandeja chica (un correo completo) con `--salida` → archivo JSON con `pedidos`, `eventos` y `evaluacion: null`.
- **CA:** CA-6, CA-24 (parte del comando).
- **Verificación:** `node --test test/cli.test.ts`.
- **Depende de:** T7, T10, T11.

## T13 · Bandeja de demo, escenario completo y README (G2)

- **Archivos:** `fixtures/bandeja-demo/correo/m01.eml` … `m12.eml`, `fixtures/bandeja-demo/chat/c01.json` … `c08.json`, `fixtures/bandeja-demo/directorio.json`, `fixtures/bandeja-demo/esperado.json`, `test/escenario.test.ts`, `test/privacidad.test.ts`, `README.md` (de `intake/`). Si la calibración lo pide: `src/similitud.ts`, `src/normalizar.ts` (stopwords), `src/extraer.ts`, `src/clasificar.ts` y sus tests.
- **Estado:** fixtures; eventualmente las constantes de §5.6.
- **Qué hacer:**
  1. Escribir los 20 mensajes de la tabla «Bandeja de demo» de la spec funcional, con datos ficticios (`empresa.test`, razones sociales inventadas), fechas en el orden de la tabla y todas dentro de 72 h desde `m01`, salvo `m11` (10 días después de `m02`). Los `.eml` con `Message-ID` `<mNN@empresa.test>`, `Date`, `From`, `To: legales@empresa.test` y, en m05 y m10, `In-Reply-To`/`References` al mensaje que responden. m03 y c03 llevan el mismo PDF ficticio (bytes idénticos); m10 lleva otro.
  2. `directorio.json` con `U01`–`U05` (sin `U99`).
  3. `esperado.json` con los 12 pedidos, 1 posible duplicado (m07 → m01) y 1 error (`chat/c08.json`, `autor_desconocido`), según la tabla.
  4. `test/escenario.test.ts`: `leerBandeja('fixtures/bandeja-demo')` → `procesarBandeja` → `evaluar`; verifica los totales de la spec funcional (19 mensajes, 12 pedidos, 3 fusiones por duplicado, 3 por hilo, 1 por ID, 1 posible duplicado, 10 derivaciones, 2 incompletos), precisión y recall de duplicados y de faltantes = 1, `diferencias` vacía, y que dos corridas dan el mismo JSON.
  5. `test/privacidad.test.ts`: sobre la misma corrida, junta asuntos, líneas de cuerpo de más de 12 caracteres, nombres de adjuntos, contenido de adjuntos en base64 y valores de `campos`; verifica que ninguno aparece en `JSON.stringify` de eventos, avisos y errores, ni en `resumen(reporte)`. Los cuerpos de la bandeja no llevan líneas que sean solo un email (los emails sí pueden aparecer en eventos como «quién»).
  6. Si algún caso no da lo esperado, ajustar primero la redacción del mensaje (sin cambiar qué caso cubre); solo si no alcanza, recalibrar constantes o reglas y actualizar los tests de T3, T4 y T8 en la misma tarea. Anotar en el README los valores finales.
  7. Actualizar `intake/README.md`: requisitos (Node 26), `npm install`, `npm start`, `npm start -- --salida reporte.json`, `npm test`, `npm run typecheck`; estructura de la bandeja y formatos (enlace a la spec técnica); qué muestra el resumen; umbrales y campos mínimos como supuestos a validar. Sacar «Elegir el stack» y «Definir los campos mínimos» de «Pendiente» (quedan como supuestos a validar con Legales).
- **CA:** CA-22, CA-24 y, de punta a punta, CA-1 a CA-21 y CA-23.
- **Verificación:** `npm run typecheck && npm test && npm start`.
- **Depende de:** T12 (y G2 por la posible recalibración).
