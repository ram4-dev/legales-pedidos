# #22 API de permisos · GET /pedidos/{id}/estado con autorización del lado del servidor

## Problema
La API de permisos es obligatoria y hoy es solo un README (`api-permisos/README.md`). Sin ella, «¿en qué quedó mi contrato?» no tiene respuesta self-service, y nada garantiza que alguien que no corresponde no vea un pedido.

## Resultado esperado
Un servicio local aparte que responde `GET /pedidos/{id}/estado` y decide en el servidor qué puede ver cada usuario, según la tabla «Qué ve cada uno» de `docs/decisiones.md`:

- **Solicitante:** ve estado, quién lo tomó y qué falta. No ve contenido ni adjuntos.
- **Otro empleado:** recibe 404, indistinguible de un ID inexistente.
- **Persona de Legales que tomó el pedido:** ve todo.
- **Otra persona de Legales:** ve estado, responsable y qué falta, sin contenido (es un supuesto).

La identidad es simulada (por ejemplo, el header `X-User`) con los usuarios ficticios del contrato. El estado lo lee con la interfaz de lectura del contrato: en los tests, con una implementación en memoria; en la app, con la del Gestor (#21).

## Criterios de aceptación
- [ ] Prueba A: `ana`, solicitante de un pedido, recibe 200 con `{id, estado, responsable, falta}`, sin contenido ni adjuntos.
- [ ] Prueba B: `beto`, de otra área, recibe 404 `{error: "no encontrado"}`, con el mismo cuerpo, los mismos headers y el mismo código que para un ID inexistente.
- [ ] Se niega por defecto: sin `X-User`, con un usuario desconocido o sin una regla que lo permita, 404.
- [ ] Ningún campo de contenido sale para quien no tiene permiso. Un test recorre los cuatro roles y verifica las claves exactas de cada respuesta.
- [ ] Cada acceso y cada denegación generan un evento de auditoría propio (usuario, pedido, resultado y cuándo), sin contenido, publicado en el canal de hechos del contrato.
- [ ] La autorización vive solo en el servidor: el front no decide nada.
- [ ] Los comandos de verificación del perfil pasan.

## Módulos y estado
- Es dueño de `api-permisos/`: reglas de autorización y su registro de accesos.
- No escribe el estado del pedido: lo lee con la interfaz del contrato.
- Área de riesgo alto del perfil (permisos y autorización).

## Contexto
- `api-permisos/README.md` (alcance, reglas y las dos pruebas obligatorias) y `docs/decisiones.md`.
- Endpoints de escritura, login real y despliegue quedan fuera de la v1.

Depende de: #20

