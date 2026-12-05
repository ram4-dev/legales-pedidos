---
task: intake-recepcion
type: spec-funcional
repo: legales-pedidos
fuentes: ticket.md, 02-research-intake.md, 03-design-discussion-intake.md
---

# Spec funcional: Intake

Comportamiento observable del Intake. La interfaz es un comando de terminal: no hay UI, así que no aplican anchos de pantalla. Las firmas, formatos y algoritmos están en `05-spec-tecnica-intake.md`.

## Glosario

- **Bandeja**: carpeta con `correo/*.eml`, `chat/*.json`, `directorio.json` y, opcional, `esperado.json`. Simula el buzón `legales@empresa.test` y el canal de chat de Legales.
- **Mensaje**: un `.eml` o un `.json` de chat, ya leído y traducido al formato común (`MensajeEntrante`).
- **Pedido**: unidad de trabajo con ID `P-0001`, tipo, solicitantes, campos, faltantes, estado y mensajes.
- **Solicitante**: email de quien pidió. En chat sale de traducir el autor con el directorio.
- **Confianza**: número entre 0 y 1 que mide qué tan probable es que un mensaje sea el mismo pedido que uno existente.
- **Reporte**: salida JSON completa de una corrida (pedidos, fusiones, posibles duplicados, derivaciones, avisos, eventos, errores de lectura y evaluación).
- **Resumen**: texto que el comando imprime en la terminal. Cuenta como log.

## Reglas generales

- Los mensajes se procesan en orden cronológico (`recibidoEn`). Si dos tienen la misma fecha, se ordenan por `idOrigen`. Esto hace que los IDs sean deterministas.
- La corrida no usa el reloj: la fecha de cada evento es la del mensaje que lo causó. Dos corridas sobre la misma bandeja dan el mismo reporte, byte por byte.
- Tipos: `nda`, `proveedor`, `revision_documento`, `desconocido`.
- Estados que asigna el Intake: `recibido` (datos completos, derivado a Triage) e `incompleto`.
- Campos mínimos por tipo (supuesto a validar con Legales, Q2):

| Tipo | Campos mínimos |
|---|---|
| `nda` | `contraparte`, `proposito` |
| `proveedor` | `contraparte`, `proposito`, `objeto_servicio`, `plazo` |
| `revision_documento` | `contraparte`, `proposito`, `documento_adjunto` |
| `desconocido` | `tipo` |

## Criterios de aceptación

### Lectura de la bandeja

**CA-1 · Correo `.eml`.**
Dado un `.eml` válido en `correo/` con `From`, `Date`, `Message-ID`, asunto, texto y un PDF adjunto,
cuando se lee la bandeja,
entonces se obtiene un mensaje con canal `correo`, el email del remitente en minúsculas, la fecha en ISO 8601, el `Message-ID` como `idOrigen`, los `In-Reply-To` y `References` como hilo, el asunto, el texto y el adjunto con nombre saneado, tipo MIME, tamaño y SHA-256 (no el contenido).

**CA-2 · Correo inválido o sin datos mínimos.**
Dado un `.eml` sin `From` o sin `Date`, o que no se puede parsear,
cuando se lee la bandeja,
entonces ese archivo no genera mensaje, el reporte registra un error de lectura con el nombre del archivo y un motivo (`sin_remitente`, `sin_fecha` o `eml_invalido`), y el resto de la bandeja se procesa igual.
Si falta solo el `Message-ID`, el mensaje se lee con `idOrigen` = `eml:<nombre-de-archivo>`.

**CA-3 · Mensaje de chat.**
Dado un `.json` válido en `chat/` (formato de la spec técnica §3.1) cuyo `autor` está en el directorio,
cuando se lee la bandeja,
entonces se obtiene un mensaje con canal `chat`, `idOrigen` = `chat:<id>`, hilo = `chat:<hilo>` si tiene hilo (o vacío), sin asunto, con el texto y los adjuntos con hash.

**CA-4 · Traducción de autor por directorio.**
Dado un mensaje de chat con `autor` `U01` y un directorio que mapea `U01` a `laura.gomez@empresa.test`,
cuando se lee,
entonces el remitente del mensaje es `laura.gomez@empresa.test`, y desde ahí un correo y un chat de la misma persona tienen el mismo solicitante.

**CA-5 · Autor desconocido o chat inválido.**
Dado un `.json` de chat con un `autor` que no está en el directorio, o con JSON inválido, o sin alguno de los campos obligatorios,
cuando se lee la bandeja,
entonces no se crea ningún pedido con ese archivo, el reporte registra un error con el nombre del archivo y el motivo (`autor_desconocido`, `json_invalido` o `campo_faltante`), y el resto se procesa.

**CA-6 · Bandeja vacía o inexistente.**
Dada una bandeja sin mensajes,
cuando se corre el comando,
entonces termina con código 0, el reporte tiene cero pedidos y el resumen dice «0 mensajes, 0 pedidos».
Dada una ruta que no existe o sin `directorio.json`, el comando termina con código 1 y un mensaje de error que nombra la ruta, sin procesar nada.

### Creación, tipo y campos

**CA-7 · Pedido nuevo con ID.**
Dado un mensaje que no pertenece a ningún pedido existente (CA-12 a CA-17),
cuando se procesa,
entonces se crea un pedido con el siguiente ID secuencial (`P-0001`, `P-0002`, …), el remitente como único solicitante, el mensaje en `mensajes`, sus adjuntos (solo metadatos y hash) y un evento `pedido_creado`.

**CA-8 · Tipo por reglas.**
Dado un mensaje cuyo texto normalizado (asunto + cuerpo, sin citas ni firma) tiene más señales de un tipo que de los otros (por ejemplo «NDA» o «confidencialidad» para `nda`; «proveedor» o «contrato de servicio» para `proveedor`; «revisar» o «nos mandaron» para `revision_documento`),
cuando se crea el pedido,
entonces su tipo es ese.

**CA-9 · Tipo desconocido.**
Dado un mensaje sin señales de ningún tipo, o con empate entre dos o más tipos,
cuando se crea el pedido,
entonces su tipo es `desconocido`, sus faltantes son `["tipo"]`, queda `incompleto` y se le avisa al solicitante (CA-11).

**CA-10 · Extracción y validación de campos mínimos.**
Dado un mensaje de tipo conocido,
cuando se crea o actualiza el pedido,
entonces se extraen los campos de su tipo (por etiqueta `Campo: valor` o por los patrones de la spec técnica §5.3), `documento_adjunto` se considera presente si el pedido tiene al menos un adjunto, y `faltantes` lista, en el orden de la tabla de campos mínimos, los que no se encontraron.
Dado que no falta ninguno, el pedido queda `recibido` y se deriva a Triage (CA-20).

**CA-11 · Incompleto con aviso sin contenido.**
Dado un pedido con al menos un campo faltante,
cuando se crea,
entonces queda `incompleto`, se emite `pedido_incompleto` con los nombres de los faltantes y se genera un aviso para cada solicitante con solo: ID del pedido, email del destinatario, canal y nombres de los campos faltantes, más un texto fijo que indica responder en el mismo hilo o incluir el ID en el asunto o el texto.
El aviso no incluye asunto, cuerpo, valores de campos ni adjuntos.

### Asociación a un pedido existente

El orden es: hilo, después ID en asunto o texto, después duplicado. La primera regla que aplica gana.

**CA-12 · Respuesta en el mismo hilo completa datos.**
Dado un pedido `incompleto` creado por un correo de `ana.torres@empresa.test` al que le falta `plazo`,
cuando llega un correo de la misma persona con `In-Reply-To` o `References` que contiene el `Message-ID` de un mensaje del pedido y con «Plazo: 6 meses»,
entonces el mensaje se asocia al pedido (fusión con motivo `hilo` y confianza 1), se emite `mensaje_asociado`, el campo se completa, se emite `datos_completados` con `["plazo"]`, el pedido pasa a `recibido` y se deriva a Triage.
Lo mismo vale para chat: un mensaje con `hilo` igual al `id` de un mensaje del pedido.

**CA-13 · Respuesta con el ID en el asunto o el texto.**
Dado un pedido `P-0005` incompleto cuyo solicitante es `martin.ruiz@empresa.test`,
cuando llega un mensaje de esa persona, sin encabezados de hilo que coincidan, con `P-0005` en el asunto o el texto,
entonces se asocia a `P-0005` con motivo `id_en_asunto` y confianza 1, y se completan los campos como en CA-12.
Si el ID mencionado no existe, se ignora y se sigue con la detección de duplicados.

**CA-14 · Hilo e ID solo valen para quien ya es solicitante.**
Dado un pedido `P-0001` cuyo único solicitante es `laura.gomez@empresa.test`,
cuando `ana.torres@empresa.test` manda un mensaje con `P-0001` en el asunto (o responde en un hilo de ese pedido),
entonces el mensaje no se asocia por hilo ni por ID, Ana no se agrega como solicitante, y el mensaje sigue a la detección de duplicados (CA-15 a CA-18).
Motivo: conocer un ID no puede dar acceso al estado de un pedido ajeno.

**CA-15 · Valores existentes no se pisan; aviso solo si cambian los faltantes.**
Dado un pedido con `contraparte` ya extraída,
cuando un mensaje asociado trae otra contraparte,
entonces el valor original se mantiene.
Dado que tras asociar un mensaje siguen faltando campos y la lista cambió, se emite `pedido_incompleto` y un aviso nuevo con los faltantes actuales; si la lista no cambió, no se repite el aviso.
Dado un pedido `desconocido`, al asociar un mensaje se reclasifica con el texto de todos sus mensajes; si sale un tipo conocido, el tipo se fija (`datos_completados` incluye `tipo`) y se revalida con los campos mínimos de ese tipo. Un tipo conocido no se cambia nunca.

### Duplicados

**CA-16 · Duplicado correo + chat del mismo solicitante se fusiona.**
Dado `P-0001` (NDA con Acme Logística S.A., creado por correo de Laura),
cuando llega dentro de la ventana de tiempo un chat de Laura que pide un NDA con Acme Logística para lo mismo y su confianza es mayor o igual a `UMBRAL_FUSION`,
entonces el chat se agrega a `P-0001` (fusión con motivo `duplicado` y su confianza), se emite `mensaje_asociado`, no se crea otro pedido y no se agrega solicitante.

**CA-17 · Duplicado entre solicitantes distintos suma solicitantes (Q4).**
Dado `P-0002` creado por Martín,
cuando llega un mensaje de Sofía cuya confianza contra `P-0002` es mayor o igual a `UMBRAL_FUSION`,
entonces el mensaje se fusiona en `P-0002`, Sofía se agrega a `solicitantes` (después de Martín) y se emite `solicitante_agregado` con el email de Sofía, motivo `duplicado` y la confianza.

**CA-18 · Zona gris: posible duplicado, sin fusión.**
Dado `P-0001`,
cuando llega un mensaje cuya mejor confianza contra los pedidos existentes está entre `UMBRAL_REVISION` (incluido) y `UMBRAL_FUSION` (excluido),
entonces se crea un pedido nuevo, se emite sobre él `posible_duplicado` con el ID candidato y la confianza, y el reporte lo lista en `posiblesDuplicados` para que Legales decida. No se agrega ningún solicitante a `P-0001`.

**CA-19 · Mensajes parecidos que no son el mismo pedido.**
Dado `P-0001` (NDA con Acme Logística S.A.),
cuando llega un mensaje con texto casi igual pero con otra contraparte conocida (Beta Transportes S.A.), o con la misma contraparte y otro tipo conocido (contrato de proveedor), o idéntico pero fuera de la ventana de tiempo,
entonces su confianza contra `P-0001` es 0, se crea un pedido nuevo y no hay fusión ni posible duplicado contra `P-0001`.

### Salidas hacia otras piezas

**CA-20 · Derivación a Triage simulada.**
Dado un pedido que queda con todos sus campos mínimos,
cuando se completa (al crearse o después),
entonces se registra una única derivación con el ID, el tipo y la fecha, y se emite `derivado_a_triage`. El Intake no decide la ruta. Un pedido nunca se deriva dos veces, aunque después se le fusionen más mensajes.

**CA-21 · Eventos de auditoría.**
Dada cualquier corrida,
cuando se procesa cada mensaje,
entonces cada cambio genera un evento con `en`, `actor: "intake"`, `pedidoId`, `accion` (una de `pedido_creado`, `mensaje_asociado`, `solicitante_agregado`, `pedido_incompleto`, `datos_completados`, `derivado_a_triage`, `posible_duplicado`) y un `detalle` limitado a: `idOrigen`, `canal`, `motivo`, `confianza`, `campos` (nombres), `solicitante`, `candidato` y `tipo`.

**CA-22 · Ningún evento, aviso ni log lleva contenido.**
Dada la corrida completa sobre la bandeja de demo,
cuando se serializan los eventos, los avisos, los errores de lectura y el resumen impreso,
entonces ninguno contiene el asunto de ningún mensaje, ninguna línea del cuerpo de más de 12 caracteres, ningún nombre de adjunto, ningún contenido de adjunto ni ningún valor de campo extraído (por ejemplo, el nombre de una contraparte o el propósito).

### Evaluación

**CA-23 · Evaluación contra `esperado.json`.**
Dada una bandeja con `esperado.json` (formato en la spec técnica §3.3),
cuando se corre el comando,
entonces el reporte y el resumen incluyen:
- **Duplicados**: verdaderos positivos, falsos positivos, falsos negativos, precisión y recall de las fusiones con motivo `duplicado`.
- **Posibles duplicados**: esperados vs. marcados.
- **Faltantes al ingresar**: precisión y recall sobre los pares (pedido, campo) del primer `pedido_incompleto` de cada pedido.
- **Pedidos**: esperados vs. obtenidos, y la lista de pedidos cuyo tipo, estado final o faltantes finales no coinciden.
Si un denominador es 0, la métrica vale 1. Sin `esperado.json`, el reporte no tiene evaluación y el resumen lo dice.

**CA-24 · Resultado observable de la demo.**
Dada la bandeja `fixtures/bandeja-demo`,
cuando se corre `npm start` dentro de `intake/`,
entonces se imprime un resumen con: mensajes leídos, errores de lectura, pedidos por estado y tipo, fusiones por motivo, posibles duplicados, avisos, derivaciones y la evaluación. Con los umbrales iniciales, precisión y recall de duplicados valen 1 y la lista de diferencias está vacía.
Con `--salida <archivo>`, además se escribe el reporte JSON en ese archivo.

## Bandeja de demo

Todo es ficticio, con dominio `empresa.test`. Las fechas siguen el orden de la tabla (noviembre de 2026, separadas por minutos u horas y todas dentro de 72 h desde `m01`), salvo `m11`, que llega 10 días después de `m02`. Con ese orden, los IDs esperados son los de la columna «Pedido».

Personas (y su ID de chat): Laura Gómez `U01` (Comercial), Martín Ruiz `U02` (Compras), Sofía Paz `U03` (Compras), Diego Álvarez `U04` (Comercial), Ana Torres `U05` (Compras). `U99` no está en el directorio.

| # | Archivo | Remitente | Contenido (resumen) | Resultado esperado | Pedido | CA |
|---|---|---|---|---|---|---|
| 1 | `correo/m01.eml` | Laura | NDA con Acme Logística S.A. para evaluar la integración del sistema de envíos | Completo, Triage | P-0001 | 7, 8, 10, 20 |
| 2 | `chat/c01.json` | U01 | «Necesito un NDA con Acme Logística para evaluar la integración de envíos, también lo mandé por mail» | Duplicado mismo solicitante | P-0001 | 4, 16 |
| 3 | `correo/m02.eml` | Martín | Contrato de servicio con Limpiezas Sur S.R.L., limpieza de oficinas, 12 meses, con propósito | Completo, Triage | P-0002 | 10 |
| 4 | `chat/c02.json` | U03 | Contrato de servicio con Limpiezas Sur por la limpieza de las oficinas, 12 meses | Duplicado entre solicitantes, Sofía sumada | P-0002 | 17 |
| 5 | `correo/m03.eml` | Diego | Revisar el contrato que nos mandó Gamma Software S.A. por licencias, con `contrato-gamma.pdf` | Completo, Triage | P-0003 | 1, 10 |
| 6 | `chat/c03.json` | U04 | «Les paso de nuevo el contrato de Gamma Software S.A. para revisar», mismo PDF | Duplicado por hash y contraparte | P-0003 | 16 |
| 7 | `correo/m04.eml` | Ana | Contrato con proveedor Epsilon Catering S.R.L., con propósito, sin objeto ni plazo | Incompleto `[objeto_servicio, plazo]`, aviso | P-0004 | 11 |
| 8 | `correo/m05.eml` | Ana | Respuesta a m04 (`In-Reply-To`) con «Objeto: catering para eventos» y «Plazo: 6 meses» | Completa por hilo, Triage | P-0004 | 12 |
| 9 | `chat/c04.json` | U02 | «Necesito un NDA, ¿me ayudan?» | Incompleto `[contraparte, proposito]`, aviso | P-0005 | 11 |
| 10 | `correo/m06.eml` | Martín | Asunto «P-0005 datos del NDA», contraparte Zeta Seguridad S.A. y propósito | Completa por ID, Triage | P-0005 | 13 |
| 11 | `chat/c05.json` | U01 | «Tengo que firmar algo con Omega Datos S.A., ¿me ayudan?» | Desconocido, incompleto `[tipo]`, aviso | P-0006 | 9 |
| 12 | `chat/c06.json` | U01 | En el hilo de c05: «Es un NDA para compartir el modelo de datos» | Tipo `nda` por hilo, completo, Triage | P-0006 | 12, 15 |
| 13 | `correo/m07.eml` | Diego | NDA con Acme Logística S.A. para compartir el pronóstico de ventas | Zona gris contra P-0001: pedido nuevo + posible duplicado | P-0007 | 18 |
| 14 | `correo/m08.eml` | Sofía | NDA con Beta Transportes S.A. para evaluar la integración del sistema de envíos (texto casi igual a m01) | Otra contraparte: no se fusiona | P-0008 | 19 |
| 15 | `chat/c07.json` | U02 | Contrato de servicio con Acme Logística, objeto transporte de muestras, con propósito, sin plazo | Otro tipo que P-0001: no se fusiona; incompleto `[plazo]` | P-0009 | 19, 11 |
| 16 | `correo/m09.eml` | Laura | Revisar el acuerdo que nos mandó Delta Consultores S.A., sin adjunto | Incompleto `[documento_adjunto]`, aviso | P-0010 | 11 |
| 17 | `correo/m10.eml` | Laura | Respuesta a m09 con el PDF adjunto | Completa por hilo, Triage | P-0010 | 12 |
| 18 | `correo/m11.eml` | Martín | Mismo texto que m02, 10 días después | Fuera de ventana: pedido nuevo, completo | P-0011 | 19 |
| 19 | `correo/m12.eml` | Ana | Asunto «Consulta P-0001», «¿En qué quedó el pedido?» | No se asocia a P-0001 (Ana no es solicitante); desconocido, incompleto `[tipo]` | P-0012 | 14, 9 |
| 20 | `chat/c08.json` | U99 | Pedido cualquiera | Error `autor_desconocido`, sin pedido | — | 5 |

Totales esperados: 20 archivos, 1 error de lectura, 19 mensajes, 12 pedidos, 3 fusiones por duplicado, 3 por hilo, 1 por ID, 1 posible duplicado, 2 pedidos incompletos al final (P-0009 y P-0012), 10 derivaciones a Triage y 6 pedidos con faltantes al ingresar.

El implementador puede ajustar la redacción de cada mensaje para que las reglas de extracción la reconozcan, siempre que se mantenga el caso que cubre y el resultado esperado.

## Fuera de alcance

- Lectura real del buzón o del canal; adaptadores de Slack, Google Chat o Teams.
- Verificar que el `To` del correo sea `legales@` o filtrar por canal de chat: la carpeta es el buzón.
- Triage, Gestor, notificaciones reales, API de permisos y persistencia: todo en memoria y como salidas del reporte.
- Deshacer una fusión o resolver un posible duplicado (lo decide Legales fuera del Intake).
- Estados posteriores (`en_triage`, `fusionado` como pedido aparte, etc.).
- Interfaz gráfica.
- Umbrales calibrados con mensajes reales (quedan como pendiente a validar).
