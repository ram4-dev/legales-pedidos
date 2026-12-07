# API de permisos (obligatoria)

Servicio aparte, gestionado por 021, que decide en el servidor qué puede consultar cada usuario sobre un pedido. Está hecho con `node:http`, sin dependencias de runtime, e importa el contrato desde `../../app/src/contrato/index.ts`.

## Comandos

Desde `api-permisos/`:

- `npm ci`
- `npm run typecheck`
- `npm test`
- `npm start`: escucha en `http://127.0.0.1:8022` (otro puerto con la variable `PUERTO`) y usa los usuarios y las fichas ficticios del contrato, en memoria.

Ejemplo: `curl -i -H 'X-User: ana' http://127.0.0.1:8022/pedidos/P-0003/estado`

## Reglas

- La identidad es simulada con el header `X-User`, con los ids de `USUARIOS` y comparación exacta.
- Se niega por defecto: si no hay una regla que permita el acceso, se responde 404.
- Quien no tiene permiso recibe `404 {"error":"no encontrado"}`, igual que con un ID inexistente, una ruta desconocida o un método distinto de `GET`.
- `GET /pedidos/{id}/estado` nunca sirve contenido ni adjuntos: lee solo `LecturaEstado`.
- Solo el responsable recibe `contenido` y `adjuntos`, por `GET /pedidos/{id}`.
- Nunca se sirven los bytes del documento.

| Usuario | Pedido | Rol sobre el pedido | Status | Claves exactas |
|---|---|---|---|---|
| `ana` | `P-0003` | solicitante | 200 | `estado, falta, id, responsable` |
| `beto` | `P-0003` | otro_empleado | 404 | `error` |
| `carla` | `P-0004` | legales_responsable | 200 | `estado, falta, id, responsable` |
| `julia` | `P-0004` | legales_otro | 200 | `estado, falta, id, responsable` |

## `GET /pedidos/{id}`

Devuelve el estado y, solo para quien tomó el pedido, su contenido (campos y versiones) y los adjuntos visibles, sin bytes. Sin fuente de contenido, el responsable recibe `contenido` vacío y `adjuntos: []`. Si la fuente falla, la respuesta es el 404 de siempre.

```bash
curl -i -H 'X-User: carla' http://127.0.0.1:8022/pedidos/P-0004
```

| Usuario | Pedido | Rol sobre el pedido | Status | Claves exactas |
|---|---|---|---|---|
| `carla` | `P-0004` | legales_responsable | 200 | `adjuntos, contenido, estado, falta, id, responsable` |
| `ana` | `P-0003` | solicitante | 200 | `estado, falta, id, responsable` |
| `julia` | `P-0004` | legales_otro | 200 | `estado, falta, id, responsable` |
| `beto`, `irene`, desconocido o sin `X-User` | cualquiera | otro_empleado | 404 | `error` |
| cualquiera | `P-9999` (inexistente) | — | 404 | `error` |

## Auditoría

Cada `GET` a un ID con formato `P-0001` deja un hecho `permisos:<n>` (`usuario`, `pedidoId`, `accion: acceso_permitido | acceso_denegado` y `en`), sin contenido. El `usuario` es `null` si `X-User` falta o no es un usuario. `RegistroAccesos` cumple `FuenteHechos<HechoPermisos>`: se lee con `leerDesde(cursor)`. Guarda solo en memoria, así que después de un reinicio un cursor viejo da `cursor_invalido`. Si falla el registro, la respuesta es 404.

## Seguridad

La API escucha solo en `127.0.0.1`, porque `X-User` se puede falsificar. Los avisos de stderr son textos fijos, sin datos de la request.

## Pruebas que tiene que pasar

| Prueba | Pedido | Respuesta esperada |
|---|---|---|
| A · autorizada | `GET /pedidos/P-0003/estado` como `ana` (solicitante de `P-0003`) | 200 con `{id, estado, responsable, falta}`, sin contenido ni adjuntos |
| B · no autorizada | `GET /pedidos/P-0003/estado` como `beto` (otra área) | 404 `{error: "no encontrado"}`, con el mismo status, cuerpo y headers (salvo `Date`) que `GET /pedidos/P-9999/estado` |

## Fuera de la v1

Escritura, login, base de datos, despliegue, endpoint de auditoría y persistencia de hechos.
