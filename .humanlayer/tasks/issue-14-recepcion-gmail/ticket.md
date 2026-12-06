# Intake · recepción real desde Gmail (legales@) por historial

## Problema
El Intake solo lee archivos `.eml` de una carpeta (`intake/src/bandeja.ts`). Los pedidos reales llegan al buzón `legales@` en Google Workspace y hoy nadie los lee.

## Resultado esperado
Un comando `npm run recibir` lee los mails nuevos del buzón `legales@` desde la última vez (Gmail API, `history.list` + `messages.get` en formato `raw`), los convierte con el lector de correo existente y los procesa con el Intake persistente. Puede correr una vez (`--una-vez`) o en bucle con un intervalo, que también sirve de respaldo de los avisos push del issue siguiente.

## Criterios de aceptación
- [ ] Autorización OAuth de una app **interna** del Workspace, autorizada una sola vez por la cuenta `legales@` con scope `gmail.readonly` (solo ese buzón; nada de cuenta de servicio con delegación de dominio). Un comando de setup (p. ej. `npm run autorizar-gmail`) hace el consentimiento y guarda el refresh token.
- [ ] Credenciales (client id/secret, refresh token) solo por variables de entorno o un archivo fuera del repo, documentado en el README. Nada de secretos en el repo, tests ni logs (el repo es público).
- [ ] Sincronización por `historyId`: guarda el cursor con la API de cursores del Intake persistente en la misma transacción que la tanda. Primera corrida sin cursor: arranca desde el `historyId` actual (no importa el histórico) salvo que se pida explícitamente lo contrario. Si Gmail responde que el `historyId` es demasiado viejo (404), hace una resincronización acotada y lo informa sin contenido.
- [ ] Los mensajes `raw` pasan por `leerCorreo(archivo, contenido)` (`intake/src/lectores/correo.ts:30`) con `archivo = gmail:<id del mensaje>`; si lanza `ErrorDeLectura`, se registra como `ErrorLectura` en la tanda (API de #13) y el cursor avanza igual. Mismo parser que los `.eml` (`intake/src/lectores/correo.ts`) para que hilos, adjuntos y hashes se comporten igual que en la demo. Mensajes ya procesados no se duplican (idempotencia por `idOrigen`).
- [ ] Errores de red o de cuota: reintento con backoff; el cursor no avanza si la tanda no se guardó. Ningún log, error o resumen contiene asuntos, cuerpos, adjuntos ni valores de campos (solo IDs, cantidades y códigos).
- [ ] Test de equivalencia: un cliente de Gmail falso que sirve como `raw` los 12 `.eml` de `fixtures/bandeja-demo/correo/` (de #6) da los mismos pedidos de correo que `test/escenario.test.ts`.
- [ ] Cada tanda imprime el `resumen()` de #6 (`intake/src/resumen.ts`) sobre el `Reporte` armado con la función de #13; `test/privacidad.test.ts` se extiende a la salida y los logs de `recibir`.
- [ ] Tests sin red: cliente de Gmail falso (respuestas armadas con datos ficticios `empresa.test`) que cubre primera corrida, mensajes nuevos, cursor vencido, error a mitad de tanda e idempotencia. Ningún test usa credenciales ni mails reales.
- [ ] README: cómo crear la app OAuth interna, qué pedirle a IT, cómo autorizar, variables de entorno y cómo correr `npm run recibir`.

## Módulos y estado
- Le pertenecen: `intake/src/fuentes/gmail.ts` (o similar), el comando `recibir`, el comando de autorización, sus tests y la sección del README.
- Estado: ninguno propio en la base; guarda su `historyId` con la API de cursores del Intake persistente (issue bloqueante). No escribe tablas del Intake.
- No envía contenido a ningún servicio: solo lee de Gmail.

## Contexto
- Decisiones del dueño: Google Workspace, OAuth de `legales@` (no delegación de dominio), estado en SQLite, avisos por Pub/Sub pull (issue siguiente).
- [Gmail push y sincronización](https://developers.google.com/workspace/gmail/api/guides/push), [scopes](https://developers.google.com/workspace/gmail/api/auth/scopes): `gmail.readonly` es restringido; una app interna no requiere verificación.
- `docs/decisiones.md`: lectura acotada a `legales@` pendiente de validar con IT.

