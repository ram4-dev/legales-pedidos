# Cómo sabemos si funciona

## Capacidad (más pedidos con el mismo equipo)

- Pedidos completados por persona por semana.
- Tiempo de ciclo por ruta (mediana y percentil 90) y tiempo en cola.
- Porcentaje de pedidos resueltos por plantilla.
- Porcentaje de pedidos incompletos al ingresar (meta: que baje).
- Duplicados detectados frente a trabajo duplicado real.
- Consultas «¿en qué quedó?» que todavía llegan a Legales (meta: que baje).
- Pedidos que llegan por fuera del buzón `legales@`.

## Calidad (no bajar la revisión)

- Porcentaje de escalamientos de plantilla a revisión.
- Retrabajo: versiones devueltas por pedido.
- Revisión por muestreo de pedidos resueltos con plantilla.
- Desvíos de plantillas aprobadas sin revisión.
- Incidentes de acceso indebido (meta: cero).
- Porcentaje de accesos no autorizados denegados correctamente (tests).

## Cómo se calcula

Los calcula `app/src/metrics/` (`createMetrics(sources).compute()`) con los hechos del Intake, del Gestor y de la API de permisos. Los hechos no llevan contenido de contratos: ningún indicador usa asunto, cuerpo, valores de campos ni adjuntos. Los nombres entre acentos graves son los de `Indicadores`.

Reglas comunes:

- Los tiempos están en milisegundos y salen del instante `en` de los hechos, no del reloj.
- Mediana: el valor central; si la cantidad es par, el promedio de los dos centrales.
- p90 (percentil 90): con `n` valores ordenados de menor a mayor, el de la posición `ceil(0,9 · n)`.
- Sin datos el valor es `null`, no cero. Una proporción con denominador 0 tiene `porcentaje: null`; si no, el porcentaje es `numerador × 100 / denominador`, sin redondear.
- Semana: de lunes a domingo en UTC, nombrada por su lunes (`YYYY-MM-DD`).
- Cada hecho cuenta una sola vez: releer los mismos hechos no cambia el resultado (un hecho se identifica por su `id`; en el Gestor, por pedido y `commandId`).

| Indicador | Cómo se calcula | Hechos |
|---|---|---|
| `completedByPersonWeek` | Cantidad del primer `completed` de cada pedido, por la persona que lo hizo y la semana del `completed`. Orden: semana y usuario | Gestor |
| `cycleByTrack` | Por pedido completado: `completado − ingresado`, agrupado por la **ruta final** (la de `track_assigned`, o `specialized_review` si se escaló). Mediana y p90. El pedido sin `entered` o sin ruta no entra. Mide desde que el pedido entra al Gestor: lo que pasa antes, esperando datos del solicitante, no es tiempo de Legales | Gestor |
| `queueByTrack` | Cada vez que un pedido entra a la cola de una ruta (`track_assigned` o `escalated`), el tiempo hasta el **primer** `taken` siguiente, en la ruta de esa cola. Las colas todavía abiertas no entran. Mediana y p90 | Gestor |
| `resolvedByTemplate` | Pedidos completados con ruta final `template` (no escalados) sobre pedidos completados con ruta conocida | Gestor |
| `incompleteAtEntry` | Pedidos con algún `incomplete_request` sobre pedidos con `request_created`. Un pedido cuenta una vez | Intake |
| `detectedDuplicates` | Cantidad de `possible_duplicate` | Intake |
| `escalations` | Pedidos con `escalated` sobre pedidos que pasaron por la ruta `template` (más los escalados, para que no pase de 100 %) | Gestor |
| `deniedAccesses` | `access_denied` sobre `access_allowed` más `access_denied` | API de permisos |

## Todavía no se calcula

Estos puntos de las listas de arriba no se pueden calcular con los hechos de hoy. Los nombres son los de `PENDING`.

| Indicador | Por qué no |
|---|---|
| `status_inquiries` | No hay un hecho de consulta: `access_allowed` no distingue por qué se leyó el estado |
| `requests_outside_legal` | Solo se ven pedidos que entraron por correo o chat; lo que llega por otro lado no genera hechos |
| `real_duplicate_work` | Nadie registra que dos personas trabajaron lo mismo; los duplicados detectados sí se calculan |
| `rework` | `version_uploaded` no tiene número y no existe un hecho de versión devuelta |
| `review_by_sampling` | No existe como hecho ni como proceso |
| `template_deviations` | No existe como hecho ni como proceso |
| `improper_access_incidents` | `access_denied` es el control funcionando, no un incidente; ningún hecho califica incidentes |
| `correctly_denied_accesses` | Es un resultado de los tests de la API de permisos (#22), no un hecho de ejecución |
| `baseline` | Es un dato externo del circuito actual, no un cálculo sobre los hechos |

## Pendiente

- Tomar una línea de base con el circuito actual antes de cambiarlo.
