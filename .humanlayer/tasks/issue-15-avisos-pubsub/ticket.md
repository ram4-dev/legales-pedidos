# Intake · avisos de Gmail por Pub/Sub pull y renovación del watch

## Problema
Con solo la sincronización periódica, los pedidos se ven con demora. Gmail puede avisar cuando llega un mail nuevo, sin que el Intake tenga que consultar todo el tiempo.

## Resultado esperado
`npm run recibir` en modo continuo se suscribe por **Pub/Sub pull** (conexión saliente, sin endpoint público) a los avisos de Gmail del buzón `legales@`. Ante cada aviso dispara la sincronización por historial del issue anterior. Mantiene el `watch` vigente y sigue haciendo la sincronización periódica de respaldo por si se pierde un aviso.

## Criterios de aceptación
- [ ] Llama a `users.watch` sobre `legales@` con el topic configurado al arrancar y lo renueva al menos una vez por día (vence a los 7 días). Guarda la expiración y la informa sin contenido.
- [ ] Suscripción pull (streaming o pull periódico corto) al topic; cada aviso (`{emailAddress, historyId}`) dispara una sincronización; se hace `ack` solo después de guardar la tanda. Avisos repetidos o fuera de orden no duplican pedidos.
- [ ] Varios avisos seguidos se agrupan en una sola sincronización (no más de una a la vez).
- [ ] La sincronización periódica de respaldo sigue activa con un intervalo configurable.
- [ ] Configuración por variables de entorno (proyecto, topic, suscripción, credenciales de la cuenta que lee Pub/Sub), fuera del repo. Sin endpoint HTTP público.
- [ ] Los logs del modo continuo (avisos, renovaciones, sincronizaciones) solo llevan `historyId`, cantidades y códigos; quedan cubiertos por `test/privacidad.test.ts`.
- [ ] Tests sin red con un suscriptor falso (los mensajes que devuelve el Gmail falso salen de `fixtures/bandeja-demo/correo/`): aviso → sincronización → ack; ráfaga de avisos → una sincronización; fallo al guardar → sin ack; renovación del watch.
- [ ] README: crear topic y suscripción en el proyecto de Google Cloud del Workspace, dar permiso de publicación a `gmail-api-push@system.gserviceaccount.com`, variables y cómo correrlo en modo continuo.

## Módulos y estado
- Le pertenecen: `intake/src/fuentes/gmail-avisos.ts` (o similar), el modo continuo del comando `recibir`, sus tests y la sección del README.
- Estado: ninguno propio. Usa la sincronización del conector Gmail (issue bloqueante) y no toca el cursor ni las tablas del Intake directamente.

## Contexto
- Decisión del dueño: Pub/Sub pull en lugar de webhook push (no expone endpoint público).
- [Gmail push notifications](https://developers.google.com/workspace/gmail/api/guides/push): el aviso solo trae dirección e `historyId`, máx. 1 aviso por segundo por buzón, avisos que pueden demorarse o perderse (por eso el respaldo periódico).

