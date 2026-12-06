# Intake · asociación y orquestación: duplicados, hilos y estado de los pedidos

## Problema
Hoy el mismo pedido puede llegar por correo y por chat y terminar trabajado en dos versiones, y las respuestas del solicitante con los datos que faltaban no quedan unidas al pedido original. Hace falta un único dueño del estado de los pedidos que decida si cada mensaje es un pedido nuevo, una respuesta o un duplicado.

## Resultado esperado
`procesarBandeja(mensajes)` devuelve pedidos con ID, fusiones, posibles duplicados, derivaciones al Triage, avisos al solicitante y eventos de auditoría, siguiendo las reglas de asociación (hilo → ID en asunto o texto → duplicado) y de confianza.

## Criterios de aceptación
- [ ] CA-7, CA-9, CA-11 a CA-21 de la [spec funcional](https://github.com/ram4-dev/legales-pedidos/blob/main/.humanlayer/tasks/intake-recepcion/04-spec-funcional-intake.md).
- [ ] `similitud.ts` cumple §5.6 de la [spec técnica](https://github.com/ram4-dev/legales-pedidos/blob/main/.humanlayer/tasks/intake-recepcion/05-spec-tecnica-intake.md): ventana de 72 h, vetos por tipo y por contraparte, pesos y umbrales como constantes calibrables.
- [ ] `asociar.ts` cumple §5.7. Asociar por hilo o por ID exige que el remitente ya sea solicitante del pedido (CA-14); solo un duplicado con confianza alta puede sumar un solicitante.
- [ ] `intake.ts` cumple §5.8: único dueño del estado de la corrida, mensajes ordenados por fecha, `idOrigen` repetido ignorado, nunca pisa un campo, deriva una sola vez.
- [ ] Duplicado de otro solicitante: lo suma y emite `solicitante_agregado` (decisión Q4). Zona gris: pedido nuevo con `posible_duplicado` (Q3).
- [ ] Eventos con `actor: 'intake'`, fecha del mensaje y solo claves de `DetalleEvento`; avisos solo con ID, destinatario, canal, nombres de campos y el texto fijo.
- [ ] Tests de T8, T9 y T10 de [tareas](https://github.com/ram4-dev/legales-pedidos/blob/main/.humanlayer/tasks/intake-recepcion/06-tareas-intake.md) en verde, más `npm run typecheck`.

## Módulos y estado
- Le pertenecen: `intake/src/similitud.ts`, `intake/src/asociar.ts`, `intake/src/intake.ts` y sus tests.
- Estado del que es dueño: el estado de la corrida (pedidos, contador de IDs, derivados y las salidas). Nadie más lo escribe; `asociar` y `similitud` solo leen `VistaPedido`.
- Usa, sin modificar, las funciones de #3 (`normalizar`, `clasificar`, `extraer`, `validar`) y los tipos de #1.

## Contexto
- Tareas T8, T9 y T10 (grupo acoplado G2) de [06-tareas-intake.md](https://github.com/ram4-dev/legales-pedidos/blob/main/.humanlayer/tasks/intake-recepcion/06-tareas-intake.md).
- Decisiones: Q3 (fusionar solo con confianza alta) y Q4 (fusionar entre solicitantes distintos sumándolos), en la [discusión de diseño](https://github.com/ram4-dev/legales-pedidos/blob/main/.humanlayer/tasks/intake-recepcion/03-design-discussion-intake.md).
- Los umbrales iniciales salen de textos de prueba; se recalibran en el issue de la bandeja de demo.

Depende de: #1, #3

