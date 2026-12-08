# API de permisos (obligatoria)

Servicio aparte e interno, gestionado por 021, que decide en el servidor qué puede ver cada usuario de cada pedido. app le pregunta; el navegador nunca le habla directo. Está hecho con `node:http`, sin dependencias de runtime, e importa solo el contrato neutro de la raíz (`../../contrato/src/index.ts`): no importa nada de app. Las reglas de permisos (`src/reglas.ts`) y el registro de personas y roles (`src/personas.ts`) viven solo acá.

## Comandos

Desde `api-permisos/`:

- `npm ci`
- `npm run typecheck`
- `npm test`
- `npm start`: escucha en `http://127.0.0.1:8022` (otro puerto con la variable `PUERTO`). Necesita `SECRETO_SERVICIOS` (ver «Levantarla»). No tiene rutas públicas: el navegador y el `curl` de las pruebas le hablan a app, y app le pregunta a esta API.

## Levantarla

```bash
SECRETO_SERVICIOS=<secreto> npm start
```

- `SECRETO_SERVICIOS`: el mismo valor en app y en la API. El secreto nunca viaja: cada pedido interno lleva el header `x-firma-servicio: t=<unix s>,f=<hex>`, donde `f` es el `HMAC-SHA-256` con el secreto como clave. Los `GET` firman `v1\n<MÉTODO>\n<ruta con query>\n<t>`; esa firma v1 es solo para los `GET`. Los `POST` usan la firma v2, que además cubre los bytes del cuerpo. Quien recibe acepta solo una firma de ese mismo pedido con `t` a `60 s` o menos de su hora, la verifica en tiempo constante y responde el 404 si no. Ni el secreto ni las firmas se escriben en logs ni en respuestas. Si los relojes de app y de la API difieren en más de 60 s, la API rechaza las consultas y app niega (`app: permisos no decidió, se niega`). Una firma reusada dentro de esos 60 s se acepta: en un `GET` no cambia nada, pero repetir un `POST` dentro de los 60 s duplica el hecho. Se necesita Node 26 o superior (`engines`). Usá un valor de ejemplo ficticio en las pruebas locales.
- Si falta algo, el proceso termina con código 1 y una línea: `api-permisos: PUERTO inválido`, `api-permisos: falta SECRETO_SERVICIOS` o `api-permisos: SECRETO_SERVICIOS inválido` (el secreto solo admite caracteres ASCII imprimibles, sin espacios).
- La API no llama a ningún servicio: no necesita la dirección de app. Toda la información para decidir le llega en la consulta.

Lo que app pide a la API: `GET /interno/permisos/hechos?desde=<cursor>` con la firma v1, que devuelve `LecturaHechos<HechoPermisos>`; `GET /interno/permisos/personas` con la firma v1, que devuelve el registro de personas y roles (`{"clase":"ok","personas":[…]}`); y las tres consultas `POST /interno/permisos/visibles`, `POST /interno/permisos/acceso` y `POST /interno/permisos/campos` con la firma v2 (ver abajo). Sin firma válida, la respuesta es el 404 igual a cualquier otro. App lee los hechos con `fuenteHechosHttp`, las personas con `leerPersonas` y pregunta con `decisorHttp`, los tres del cliente de app (`app/src/contrato/cliente-permisos.ts`), que firman por dentro.

## Consultas internas de app

app le manda las fichas en la pregunta y la API responde solo la decisión.

- `POST /interno/permisos/visibles` (por lote, una por carga de pantalla). Cuerpo: `{"usuario":"carla","fichas":[…]}`. Respuesta: `{"clase":"ok","visibles":[{"id":"P-0004","rol":"legales_responsable","campos":[…]}]}`, solo con los pedidos que ese usuario puede ver y los campos que ve de cada uno.
- `POST /interno/permisos/acceso` (puntual, para adjuntos y entrega). Cuerpo: `{"acceso":"entrega","usuario":"ana","ficha":{…}}`. Respuesta: `{"clase":"permitido"}` o `{"clase":"denegado"}`.
- `POST /interno/permisos/campos` (un pedido consultado por ID: `GET /pedidos/{id}/estado` y `GET /pedidos/{id}` en app). Cuerpo: `{"usuario":"ana","pedidoId":"P-0003","ficha":{…}}`, con `"ficha":null` si el Gestor no tiene ese pedido: igual se pregunta, para que quede el hecho y la respuesta tarde lo mismo. Respuesta: `{"clase":"ok","campos":["estado","responsable","falta"]}`; `campos` vacío quiere decir que no ve nada y app responde el 404.
- Tope de cuerpo: `1 MiB`. Con más, la respuesta es el 404.
- Firma v2: el texto firmado es `v2\n<MÉTODO>\n<ruta>\n<t>\n<sha256 del cuerpo>`, con el mismo `HMAC-SHA-256` y la misma ventana de `60 s`. v1 es para los `GET` y v2 para los `POST`; la versión la elige la ruta, no la cabecera. La firma se verifica antes de leer el JSON.
- Sin firma válida, con el cuerpo pasado del tope, con una consulta inválida o con otro método, la respuesta es el 404 igual a cualquier otro. Una consulta inválida escribe en stderr `api-permisos: consulta interna fuera de contrato`.

## Reglas

- La identidad la resuelve app desde el header `X-User` (ids del registro de personas, comparación exacta) y llega como `usuario`; `null` si falta o no es un usuario. La API vuelve a buscar ese id en su propio registro.
- Se niega por defecto: sin una regla que lo permita, no ve nada.
- `camposVisibles` (en `src/reglas.ts`) dice qué ve cada rol de un pedido:

| Rol sobre el pedido | Ejemplo | Campos |
|---|---|---|
| solicitante | `ana` en `P-0003` | `estado, responsable, falta` |
| legales_responsable | `carla` en `P-0004` | `estado, responsable, falta, contenido, adjuntos` |
| legales_otro | `julia` en `P-0004` | `estado, responsable, falta` |
| otro_empleado (también el admin) | `beto` en `P-0003` | ninguno |

Con lo que decide la API, app responde `GET /pedidos/{id}/estado` (nunca contenido ni adjuntos) y `GET /pedidos/{id}` (contenido y adjuntos solo para el responsable). Las respuestas, el 404 único y las pruebas A y B están en [`app/README.md`](../app/README.md#consulta-de-un-pedido).

## Personas y roles

Supuesto: la empresa no tiene LDAP ni directorio de roles, así que el registro de personas lo maneja esta API (`src/personas.ts`). Cada persona tiene `id`, `email`, `nombre` y `rol` (`solicitante` o `empleado` con su `area`, `legales` con su `tarea`, o `admin`). Hoy es la lista fija del mock (11 personas); falta el alta y la baja desde una pantalla del front, con cada cambio en auditoría. app lee el registro por `GET /interno/permisos/personas` antes de atender cada pedido y, si la API no contesta, sigue con la última copia que leyó (sin ninguna copia, no reconoce a nadie y niega). Leer el registro no deja hecho.

## Auditoría

Cada consulta de un pedido por ID (`campos`) y cada consulta puntual (`acceso`) deja un hecho `permisos:<n>` (`usuario`, `pedidoId`, `accion: acceso_permitido | acceso_denegado` y `en`), sin contenido; también si el pedido no existe. Una consulta por lote deja un solo hecho `listado` (`usuario`, `cantidad` y `en`, sin `pedidoId`). El `usuario` es `null` si no es un usuario conocido. `RegistroAccesos` cumple `FuenteHechos<HechoPermisos>`: se lee con `leerDesde(cursor)`. Guarda solo en memoria, así que después de un reinicio un cursor viejo da `cursor_invalido`. Si falla el registro, la respuesta es el 404 y app niega.

## Seguridad

La API escucha solo en `127.0.0.1` y solo atiende rutas internas firmadas. Los avisos de stderr son textos fijos, sin datos de la request.

## Pruebas que tiene que pasar

Las pruebas A y B de la consigna se hacen contra la consulta pública, que atiende app y decide esta API: ver [`app/README.md`](../app/README.md#consulta-de-un-pedido).

## Fuera de la v1

Escritura, login, base de datos, despliegue, persistencia de hechos y rotación del secreto.
