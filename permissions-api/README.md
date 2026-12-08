# API de permisos (obligatoria)

Servicio aparte e interno, gestionado por 021, que decide en el servidor qué puede ver cada usuario de cada pedido. app le pregunta; el navegador nunca le habla directo. Está hecho con `node:http`, sin dependencias de runtime, e importa solo el contrato neutro de la raíz (`../../contract/src/index.ts`): no importa nada de app. Las reglas de permisos (`src/rules.ts`) y el registro de personas y roles (`src/people.ts`) viven solo acá.

## Comandos

Desde `permissions-api/`:

- `npm ci`
- `npm run typecheck`
- `npm test`
- `npm start`: escucha en `http://127.0.0.1:8022` (otro puerto con la variable `PORT`). Necesita `SERVICES_SECRET` (ver «Levantarla»). No tiene rutas públicas: el navegador y el `curl` de las pruebas le hablan a app, y app le pregunta a esta API.

## Levantarla

```bash
SERVICES_SECRET=<secreto> npm start
```

- `SERVICES_SECRET`: el mismo valor en app y en la API. El secreto nunca viaja: cada pedido interno lleva el header `x-service-signature: t=<unix s>,f=<hex>`, donde `f` es el `HMAC-SHA-256` con el secreto como clave. Los `GET` firman `v1\n<MÉTODO>\n<ruta con query>\n<t>`; esa firma v1 es solo para los `GET`. Los `POST` usan la firma v2, que además cubre los bytes del cuerpo. Quien recibe acepta solo una firma de ese mismo pedido con `t` a `60 s` o menos de su hora, la verifica en tiempo constante y responde el 404 si no. Ni el secreto ni las firmas se escriben en logs ni en respuestas. Si los relojes de app y de la API difieren en más de 60 s, la API rechaza las consultas y app niega (`app: permissions did not decide, denying`). Una firma reusada dentro de esos 60 s se acepta: en un `GET` no cambia nada, pero repetir un `POST` dentro de los 60 s duplica el hecho. Se necesita Node 26 o superior (`engines`). Usá un valor de ejemplo ficticio en las pruebas locales.
- Si falta algo, el proceso termina con código 1 y una línea: `permissions-api: invalid PORT`, `permissions-api: missing SERVICES_SECRET` o `permissions-api: invalid SERVICES_SECRET` (el secreto solo admite caracteres ASCII imprimibles, sin espacios).
- La API no llama a ningún servicio: no necesita la dirección de app. Toda la información para decidir le llega en la consulta.

Lo que app pide a la API: `GET /internal/permissions/events?since=<cursor>` con la firma v1, que devuelve `EventRead<PermissionsEvent>`; `GET /internal/permissions/people` con la firma v1, que devuelve el registro de personas y roles (`{"kind":"ok","people":[…]}`); y las tres consultas `POST /internal/permissions/visible`, `POST /internal/permissions/access` y `POST /internal/permissions/fields` con la firma v2 (ver abajo). Sin firma válida, la respuesta es el 404 igual a cualquier otro. App lee los hechos con `httpEventSource`, las personas con `readPeople` y pregunta con `httpDecider`, los tres del cliente de app (`app/src/contract/permissions-client.ts`), que firman por dentro.

## Consultas internas de app

app le manda las fichas en la pregunta y la API responde solo la decisión.

- `POST /internal/permissions/visible` (por lote, una por carga de pantalla). Cuerpo: `{"user":"carla","summaries":[…]}`. Respuesta: `{"kind":"ok","visible":[{"id":"P-0004","role":"legal_assignee","fields":[…]}]}`, solo con los pedidos que ese usuario puede ver y los campos que ve de cada uno.
- `POST /internal/permissions/access` (puntual, para adjuntos y entrega). Cuerpo: `{"access":"delivery","user":"ana","summary":{…}}`. Respuesta: `{"kind":"allowed"}` o `{"kind":"denied"}`.
- `POST /internal/permissions/fields` (un pedido consultado por ID: `GET /requests/{id}/status` y `GET /requests/{id}` en app). Cuerpo: `{"user":"ana","commandId":"P-0003","summary":{…}}`, con `"summary":null` si el Gestor no tiene ese pedido: igual se pregunta, para que quede el hecho y la respuesta tarde lo mismo. Respuesta: `{"kind":"ok","fields":["status","assignee","missing"]}`; `fields` vacío quiere decir que no ve nada y app responde el 404.
- Tope de cuerpo: `1 MiB`. Con más, la respuesta es el 404.
- Firma v2: el texto firmado es `v2\n<MÉTODO>\n<ruta>\n<t>\n<sha256 del cuerpo>`, con el mismo `HMAC-SHA-256` y la misma ventana de `60 s`. v1 es para los `GET` y v2 para los `POST`; la versión la elige la ruta, no la cabecera. La firma se verifica antes de leer el JSON.
- Sin firma válida, con el cuerpo pasado del tope, con una consulta inválida o con otro método, la respuesta es el 404 igual a cualquier otro. Una consulta inválida escribe en stderr `permissions-api: internal query outside the contract`.

## Reglas

- La identidad la resuelve app desde el header `X-User` (ids del registro de personas, comparación exacta) y llega como `user`; `null` si falta o no es un usuario. La API vuelve a buscar ese id en su propio registro.
- Se niega por defecto: sin una regla que lo permita, no ve nada.
- `visibleFields` (en `src/rules.ts`) dice qué ve cada rol de un pedido:

| Rol sobre el pedido | Ejemplo | Campos |
|---|---|---|
| requester | `ana` en `P-0003` | `status, assignee, missing` |
| legal_assignee | `carla` en `P-0004` | `status, assignee, missing, content, attachments` |
| legal_other | `julia` en `P-0004` | `status, assignee, missing` |
| other_employee (también el admin) | `beto` en `P-0003` | ninguno |

Con lo que decide la API, app responde `GET /requests/{id}/status` (nunca contenido ni adjuntos) y `GET /requests/{id}` (contenido y adjuntos solo para el responsable). Las respuestas, el 404 único y las pruebas A y B están en [`app/README.md`](../app/README.md#consulta-de-un-pedido).

## Personas y roles

Supuesto: la empresa no tiene LDAP ni directorio de roles, así que el registro de personas lo maneja esta API (`src/people.ts`). Cada persona tiene `id`, `email`, `name` y `role` (`requester` o `employee` con su `area`, `legal` con su `task`, o `admin`). Hoy es la lista fija del mock (11 personas); falta el alta y la baja desde una pantalla del front, con cada cambio en auditoría. app lee el registro por `GET /internal/permissions/people` antes de atender cada pedido y, si la API no contesta, sigue con la última copia que leyó (sin ninguna copia, no reconoce a nadie y niega). Leer el registro no deja hecho.

## Auditoría

Cada consulta de un pedido por ID (`fields`) y cada consulta puntual (`access`) deja un hecho `permissions:<n>` (`user`, `commandId`, `accion: access_allowed | access_denied` y `en`), sin contenido; también si el pedido no existe. Una consulta por lote deja un solo hecho `listing` (`user`, `count` y `en`, sin `commandId`). El `user` es `null` si no es un usuario conocido. `AccessLog` cumple `EventSource<PermissionsEvent>`: se lee con `readSince(cursor)`. Guarda solo en memoria, así que después de un reinicio un cursor viejo da `invalid_cursor`. Si falla el registro, la respuesta es el 404 y app niega.

## Seguridad

La API escucha solo en `127.0.0.1` y solo atiende rutas internas firmadas. Los avisos de stderr son textos fijos, sin datos de la request.

## Pruebas que tiene que pasar

Las pruebas A y B de la consigna se hacen contra la consulta pública, que atiende app y decide esta API: ver [`app/README.md`](../app/README.md#consulta-de-un-pedido).

## Fuera de la v1

Escritura, login, base de datos, despliegue, persistencia de hechos y rotación del secreto.
