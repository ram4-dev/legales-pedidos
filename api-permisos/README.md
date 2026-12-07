# API de permisos (obligatoria)

Servicio aparte, gestionado por 021, que decide en el servidor qué puede consultar cada usuario sobre un pedido. Está hecho con `node:http`, sin dependencias de runtime, e importa el contrato desde `../../app/src/contrato/index.ts`.

## Comandos

Desde `api-permisos/`:

- `npm ci`
- `npm run typecheck`
- `npm test`
- `npm start`: escucha en `http://127.0.0.1:8022` (otro puerto con la variable `PUERTO`) y lee las fichas y el detalle de los pedidos del servicio app por HTTP. Necesita `URL_APP` y `SECRETO_SERVICIOS` (ver «Levantarla con app»).

Ejemplo: `curl -i -H 'X-User: ana' http://127.0.0.1:8022/pedidos/P-0003/estado`

## Levantarla con app

```bash
URL_APP=http://127.0.0.1:8023 SECRETO_SERVICIOS=<secreto> npm start
```

- `URL_APP`: origen de app, sin path, query, fragmento ni credenciales. `http://` solo hacia `127.0.0.1`, `[::1]` o `localhost`; `https://` hacia cualquier host.
- `SECRETO_SERVICIOS`: el mismo valor en app y en la API. El secreto nunca viaja: cada pedido interno lleva el header `x-firma-servicio: t=<unix s>,f=<hex>`, donde `f` es el `HMAC-SHA-256` con el secreto como clave. Los `GET` firman `v1\n<MÉTODO>\n<ruta con query>\n<t>`; esa firma v1 es solo para los `GET`. Los `POST` usan la firma v2, que además cubre los bytes del cuerpo. Quien recibe acepta solo una firma de ese mismo pedido con `t` a `60 s` o menos de su hora, la verifica en tiempo constante y responde el 404 si no. Ni el secreto ni las firmas se escriben en logs ni en respuestas. Si los relojes de app y de la API difieren en más de 60 s, app rechaza los pedidos y stderr muestra `api-permisos: app rechazó la consulta`. Una firma reusada dentro de esos 60 s se acepta: en un `GET` no cambia nada, pero repetir un `POST` dentro de los 60 s duplica el hecho. Se necesita Node 26 o superior (`engines`). Usá un valor de ejemplo ficticio en las pruebas locales.
- Si falta algo, el proceso termina con código 1 y una línea: `api-permisos: falta URL_APP`, `api-permisos: URL_APP inválida`, `api-permisos: falta SECRETO_SERVICIOS` o `api-permisos: SECRETO_SERVICIOS inválido` (el secreto solo admite caracteres ASCII imprimibles, sin espacios).

Lo que la API pide a app:

- `GET /interno/pedidos/{id}/ficha` y `GET /interno/pedidos/{id}/detalle` (el detalle, solo para el responsable).
- La respuesta es `200 {"clase":"ok",…}` o `200 {"clase":"no_existe"}`; todo otro status es una falla.
- Tiempo máximo de 2 s por llamada; no sigue redirecciones. El contrato está en `app/src/contrato/servicios.ts`.
- Si app falla, el usuario recibe el 404 de siempre y stderr una de estas líneas, seguida de la línea de siempre: `api-permisos: app no responde`, `api-permisos: app tardó de más`, `api-permisos: app rechazó la consulta`, `api-permisos: respuesta de app fuera de contrato`.

Lo que app pide a la API: `GET /interno/permisos/hechos?desde=<cursor>` con la firma v1, que devuelve `LecturaHechos<HechoPermisos>`, y las dos consultas `POST /interno/permisos/visibles` y `POST /interno/permisos/acceso` con la firma v2 (ver abajo). Sin firma válida, la respuesta es el 404 igual a cualquier otro. App lo lee con `fuenteHechosHttp({ url, secreto })` del contrato, que firma por dentro; para verificar las firmas que le manda la API, app usa `verificarFirma` del contrato.

## Consultas internas de app

app le manda las fichas en la pregunta y la API responde solo la decisión. No llama a app para responderlas.

- `POST /interno/permisos/visibles` (por lote, una por carga de pantalla). Cuerpo: `{"usuario":"carla","fichas":[…]}`. Respuesta: `{"clase":"ok","visibles":[{"id":"P-0004","rol":"legales_responsable","campos":[…]}]}`, solo con los pedidos que ese usuario puede ver y los campos que ve de cada uno.
- `POST /interno/permisos/acceso` (puntual, para adjuntos y entrega). Cuerpo: `{"acceso":"entrega","usuario":"ana","ficha":{…}}`. Respuesta: `{"clase":"permitido"}` o `{"clase":"denegado"}`.
- Tope de cuerpo: `1 MiB`. Con más, la respuesta es el 404.
- Firma v2: el texto firmado es `v2\n<MÉTODO>\n<ruta>\n<t>\n<sha256 del cuerpo>`, con el mismo `HMAC-SHA-256` y la misma ventana de `60 s`. v1 es para los `GET` y v2 para los `POST`; la versión la elige la ruta, no la cabecera. La firma se verifica antes de leer el JSON.
- Sin firma válida, con el cuerpo pasado del tope, con una consulta inválida o con otro método, la respuesta es el 404 igual a cualquier otro. Una consulta inválida escribe en stderr `api-permisos: consulta interna fuera de contrato`.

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

Cada `GET` a un ID con formato `P-0001` deja un hecho `permisos:<n>` (`usuario`, `pedidoId`, `accion: acceso_permitido | acceso_denegado` y `en`), sin contenido. Una consulta por lote deja un solo hecho `listado` (`usuario`, `cantidad` y `en`, sin `pedidoId`); las consultas puntuales dejan `acceso_permitido` o `acceso_denegado`. El `usuario` es `null` si `X-User` falta o no es un usuario. `RegistroAccesos` cumple `FuenteHechos<HechoPermisos>`: se lee con `leerDesde(cursor)`. Guarda solo en memoria, así que después de un reinicio un cursor viejo da `cursor_invalido`. Si falla el registro, la respuesta es 404.

## Seguridad

La API escucha solo en `127.0.0.1`, porque `X-User` se puede falsificar. Los avisos de stderr son textos fijos, sin datos de la request.

## Pruebas que tiene que pasar

| Prueba | Pedido | Respuesta esperada |
|---|---|---|
| A · autorizada | `GET /pedidos/P-0003/estado` como `ana` (solicitante de `P-0003`) | 200 con `{id, estado, responsable, falta}`, sin contenido ni adjuntos |
| B · no autorizada | `GET /pedidos/P-0003/estado` como `beto` (otra área) | 404 `{error: "no encontrado"}`, con el mismo status, cuerpo y headers (salvo `Date`) que `GET /pedidos/P-9999/estado` |

## Fuera de la v1

Escritura, login, base de datos, despliegue, persistencia de hechos y rotación del secreto.
