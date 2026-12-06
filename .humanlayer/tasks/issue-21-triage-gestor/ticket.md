# App de pedidos · Triage y Gestor: rutas, colas, quién lo tomó y documento vigente

## Problema
El Intake deriva pedidos completos a Triage (`derivado_a_triage`), pero nadie los recibe. No hay ruta, ni cola, ni registro de quién tomó cada pedido, ni de qué falta, ni de cuál es el documento vigente. Legales no tiene dónde trabajar los pedidos.

## Resultado esperado
Los módulos **Triage** y **Gestor de pedidos** de la aplicación:

- **Triage:** lee los hechos del Intake desde su propio cursor y, por cada pedido derivado, decide la ruta (plantilla, redacción o revisión especializada) con reglas simples, tomadas de `docs/decisiones.md`: si encaja en una plantilla aprobada, si la contraparte propone cambios importantes y si requiere revisión especializada.
- **Gestor:** es la fuente de verdad del pedido desde que se deriva. Arma una cola por ruta, deja que cada persona de Legales tome pedidos de la cola de su tarea (sin asignación central), registra quién lo tomó, qué falta y el link al documento vigente en el repositorio ficticio, y permite escalar de plantilla a revisión especializada y completar el pedido.
- Implementa la interfaz de lectura de estado del contrato, que va a usar la API de permisos.
- Publica sus hechos (cambios de estado, quién y cuándo) en el canal del contrato, sin contenido del contrato.

## Criterios de aceptación
- [ ] Cada pedido derivado entra una sola vez a la cola de su ruta, aunque el Triage relea hechos (idempotente con `requestId` y cursor).
- [ ] Las transiciones inválidas (tomar un pedido ya tomado, completar uno que nadie tomó, escalar desde una ruta que no es plantilla…) devuelven un resultado de error del contrato, no una excepción, y no cambian nada.
- [ ] Una persona de Legales solo toma pedidos de la cola de su tarea.
- [ ] Un pedido incompleto en el Intake no entra a ninguna cola hasta que se derive.
- [ ] Una versión vigente por pedido en el repositorio ficticio. Subir otra reemplaza la vigente y deja historial, y no hay enlaces públicos.
- [ ] Los hechos publicados tienen solo ID, estado, quién, acción y cuándo (con un test).
- [ ] Test de punta a punta con la bandeja de demo del Intake: los 9 pedidos derivados quedan en colas por ruta, y P-0009 y P-0011, que siguen incompletos, no entran.
- [ ] Los comandos de verificación del perfil pasan.

## Módulos y estado
- Es dueño del estado del pedido en el Gestor (ruta, cola, responsable, qué falta, documento vigente), del repositorio de documentos ficticio y de su cursor sobre los hechos del Intake.
- No escribe en la base del Intake: solo lee sus hechos con el método del contrato.
- No decide permisos: eso es de la API de permisos (#22).

## Contexto
- Contrato y estructura: #20.
- Reglas y supuestos: `docs/decisiones.md` («Criterios del Triage», «Sin asignación central», «Supuestos»).
- Las reglas del Triage son un supuesto a validar con Legales: dejalas como constantes o tablas fáciles de cambiar.

Depende de: #20

