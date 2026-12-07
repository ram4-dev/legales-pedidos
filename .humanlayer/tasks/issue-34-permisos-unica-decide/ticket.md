# Issue #34 · API de permisos · única que decide: consulta por lote para tablero y mis pedidos, adjuntos y entrega

## Problema
Después de #33, la API de permisos decide qué ve cada uno de **un** pedido (`GET /pedidos/{id}` y `/estado`), pero el servicio app sigue decidiendo por su cuenta, con la regla del contrato (`camposVisibles`, `rolSobre`), en cuatro lugares (hoy en `front/src/servidor/circuito.ts`, después de #33 en app):
- tablero de Legales (`circuito.ts:228-233`): qué filas y qué campos ve cada persona;
- descarga de un adjunto (`:319-321`): solo quien tomó el pedido;
- entrega del documento final (`:327-331`): solo el solicitante de un pedido completado;
- «mis pedidos» (`:336-339`): recorre **todos** los pedidos para ver en cuáles la persona es solicitante.

Así la autorización queda repartida entre dos servicios, y `docs/decisiones.md` promete que la decide el servidor de permisos.

## Resultado esperado
La API de permisos es la **única** que decide (opción B3, elegida por el dueño): app le manda las fichas en la pregunta y permisos devuelve qué ve la persona en cada una.
- **Consulta por lote:** app manda el usuario y las fichas de los pedidos candidatos (`id`, `estado`, `responsable`, `falta`, `solicitantes`) y pregunta: «¿qué ve esta persona de cada una?». Permisos responde, en una sola llamada, solo con los pedidos que esa persona puede ver, con su rol y sus campos visibles. Las fichas son las actuales, porque app las arma en el momento: no hay una lista guardada por persona.
- **Consultas puntuales** para la descarga de un adjunto y para la entrega: app manda la ficha de ese pedido y el usuario.
- **Sin llamadas de vuelta:** permisos no llama a app para responder estas consultas.
- **Cómo usa app las consultas:** arma el tablero y «mis pedidos» con la consulta por lote (una por carga de pantalla) y pregunta a permisos antes de servir adjuntos o la entrega. app ya no importa `camposVisibles` ni `rolSobre`.
- **`GET /pedidos/{id}` y `/estado` no cambian:** los pide el navegador a través del proxy, así que permisos sigue leyendo la ficha y el detalle de app, como en #32.

## Criterios de aceptación
- [ ] Contrato en código para las consultas nuevas, en el archivo del contrato entre servicios de #32 (`app/src/contrato/servicios.ts`): pedido, respuesta, rol, campos y denegación como uniones de tipos, sin `any`, con validadores de ida y de vuelta. Con tests.
- [ ] Las consultas nuevas son endpoints internos de permisos bajo `/interno/` (por ejemplo `POST /interno/permisos/visibles`), no bajo `/pedidos/`. El proxy del front no los alcanza, y sin firma válida responden el 404 de siempre.
- [ ] Firma con cuerpo: como estas consultas llevan cuerpo, la firma HMAC entre servicios cubre también el cuerpo (por ejemplo, el SHA-256 del cuerpo dentro del texto firmado, con una versión nueva del formato). Los `GET` internos de #32 siguen funcionando, con la misma ventana de tiempo y la verificación en tiempo constante. Tests: cuerpo alterado, método cambiado, ruta cambiada y firma de otro pedido dan 404.
- [ ] Permisos valida lo que recibe: ficha por ficha, con el mismo criterio que hoy valida las respuestas de app, y con un límite de tamaño del cuerpo. Si el cuerpo es inválido o supera el límite, el resultado es el mismo que denegar, nunca «ve todo».
- [ ] Permisos devuelve solo decisiones (ID, rol y campos visibles), nunca datos de las fichas que recibió.
- [ ] La entrega es una regla nueva (hoy no es un campo de `QUE_VE`): queda en `app/src/contrato/permisos.ts` junto a las demás, con tests de la tabla completa (solicitante con pedido completado sí; incompleto, otro empleado, admin y Legales no).
- [ ] Usuario desconocido o sin usuario: lista vacía, con forma idéntica a la de alguien que no ve nada.
- [ ] Auditoría: **un hecho por listado** (por ejemplo `listado`, con usuario, momento y cantidad, sin IDs de contenido ni campos), no uno por fila. Las consultas puntuales dejan su hecho como las de hoy. Auditoría y Métricas de app procesan el hecho nuevo.
- [ ] Si permisos no responde o devuelve algo que no cumple el contrato, app niega: tablero y «mis pedidos» vacíos o 404, y adjuntos y entrega en 404. Nunca muestra de más.
- [ ] app no tiene tomada la cola (`enSerie`) mientras espera a permisos (criterio de #33).
- [ ] app no importa `camposVisibles`, `rolSobre` ni `QUE_VE` (un test lo verifica sobre las fuentes del servicio app).
- [ ] Mismo comportamiento visible que hoy: los tests de tablero, solicitante, adjuntos, entrega y privacidad, y el E2E del README, pasan sin cambiar lo que esperan (salvo los hechos de auditoría nuevos).
- [ ] Docs: `docs/decisiones.md` (quién decide qué, la consulta por lote, por qué app manda las fichas y la tabla de controles de privacidad al día) y `api-permisos/README.md` (endpoints nuevos con ejemplos, y el formato nuevo de firma).

## Módulos y estado
Le pertenece: las reglas de `app/src/contrato/permisos.ts`, la firma y las consultas nuevas en `app/src/contrato/servicios.ts`, los endpoints internos nuevos de `api-permisos/`, los hechos de permisos nuevos y el uso de esas consultas en el servicio app (tablero, adjuntos, entrega, mis pedidos).
No cambia el proxy del front, `GET /pedidos/{id}` ni `/estado`, ni el estado del circuito, salvo lo necesario para las consultas.

## Contexto
- Decisión del dueño (2026-12-07): opción **B3**, que reemplaza a B2.
  - **B2 (descartada):** permisos le pedía todas las fichas a app para responder. Para el tablero eso no agrega seguridad: permisos igual confía en los datos de app, y app tiene los datos y arma la pantalla. Costaba una ida y vuelta extra, un endpoint interno de lista de fichas y el riesgo de que app y permisos se bloquearan mutuamente.
  - **También descartadas:** decidir en app con la función compartida (A) y consultar pedido por pedido (B1: N llamadas por pantalla).
  - **Que permisos devuelva reglas en lugar de decisiones:** también se descarta, porque entonces app volvería a decidir.
- Lo que se conserva: las reglas viven solo en permisos, la auditoría la escribe permisos, y si permisos no responde, app niega.
- La UI no se actualiza sola: carga los datos al abrir una vista y al volver a cargarla después de una acción. Por eso la consulta por lote se hace una vez por carga de pantalla.
- Riesgo alto según el perfil: permisos, autorización y firma entre servicios.

Depende de: #33

