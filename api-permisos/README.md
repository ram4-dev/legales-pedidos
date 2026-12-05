# API de permisos (obligatoria)

Servicio aparte, gestionado por 021, que decide qué puede consultar cada usuario sobre un pedido. La autorización se aplica del lado del servidor.

## Alcance

- Un endpoint de lectura: `GET /pedidos/{id}/estado`.
- Identidad simulada (por ejemplo, un header `X-User`).
- Usuarios, pedidos y permisos ficticios en memoria.
- Sin login, base de datos ni despliegue.

## Reglas

- El solicitante ve el estado, quién tomó el pedido y qué falta, pero no el contenido ni los adjuntos.
- Cualquier otro empleado recibe **404**, indistinguible de un ID inexistente: no se revela ni la existencia, ni el estado, ni el contenido.
- Se niega por defecto: si no hay una regla que permita el acceso, se responde 404.
- Cada acceso y cada denegación genera un evento de auditoría, sin contenido del contrato.

## Pruebas que tiene que pasar

| Prueba | Pedido | Respuesta esperada |
|---|---|---|
| A · autorizada | `GET /pedidos/P-001/estado` como `ana` (solicitante de P-001) | 200 con `{id, estado, responsable, falta}`, sin contenido ni adjuntos |
| B · no autorizada | `GET /pedidos/P-001/estado` como `beto` (otra área) | 404 `{error: "no encontrado"}`, igual que para un ID inexistente |

## Pendiente

- Elegir el stack.
- Implementar el endpoint y las dos pruebas.
