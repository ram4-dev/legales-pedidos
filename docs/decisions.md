# Decisiones, supuestos y alcance

Primera revisión. Lo que dice «supuesto» hay que validarlo con el equipo de Legales (o con IT, donde se indica).

## Decisiones principales

- **Una aplicación de pedidos con módulos, no un servicio por pieza.** Intake, Triage, Gestor, Notificaciones, Auditoría y Métricas comparten el mismo dato (el pedido) y los mismos cambios de estado. Separarlos en servicios obliga a sincronizarlos y no aporta nada con este volumen. Corren juntos en un solo servicio, app (`app/src/server/`), que atiende `/api/*`.
- **La API de permisos es un servicio aparte, gestionado por 021.** Es un límite de seguridad: la autorización se decide en el servidor, nunca en la interfaz ni en un agente. Ya no va embebida en el front: es su propio proceso, interno, que app consulta por HTTP con pedidos firmados con un secreto entre servicios. app lee de ella los hechos de acceso para la auditoría y las métricas.
- **La API de permisos decide qué ve cada uno de cada pedido.** app elige los candidatos, compone las pantallas y controla el acceso a pantallas por rol (`isLegal`, `esAdmin`). Para saber qué ve cada usuario le manda a la API las fichas en la pregunta: una **consulta por lote** (`POST /internal/permissions/visible`, una por carga de pantalla) una puntual (`POST /internal/permissions/access`, para adjuntos y entrega) o una por ID (`POST /internal/permissions/fields`, para la consulta de un pedido). La API responde solo decisiones, nunca datos del pedido. app manda las fichas (**B3**) porque con **B2** la API igual tenía que confiar en los datos de app y costaba una ida y vuelta, un endpoint de lista y el riesgo de bloqueo mutuo entre los dos servicios; **A** dejaba la decisión en app y **B1** eran N llamadas por pantalla. Si la API no responde o responde fuera de contrato, app niega.
- **La API de permisos es independiente también en el código.** Las reglas (`WHAT_SEES`, `roleOn`, `visibleFields`, `canAccess`) y el registro de personas y roles viven solo en `permissions-api/`; app no tiene ese código y le pregunta. Lo único compartido es el paquete neutro `contract/` de la raíz: rutas internas, firma y la forma de cada pregunta y respuesta, que los dos importan y que no importa a ninguno. app lee el registro de personas por `GET /internal/permissions/people` antes de atender cada pedido; si permisos no contesta, sigue con la última copia, y sin ninguna no reconoce a nadie y niega. Antes, permisos importaba el contrato desde la carpeta de app y las reglas estaban ahí: no se podía desplegar sola y un cambio en app cambiaba lo que decidía.
- **La consulta de un pedido entra por app.** `GET /requests/{id}/status` y `GET /requests/{id}` los atiende app: lee la ficha del Gestor y le pregunta a la API de permisos qué campos ve ese usuario. Antes los atendía la API de permisos y le pedía la ficha a app, el único caso al revés de B3: dos caminos para lo mismo y una ida y vuelta de más. Así la API de permisos queda solo interna, sin rutas públicas y sin llamar a app, y la demo de la consigna se hace contra app.
- **El front es solo interfaz y proxy.** Sirve la interfaz y, en el mismo origen y sin CORS, reenvía `/api/*` y `/requests/*` a app. No tiene estado, reglas ni el secreto entre servicios, y no importa nada de app ni de la API de permisos. `cd front && npm start` levanta los tres procesos, que escuchan solo en `127.0.0.1`.
- **Un solo escritor por base del Intake.** El Intake de app vive en memoria y nadie más puede abrirlo; `receive` de Gmail corre aparte con su propia base. Cuando app tenga base persistente, `receive` corre dentro de app, no al lado, porque no hay lock entre procesos.
- **El repositorio de documentos es un sistema existente y aprobado.** Se integra; no se construye. Una sola versión vigente por pedido y sin enlaces públicos.
- **Entrada por canales dedicados.** El Intake lee solo el buzón `legales@` y el canal de chat de Legales, con un permiso acotado a ese buzón y ese canal. No lee casillas personales; lo que llegue a otra casilla se reenvía a `legales@`.
- **El tipo lo identifica el Intake y la ruta la decide el Triage.** El tipo (NDA, proveedor, revisión de documento) es *qué se pide* y define los campos mínimos. La ruta (plantilla, redacción, revisión especializada) es *cómo lo trabaja Legales*.
- **Criterios del Triage, todos tomados del caso:** si el pedido encaja en una plantilla aprobada, si la contraparte propone cambios importantes y si requiere revisión especializada.
- **Asignación automática.** Legales no ve colas ni elige pedidos: cuando un pedido queda en una ruta sin responsable, el despacho se lo asigna a una persona de esa tarea. Hoy elige a quien tiene menos pedidos activos (`app/src/dispatch/`); la lógica real queda para el dispatcher.
- **Ver el estado no da acceso al contrato.** Quien no tiene permiso recibe 404, igual que si el pedido no existiera.
- **Admin de la demo.** Ve la auditoría, las métricas y todos los avisos. Sobre un pedido es otro empleado: 404 y nunca contenido.
- **Notificaciones, logs y auditoría nunca llevan contenido del contrato.** Solo ID, estado, quién, qué acción y cuándo.

## Qué ve cada uno de un pedido

| Rol (sobre el pedido P) | Estado | Quién lo tomó | Qué falta | Contenido | Adjuntos |
|---|---|---|---|---|---|
| Solicitante de P | ✔ | ✔ | ✔ | ✘ | ✘ |
| Otro empleado | ✘ | ✘ | ✘ | ✘ | ✘ (404) |
| Persona de Legales que tomó P | ✔ | ✔ | ✔ | ✔ | ✔ |
| Otra persona de Legales (supuesto) | ✔ | ✔ | ✔ | ✘ | ✘ |

## Entrega

Cuando Legales completa un pedido, la versión vigente del documento viaja como adjunto de la respuesta al hilo del solicitante: el mismo chat o correo por el que pidió o respondió por última vez. El solicitante no entra a la aplicación para buscarlo. Por eso «Listo» exige haber subido una versión (`sin_version`): no se puede entregar un pedido sin documento. Antes de completarse, el solicitante no recibe borradores. La tabla de arriba no cambia: la entrega no es leer el pedido por la API de permisos, sino la versión final que le llega al solicitante en su hilo, y nadie más la recibe. La regla vive en `canAccess` de `app/src/contract/permissions.ts` y la aplica la API de permisos.

## Buzón simulado del solicitante

El solicitante no usa la plataforma: le responden al correo o al chat. El simulador le arma ese buzón con lo que mandó y lo que Legales le contestó. Lo que mandó (asunto, texto y nombres de los adjuntos) se le devuelve solo a quien lo mandó: es su buzón, no el pedido. El contenido del pedido, sus campos y los adjuntos para descargar siguen siendo de la persona de Legales que lo tomó, como dice la tabla de arriba.

## Supuestos

- Las cuatro personas se reparten entre plantillas, redacción y revisión; la proporción hay que validarla.
- Repartir por menor carga dentro de la tarea alcanza para la demo; el dispatcher tiene que sumar disponibilidad, especialidad y prioridad.
- Un porcentaje alto de pedidos encaja en plantilla. El número real se desconoce y hay que medirlo.
- El solicitante recibe solo la versión final, adjunta a la respuesta de «completado»; los borradores quedan en Legales.
- Los pedidos llegan al buzón `legales@` o al canal de chat de Legales.
- El proveedor de correo permite dar lectura sobre un solo buzón (validar con IT).
- Los autorizados a ver el contenido son la persona de Legales que tomó el pedido (validar).
- Los documentos quedan solo en infraestructura aprobada; nada se manda a servicios externos.
- Si el porcentaje de plantillas resulta bajo, la palanca principal pasa a ser el Triage y el escalamiento temprano.
- La empresa no tiene LDAP ni directorio de roles. El registro de personas y roles lo maneja la API de permisos: el admin da de alta y de baja a la gente de Legales y su tarea desde una pantalla del front, y cada cambio queda en auditoría. Cualquier correo `@empresa` puede pedir sin alta. Hoy es una lista fija del mock; falta construirlo.

## Dentro de la v1

- Intake del buzón `legales@` y del canal de chat de Legales
- Validación de campos mínimos por tipo
- Detección de duplicados e ID único
- Triage por reglas simples
- Gestor con estados y quién tomó cada pedido
- Integración con el repositorio único versionado
- API de permisos (lectura de estado y, para quien tomó el pedido, de su contenido)
- Auditoría de eventos
- Notificaciones sin contenido

## Fuera de la v1

- Firma electrónica
- Redacción o revisión asistida por IA
- Integración con CRM o ERP de compras
- Negociación con la contraparte dentro del sistema
- Endpoints de escritura en la API de permisos
- Login real (SSO), base de datos y despliegue
- Tablero de métricas avanzado

## Controles de privacidad

| Control | Estado |
|---|---|
| Autorización por pedido en la API | Hecho en la API de permisos |
| 404 indistinguible para no autorizados | Hecho en la API de permisos y en app |
| Ver estado ≠ ver contenido | Hecho en la API de permisos |
| Auditoría de solo agregar | Hecho en la app (en memoria) |
| Cifrado en el repositorio | Pendiente (lo da el sistema existente) |
| Links internos que piden sesión | Pendiente |
| Logs y notificaciones sin contenido | Hecho en la app (en memoria) |
| Lectura acotada a `legales@` y al canal | Pendiente (con IT) |
| Control de fuga hacia servicios externos | Pendiente |

## Falta validar antes de usarlo con pedidos reales

- Reglas del Triage y campos mínimos de cada tipo, con Legales.
- Umbral de detección de duplicados, con mensajes reales.
- Quiénes son las «personas autorizadas» al contenido, con el equipo.
- Permiso de lectura acotado al buzón y al canal, con IT.
- Identidad real (SSO) en lugar de la simulada.
- Si alguien ordena prioridades hoy o se atiende por orden de llegada.
