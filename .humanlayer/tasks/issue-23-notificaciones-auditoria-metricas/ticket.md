# #23 App de pedidos · notificaciones, auditoría y métricas sobre los hechos de los módulos
Autor: ram4-dev

## Problema
El Intake genera avisos («faltan datos») y eventos de auditoría, y el Gestor y la API de permisos van a generar los suyos. Pero no hay notificaciones, ni una auditoría unificada, ni indicadores. Hoy no se puede saber si el circuito cumple el objetivo: el doble de pedidos con el mismo equipo y sin bajar la calidad.

## Resultado esperado
Los módulos transversales de la aplicación. Todos leen hechos con su propio cursor y nunca reciben contenido de contratos:

- **Notificaciones:** una bandeja de salida ficticia que no envía nada. Junta los avisos del Intake al solicitante (faltan datos, con el mismo ID de pedido) y los cambios de estado del Gestor que le interesan al solicitante (tomado, completado). Solo ID, estado, qué falta y cuándo.
- **Auditoría:** una vista de solo agregar con los hechos del Intake, del Gestor y de la API de permisos (accesos y denegaciones), en orden y filtrable por pedido.
- **Métricas:** los indicadores de `metricas/README.md` que se pueden calcular con estos hechos. Como mínimo: tiempo de ciclo y tiempo en cola por ruta (mediana y p90), porcentaje resuelto por plantilla, porcentaje de incompletos al ingresar, duplicados detectados, porcentaje de escalamientos y accesos denegados. Se documenta cómo se calcula cada uno.

## Criterios de aceptación
- [ ] Ninguna notificación, entrada de auditoría ni métrica tiene asunto, cuerpo, valores de campos ni adjuntos. Un test recorre todas las salidas con mensajes trampa.
- [ ] Releer los mismos hechos no duplica notificaciones ni entradas: idempotente por cursor y `requestId`.
- [ ] La auditoría es de solo agregar: no hay operación para editar ni borrar entradas.
- [ ] Cada métrica tiene una definición escrita en `metricas/README.md`, y un test con hechos ficticios que da el número esperado.
- [ ] Los indicadores que no se pueden calcular con los hechos disponibles quedan listados como pendientes, con el motivo.
- [ ] Los comandos de verificación del perfil pasan.

## Módulos y estado
- Es dueño de la bandeja de salida de notificaciones, de la vista de auditoría, de los cálculos de métricas y de sus cursores.
- Solo lee hechos del Intake, del Gestor (#21) y de la API de permisos (#22), con el canal del contrato. No escribe en el estado de ellos.
- Para los tests usa los hechos ficticios del contrato, así que no espera a que #21 y #22 estén mergeados.
- Área de riesgo alto del perfil: privacidad del contenido en eventos, avisos y logs.

## Contexto
- `metricas/README.md` y `docs/decisiones.md` («Notificaciones, logs y auditoría nunca llevan contenido del contrato»).
- Avisos actuales del Intake: `Aviso` en `intake/src/tipos.ts`.

Depende de: #20
