---
task: issue-5-asociacion-orquestacion
type: spec-funcional
repo: legales-pedidos
fuentes: ticket.md, 02-research-asociacion.md, 03-design-discussion-asociacion.md (RDQ1, D1–D17), ../intake-recepcion/04-spec-funcional-intake.md
---

# Spec funcional: asociación y orquestación del Intake (issue 5)

Comportamiento observable de `procesarBandeja(mensajes)`. No hay UI ni comando nuevo en este issue (el CLI es T12), así que no aplican anchos de pantalla.

**Base.** Los CA conservan el número y el texto de [04-spec-funcional-intake](../intake-recepcion/04-spec-funcional-intake.md) (en adelante, «04 previa»). Acá se repiten resumidos y con las precisiones del diseño de este issue. Si algo no coincide, la precedencia es: [03-design-discussion-asociacion](03-design-discussion-asociacion.md) > [02-research](02-research-asociacion.md) > [ticket](ticket.md) > 04 previa. **El único cambio de comportamiento es CA-14**, ajustado por RDQ1 y dividido en CA-14a (hilo) y CA-14b (ID).

Datos de ejemplo, todos ficticios: Laura Gómez `laura.gomez@empresa.test`, Martín Ruiz `martin.ruiz@empresa.test`, Sofía Paz `sofia.paz@empresa.test`, Diego Álvarez `diego.alvarez@empresa.test`, Ana Torres `ana.torres@empresa.test`. Empresas: Acme Logística S.A., Beta Transportes S.A., Limpiezas Sur S.R.L., Gamma Software S.A., Omega Datos S.A.

## Reglas de la corrida (sin cambios respecto de la 04 previa)

- Los mensajes se procesan por `recibidoEn` y, si hay empate, por `idOrigen` (comparación de strings, sin locale). El arreglo de entrada no se modifica.
- La fecha (`en`) de cada evento, aviso y derivación es el `recibidoEn` del mensaje que lo causó. No se usa el reloj.
- Orden de asociación: hilo, después ID en asunto o texto, después duplicado. La primera regla que aplica gana.
- `UMBRAL_FUSION` = 0,5, `UMBRAL_REVISION` = 0,35 y `VENTANA_HORAS` = 72 son valores iniciales. Se recalibran en T13.

## Criterios de aceptación

### Creación

**CA-7 · Pedido nuevo con ID secuencial y determinista.**
- Dado un mensaje que no se asocia a ningún pedido (CA-12 a CA-18), cuando se procesa, entonces se crea un pedido con el siguiente ID (`P-0001`, `P-0002`, …), con el remitente como único solicitante, el `idOrigen` como `mensajes[0]` y sus adjuntos sin repetir `sha256` (si hay dos con el mismo hash, queda el primero). Se emite `pedido_creado` con `{ idOrigen, canal, tipo, solicitante }`.
- Dados dos mensajes sin relación que llegan en el arreglo en orden inverso al cronológico, cuando se procesan, entonces `P-0001` es el más antiguo.
- Dado un mensaje cuyo `idOrigen` ya se procesó en la corrida, cuando se procesa, entonces se ignora: no crea pedido, no se asocia y no emite eventos.

**CA-9 · Tipo desconocido.**
Dado un mensaje sin señales de tipo, o con empate (por ejemplo «Tengo que firmar algo con Omega Datos S.A., ¿me ayudan?»), cuando crea un pedido, entonces el tipo es `desconocido`, los faltantes son `["tipo"]`, el estado es `incompleto`, se emite `pedido_incompleto` con `campos: ["tipo"]` y se avisa al solicitante (CA-11).

**CA-11 · Incompleto con aviso sin contenido.**
Dado un pedido nuevo con al menos un faltante (por ejemplo, un contrato de servicio con Limpiezas Sur S.R.L. sin plazo), cuando se crea, entonces:
- queda `incompleto` y se emite `pedido_incompleto` con `campos` igual a los faltantes, en el orden de la tabla de campos mínimos;
- se genera un aviso por solicitante, en el orden de `solicitantes`, con exactamente `{ pedidoId, para, canal, faltantes, texto, en }`. El texto es fijo: `Pedido P-0001: faltan datos (plazo). Responda en este mismo hilo o incluya P-0001 en el asunto o el texto.`;
- el aviso no incluye asunto, cuerpo, valores de campos ni nombres de adjuntos;
- el canal del aviso es el del último mensaje de ese solicitante en el pedido (al crearse, el del mensaje).

### Asociación a un pedido existente

**CA-12 · Respuesta en el hilo completa datos.**
Dado `P-0001` `incompleto`, creado por un correo de Ana con faltante `plazo`, cuando llega un correo de Ana cuyo `hiloOrigen` contiene el `idOrigen` de un mensaje de `P-0001` (por `In-Reply-To` o `References`) y que trae «Plazo: 6 meses», entonces:
- se registra la fusión `{ motivo: 'hilo', confianza: 1 }` y se emite `mensaje_asociado`;
- el campo se completa y se emite `datos_completados` con `campos: ["plazo"]`;
- el pedido queda `recibido` y se deriva una vez (CA-20).

Lo mismo vale para el chat: un mensaje con `hiloOrigen: ["chat:c05"]` se asocia al pedido que contiene `chat:c05`. Si el remitente no es solicitante, aplica CA-14a.

**CA-13 · Respuesta con el ID en el asunto o el texto.**
Dado `P-0001` incompleto, cuyo solicitante es Martín, cuando llega un mensaje de Martín sin hilo de ningún pedido y con `P-0001` en el asunto o en el cuerpo (en mayúsculas o minúsculas), entonces se asocia con `{ motivo: 'id_en_asunto', confianza: 1 }` y se completan campos como en CA-12. Si el ID mencionado no existe (por ejemplo `P-9999`), se ignora y el mensaje sigue a la detección de duplicados.

**CA-14 · (AJUSTADO por RDQ1) Hilo e ID frente a quien no es solicitante.**
Esto reemplaza CA-14 de la 04 previa. Allí, hilo e ID solo valían para quien ya era solicitante. Ahora esa condición queda solo para el ID.

- **CA-14a · El hilo asocia y suma al remitente.** Dado `P-0001`, cuyo único solicitante es Laura, cuando Ana manda un mensaje cuyo `hiloOrigen` contiene el `idOrigen` de un mensaje de `P-0001`, entonces:
  - se asocia a `P-0001` con `{ motivo: 'hilo', confianza: 1 }`, sin calcular confianza de duplicado y sin crear pedido, aunque el texto se parezca a otro pedido o no se parezca a ninguno;
  - Ana se agrega al final de `solicitantes` y se emite, después de `mensaje_asociado`, `solicitante_agregado` con `{ solicitante: 'ana.torres@empresa.test', motivo: 'hilo', confianza: 1 }`;
  - desde ahí recibe avisos como cualquier solicitante (CA-15).

  El acceso al contenido del pedido lo sigue decidiendo la API de permisos, fuera del Intake. Si el hilo coincide con mensajes de varios pedidos, gana el creado primero.
- **CA-14b · El ID no asocia a quien no es solicitante.** Dado `P-0001`, cuyo único solicitante es Laura, cuando Ana manda un mensaje sin hilo de ningún pedido y con `P-0001` en el asunto o el texto, entonces no se asocia por ID y el mensaje sigue a la detección de duplicados normal:
  - si su confianza contra un pedido es mayor o igual a `UMBRAL_FUSION`, se fusiona y se suma a Ana con motivo `duplicado` (CA-17);
  - si está en la zona gris, se crea un pedido nuevo con posible duplicado (CA-18);
  - si no, se crea un pedido nuevo sin marca. Por ejemplo, «Consulta P-0001 / ¿En qué quedó el pedido?» da `P-0002` `desconocido`, sin fusión y con Laura como única solicitante de `P-0001`.

**CA-15 · No se pisan valores; aviso solo si cambian los faltantes; reclasificación.**
- Dado un pedido con `contraparte` ya extraída, cuando un mensaje asociado trae otra contraparte, entonces se mantiene la original. Los campos nuevos se agregan.
- Dado un pedido `incompleto`, cuando se le asocia un mensaje y siguen faltando campos:
  - si la lista cambió, se emite `pedido_incompleto` con los faltantes actuales y un aviso por solicitante, incluidos los que se sumaron por hilo o por duplicado;
  - si la lista no cambió, no hay evento ni aviso, ni siquiera para un solicitante recién sumado.
- Dado un pedido `desconocido`, cuando se le asocia un mensaje, entonces se reclasifica con el texto de todos sus mensajes en orden de llegada. Si sale un tipo conocido, el tipo se fija, `datos_completados` incluye `tipo` y se revalida con los campos mínimos de ese tipo.
- Un tipo conocido no cambia nunca, aunque el mensaje asociado tenga señales de otro tipo.
- Un pedido `recibido` no vuelve a `incompleto`.

### Duplicados

**CA-16 · Duplicado del mismo solicitante se fusiona.**
Dado `P-0001`, un NDA con Acme Logística S.A. creado por un correo de Laura, cuando dentro de las 72 h llega un chat de Laura que pide un NDA con Acme Logística para lo mismo, y su confianza es mayor o igual a `UMBRAL_FUSION`, entonces el chat se agrega a `P-0001` con la fusión `{ motivo: 'duplicado', confianza }` y se emite `mensaje_asociado`. No se crea pedido ni se agrega solicitante. Lo mismo pasa con un reenvío del mismo PDF (mismo `sha256`) con la misma contraparte.

**CA-17 · Duplicado de otro solicitante lo suma (Q4).**
Dado `P-0002`, creado por Martín, cuando llega un mensaje de Sofía cuya confianza contra `P-0002` es mayor o igual a `UMBRAL_FUSION`, entonces se fusiona, Sofía queda en `solicitantes` después de Martín y se emite `solicitante_agregado` con `{ solicitante: 'sofia.paz@empresa.test', motivo: 'duplicado', confianza }`.

**CA-18 · Zona gris: posible duplicado.**
Dado `P-0001`, cuando llega un mensaje sin hilo ni ID propio cuya mejor confianza está en `[UMBRAL_REVISION, UMBRAL_FUSION)` (por ejemplo, un NDA con Acme Logística S.A. para compartir el pronóstico de ventas), entonces:
- se crea un pedido nuevo y, después de `pedido_creado`, se emite sobre él `posible_duplicado` con `{ idOrigen, candidato: 'P-0001', confianza }`;
- `posiblesDuplicados` recibe `{ pedidoId, candidato: 'P-0001', idOrigen, confianza }`;
- `P-0001` no cambia: no suma mensaje ni solicitante.

Si dos pedidos empatan en confianza, el candidato es el creado primero.

**CA-19 · Parecidos que no son el mismo pedido.**
Dado `P-0001`, un NDA con Acme Logística S.A., cuando llega un mensaje casi igual con otra contraparte (Beta Transportes S.A.), o con la misma contraparte y otro tipo conocido (contrato de servicio), o idéntico pero a más de 72 h de todos los mensajes del pedido, entonces su confianza contra `P-0001` es 0 y se crea un pedido nuevo sin fusión ni posible duplicado contra `P-0001`. Exactamente 72 h todavía cuenta como dentro de la ventana. Si uno de los dos tipos es `desconocido`, no veta.

### Salidas

**CA-20 · Derivación única a Triage.**
Dado un pedido que queda sin faltantes, al crearse o después de asociarle un mensaje, entonces se registra una `Derivacion` `{ pedidoId, tipo, en }` y se emite `derivado_a_triage` con `{ tipo }`. Un pedido nunca se deriva dos veces, aunque después se le fusionen más mensajes por hilo, ID o duplicado.

**CA-21 · Eventos de auditoría.**
Dada cualquier corrida, todo evento tiene `actor: 'intake'`, `en` igual al `recibidoEn` del mensaje que lo causó, `pedidoId` y una `accion` válida. Su `detalle` tiene exactamente estas claves:

| Acción | Claves de `detalle` |
|---|---|
| `pedido_creado` | `idOrigen`, `canal`, `tipo`, `solicitante` |
| `posible_duplicado` | `idOrigen`, `candidato`, `confianza` |
| `pedido_incompleto` | `campos` |
| `derivado_a_triage` | `tipo` |
| `mensaje_asociado` | `idOrigen`, `canal`, `motivo`, `confianza` |
| `solicitante_agregado` | `solicitante`, `motivo`, `confianza` |
| `datos_completados` | `idOrigen`, `motivo`, `campos` |

Ninguna clave puede tener valor `undefined`. Ningún evento ni aviso contiene asunto, cuerpo, nombres de adjuntos ni valores de campos.

## Estados vacíos y errores

- `procesarBandeja([])` devuelve un `ResultadoIntake` con los seis arrays vacíos.
- Un mensaje con cuerpo y asunto vacíos crea un pedido `desconocido` e `incompleto` (CA-9). No lanza error.
- `procesarBandeja` no lanza errores con entradas válidas según `MensajeEntrante`. Los errores de lectura son de `bandeja.ts` y no llegan acá.

## Impacto en specs previas y en la demo (fuera de alcance de este issue)

- **04 previa, CA-14:** queda reemplazado por CA-14a y CA-14b. Actualizar ese archivo no es parte de este issue.
- **Tabla de la demo:** ningún resultado esperado cambia. La fila 19 (m12, Ana, «Consulta P-0001» sin hilo) sigue dando P-0012 por CA-14b, y ninguna fila responde en un hilo ajeno (prototipo con RDQ1, `diff` vacío). La columna «CA» de la fila 19 sigue diciendo 14: corresponde a 14b. Agregar a la demo un caso de hilo ajeno (CA-14a) queda como opción para T13.
- **T13 (`esperado.json`, `escenario.test.ts`, `privacidad.test.ts`) y T12:** no se hacen acá. Si en T13 se recalibran umbrales, los tests de T8 que usan valores numéricos se actualizan en esa tarea.

## Fuera de alcance

- CLI, resumen, bandeja de demo en disco y recalibración de umbrales (T12, T13). CA-22 y CA-24 los verifica T13.
- La API de permisos (quién puede ver el contenido), notificaciones reales y persistencia.
- Deshacer una fusión, resolver un posible duplicado o quitar un solicitante.
- Cambios en `tipos.ts`, `normalizar.ts`, `clasificar.ts`, `extraer.ts`, `validar.ts` y `evaluar.ts`.
