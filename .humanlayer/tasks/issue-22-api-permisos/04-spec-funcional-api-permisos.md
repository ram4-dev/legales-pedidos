---
task: issue-22-api-permisos
type: spec-funcional
precedencia: 03-design-discussion-api-permisos.md > 02-research-api-permisos.md > ticket.md
---

# Spec funcional · API de permisos (`GET /pedidos/{id}/estado`)

Esta spec describe lo que observan quien consulta la API por HTTP, quien lee los hechos de auditoría (#23 y #24) y quien prepara o verifica el repo. No hay UI, así que no aplican anchos de pantalla. Las firmas y los archivos están en `05-spec-tecnica-api-permisos.md`.

Nombres que se usan abajo:
- **la API**: el servidor HTTP del paquete `api-permisos/`.
- **el 404**: la respuesta única de denegación. Status `404`, cuerpo `{"error":"no encontrado"}` (25 bytes) y headers `content-type: application/json; charset=utf-8`, `content-length: 25` y `cache-control: no-store`, más los que agrega `node:http` (`date`, `connection` y `keep-alive`).
- **ID bien formado**: cumple `P-\d{4,}`, el mismo formato que valida el Intake (D5).
- **usuarios y fichas ficticios**: `USUARIOS` y `FICHAS` del contrato (`app/src/contrato/ficticios.ts`). Las fichas usadas en los ejemplos son: `P-0003` (`en_triage`, solicitante `ana`, sin responsable, `falta: []`), `P-0004` (`en_plantilla`, solicitantes `laura` y `sofia`, responsable `carla`), `P-0006` (`en_revision_especializada`, solicitante `sofia`, en cola), `P-0008` (`completado`, solicitante `ana`, responsable `pablo`). `P-9999` no existe.
- **hecho**: un `HechoPermisos` del contrato: `{id, origen: 'permisos', en, pedidoId, usuario, accion}`.
- **el registro**: `RegistroAccesos`, que guarda los hechos y los expone con `leerDesde(cursor)`.

Los CA llevan el prefijo `CA-P` y sus tests viven solo en `api-permisos/test/`. El prefijo coincide con el de algunos tests de privacidad de `intake/test/` (por ejemplo, `CA-P16`), así que cualquier búsqueda por ID tiene que limitarse a `api-permisos/test/`.

## Criterios de aceptación

### Paquete, perfil y documentación

**CA-P1 · Paquete `api-permisos/`.**
Dado un clon limpio, cuando se corre `cd api-permisos && npm ci && npm run typecheck && npm test`, entonces los tres pasos terminan con código 0, también con el Node local v24.23.0 (con `npm ci` puede aparecer el aviso `EBADENGINE`, que no hace fallar el comando). `api-permisos/package.json` es ESM, pide Node `>=26`, no tiene `dependencies`, sus `devDependencies` son exactamente las de `app/` y tiene los scripts `start`, `test` y `typecheck`. Existen `package-lock.json` y `.gitignore` con `node_modules/`, y `tsconfig.json` es idéntico al de `app/`.

**CA-P2 · Perfil de `docs/issue-workflow.md`.**
Dado el perfil rstack, cuando un agente lo lee, entonces:
- `preparar`, `verificar` y `probar la PR` siguen teniendo los comandos de `intake` y `app` sin cambios, como bloques de código separados;
- después, cada fila agrega su bloque de `api-permisos`: `cd api-permisos && npm ci`, `cd api-permisos && npm run typecheck && npm test` y `(cd api-permisos && npm ci && npm test)`;
- el test `CA-C2` de `app/test/contrato/docs.test.ts` sigue pasando sin modificarse.

**CA-P3 · Documentación.**
Dado `api-permisos/README.md`, cuando alguien lo lee, entonces encuentra:
- los comandos (`npm ci`, `npm run typecheck`, `npm test` y `npm start`) y la variable `PUERTO`, que vale 8022 por defecto;
- la Prueba A (`ana` en `P-0003`) y la Prueba B (`beto` en `P-0003`, comparado contra `P-9999`), las claves que recibe cada rol y la regla de negar por defecto;
- que cada consulta deja un hecho que se lee como `FuenteHechos<HechoPermisos>` con `leerDesde(cursor)`, que los hechos se guardan solo en memoria, y que después de un reinicio un cursor viejo da `cursor_invalido`;
- que la API escucha solo en `127.0.0.1` porque `X-User` se puede falsificar, y que no sirve contenido ni adjuntos, tampoco al responsable.

Ya no aparecen `P-001` ni la sección «Pendiente». En el `README.md` raíz, la fila «API de permisos» de la tabla de piezas ya no dice «pendiente» y muestra `cd api-permisos && npm start`.

**CA-P4 · `npm start`.**
Dado `cd api-permisos && npm start`, cuando arranca, entonces escucha en `127.0.0.1:8022`, o en `PUERTO` si está definida (con `PUERTO=0` toma un puerto libre). Imprime una línea `api-permisos escuchando en http://127.0.0.1:<puerto>` y responde con las fichas y los usuarios ficticios, en memoria: la Prueba A da `200`. Si `PUERTO` no es un entero entre 0 y 65535, escribe en stderr `api-permisos: PUERTO inválido` y termina con código 1, sin escuchar.

### Respuestas

**CA-P5 · Prueba A.**
Dado `ana`, solicitante de `P-0003`, cuando hace `GET /pedidos/P-0003/estado` con `X-User: ana`, entonces recibe `200` y el cuerpo es exactamente `{"id":"P-0003","estado":"en_triage","responsable":null,"falta":[]}`: sin contenido, sin adjuntos y sin `solicitantes`.

**CA-P6 · Prueba B.**
Dado `beto`, de otra área, cuando consulta `P-0003` y después `P-9999`, entonces las dos respuestas tienen el mismo status (`404`), el mismo cuerpo byte a byte (`{"error":"no encontrado"}`) y la misma lista de headers con sus valores, salvo `date`. `date` está en las dos.

**CA-P7 · Se niega por defecto.**
Dado `GET /pedidos/P-0003/estado` sin `X-User`, con `X-User: zoe` (desconocido), con `X-User: Ana` (la comparación es exacta), con dos headers `X-User` (`ana` y `beto`, que Node junta en `"ana, beto"`) o como `ana` sobre `P-0004` (no hay regla que se lo permita), cuando llega la respuesta, entonces es el 404, igual a la de `beto` en `P-9999` salvo `date`.

**CA-P8 · Claves exactas por rol.**
Dados los cuatro roles, cuando cada uno consulta, entonces las claves del cuerpo son exactamente las de esta tabla, tanto en la función de consulta como por HTTP:

| Usuario | Pedido | Rol sobre el pedido | Status | Claves exactas |
|---|---|---|---|---|
| `ana` | `P-0003` | solicitante | 200 | `estado, falta, id, responsable` |
| `beto` | `P-0003` | otro_empleado | 404 | `error` |
| `carla` | `P-0004` | legales_responsable | 200 | `estado, falta, id, responsable` |
| `julia` | `P-0004` | legales_otro | 200 | `estado, falta, id, responsable` |

El test confirma con `rolSobre` del contrato que cada fila corresponde a ese rol. Los valores de `estado`, `responsable` y `falta` son los de la ficha (por ejemplo, `carla` en `P-0004` recibe `responsable: "carla"`). Otros casos que también se cubren: `sofia` en `P-0004` (cosolicitante), `tomas` en `P-0006` (Legales, pedido en cola) y `ana` y `pablo` en `P-0008` reciben `200` con esas cuatro claves (`responsable: "pablo"`); `ana` en `P-0004` recibe el 404.

**CA-P9 · No sale contenido.**
Dada una lectura de estado que devuelve fichas con claves extra (`contenido`, `adjuntos` y `cuerpo`, con cadenas trampa únicas), cuando consultan los cuatro roles, entonces el cuerpo no tiene esas claves ni las cadenas trampa, y nunca incluye `solicitantes` ni ningún correo. El código de `api-permisos/src/` no usa `RepositorioDocumentos`.

**CA-P10 · Rutas, métodos e IDs mal formados.**
Dadas estas requests: `GET /pedidos/P-001/estado`, `GET /pedidos/P%2D0003/estado`, `GET //pedidos/P-0003/estado`, `GET /pedidos/P-0003/estado/`, `GET /pedidos/P-0003`, `GET /`, y `POST`, `PUT` y `DELETE` sobre `/pedidos/P-0003/estado`, todas con `X-User: ana`, cuando llegan las respuestas, entonces todas son el 404, iguales a la de `beto` en `P-9999` salvo `date`, y ninguna deja un hecho. `HEAD /pedidos/P-0003/estado` recibe `404` sin cuerpo y tampoco deja hecho. `GET /pedidos/P-0003/estado?x=1` como `ana` recibe el mismo `200` que sin query.

**CA-P11 · Headers de las respuestas.**
Dadas una respuesta `200` y el 404, cuando se leen sus headers, entonces las dos traen `content-type: application/json; charset=utf-8`, un `content-length` igual a los bytes del cuerpo y `cache-control: no-store`, y ninguna trae `transfer-encoding`.

**CA-P12 · Falla la lectura de estado.**
Dada una lectura de estado que rechaza (con un error cuyo mensaje es una cadena trampa), cuando `ana` consulta `P-0003`, entonces recibe el 404, igual al de `P-9999` salvo `date`. Queda un hecho `acceso_denegado` con `usuario: 'ana'`, y se escribe en stderr una sola línea, exactamente `api-permisos: falló la lectura de estado`, sin el mensaje del error ni el ID.

**CA-P13 · Falla el registro de auditoría.**
Dado un registro cuyo `registrar` rechaza, cuando `ana` consulta `P-0003`, entonces recibe el 404, y no un `200`: no hay acceso sin auditoría. Se escribe en stderr una sola línea, exactamente `api-permisos: falló el registro de auditoría`.

**CA-P14 · Error inesperado al responder.**
Dada una ficha que no se puede serializar a JSON, cuando un usuario con permiso la consulta, entonces recibe el 404 y se escribe en stderr una sola línea, exactamente `api-permisos: error inesperado`. El proceso sigue respondiendo: la request siguiente, la Prueba A, da `200`. El hecho `acceso_permitido` ya registrado queda, porque registra la decisión y no la entrega.

**CA-P15 · Mismo camino para denegado e inexistente.**
Dado un ID bien formado, cuando no viene `X-User` o el usuario es desconocido, entonces igual se consulta la lectura de estado con ese ID. Tanto `beto` en `P-0003` como `beto` en `P-9999` registran un hecho y reciben la misma respuesta. No hay retardos artificiales ni tests de tiempo.

### Auditoría

**CA-P16 · Un hecho por consulta.**
Dada una consulta `GET` a un ID bien formado, cuando termina, entonces el registro tiene exactamente un hecho nuevo, y ya está ahí cuando llega la respuesta:

| Consulta | `usuario` | `accion` |
|---|---|---|
| `ana` en `P-0003` | `'ana'` | `acceso_permitido` |
| `beto` en `P-0003` | `'beto'` | `acceso_denegado` |
| `beto` en `P-9999` | `'beto'` | `acceso_denegado` |
| sin `X-User` en `P-0003` | `null` | `acceso_denegado` |
| `zoe` en `P-0003` | `null` | `acceso_denegado` |

`pedidoId` es el ID consultado, `origen` es `'permisos'` y `en` es el instante ISO 8601 del reloj del registro (en los tests, un reloj fijo).

**CA-P17 · Los hechos no llevan contenido.**
Dados los hechos que dejan las consultas de CA-P9 y CA-P16, cuando se leen con `leerDesde(null)`, entonces cada uno tiene exactamente las claves `accion, en, id, origen, pedidoId, usuario`. No aparecen las cadenas trampa de la ficha, ni el valor de un `X-User` que no se resolvió a un usuario (por ejemplo, `usuario-trampa-xyz`), ni correos.

**CA-P18 · El registro es un canal de hechos.**
Dado un `RegistroAccesos`:
- vacío, `leerDesde(null)` devuelve `{clase: 'ok', hechos: [], cursor: null}`;
- `registrar` asigna ids `permisos:1`, `permisos:2`, … contiguos, pone `origen: 'permisos'` y el `en` del reloj, y devuelve el hecho congelado (`Object.isFrozen`);
- `leerDesde(<último cursor>)` devuelve solo lo nuevo; sin novedades devuelve `hechos: []` y el mismo cursor;
- un cursor mal formado (`'permisos:0'`, `'permisos:x'`, `''`), de otro origen (`'intake:1'`) o posterior al último devuelve `{clase: 'cursor_invalido'}` sin rechazar;
- 20 llamadas concurrentes a `registrar` reciben ids únicos y contiguos, y modificar el array que devolvió `leerDesde` no cambia lo que se lee después;
- cumple `FuenteHechos<HechoPermisos>`, y `registrar` no acepta `id`, `origen`, `en` ni claves de contenido (lo verifica el typecheck).

### Seguridad y límites

**CA-P19 · La autorización vive solo en el servidor.**
Dada una request que trae pistas de permisos (`X-Rol: legales`, `?rol=legales_responsable`, `?campos=contenido`), cuando la hace `beto` sobre `P-0003`, entonces recibe el 404. Si la hace `ana`, recibe el mismo `200` de la Prueba A. Ninguna respuesta trae `rol`, `campos`, `permisos` ni otra clave fuera de las de CA-P8: el front solo muestra lo que llega.

**CA-P20 · Solo en loopback.**
Dado el servidor levantado con la función de la API, cuando se lee su dirección, entonces es `127.0.0.1`. En `api-permisos/src/`, el único `.listen(` está en `http.ts` y usa `'127.0.0.1'`.

**CA-P21 · Aislamiento del paquete.**
Dados los archivos de `api-permisos/src/`, cuando se revisan, entonces:
- solo importan `node:*`, `./<x>.ts` y `../../app/src/contrato/index.ts`: nada de `intake/` ni de otros archivos del contrato;
- no contienen `any`, `TODO`, `enum` ni `namespace`;
- no escriben estado de pedidos: solo leen con `LecturaEstado`.

**CA-P22 · Los comandos de verificación del perfil pasan.**
Dado el perfil con las filas de CA-P2, cuando se corren `preparar`, `verificar` y `probar la PR` (sin `gh pr checkout`), entonces todo termina con código 0: las suites de `intake/`, `app/` y `api-permisos/`, sin cambios en `app/src/contrato/`, `app/`, `intake/` ni `.github/`.

## Casos borde cubiertos
- `X-User` ausente, desconocido, con otra capitalización o duplicado (CA-P7, CA-P16). Solicitante de otro pedido (CA-P7). Cosolicitante y pedido en cola (CA-P8).
- ID inexistente bien formado contra uno mal formado: el primero deja hecho y el segundo no, y la respuesta es la misma (CA-P10, CA-P15, CA-P16).
- Falla la lectura, falla el registro o falla la serialización (CA-P12, CA-P13, CA-P14).
- Registro vacío, sin novedades, cursor viejo después de un reinicio y llamadas concurrentes (CA-P18).
- Query ignorada, paths codificados o con doble barra, y métodos distintos de `GET`, incluido `HEAD` (CA-P10).

## Mapa ticket → CA

| Casilla del ticket | CA |
|---|---|
| Prueba A con `ana` | CA-P5, CA-P8 |
| Prueba B con `beto`, igual que un ID inexistente | CA-P6, CA-P10, CA-P11 |
| Se niega por defecto | CA-P7, CA-P12, CA-P13, CA-P14 |
| Claves exactas por los cuatro roles; ningún campo de contenido | CA-P8, CA-P9 |
| Auditoría por acceso y por denegación, sin contenido, en el canal de hechos | CA-P15, CA-P16, CA-P17, CA-P18 |
| La autorización vive solo en el servidor | CA-P19, CA-P20 |
| Los comandos de verificación del perfil pasan | CA-P1, CA-P2, CA-P22 |
| Módulos y estado: dueño de `api-permisos/`, no escribe el estado del pedido | CA-P21, CA-P22 |
| Identidad simulada y datos ficticios (resultado esperado) | CA-P3, CA-P4 |

## Qué queda afuera
- Endpoints de escritura, login real, sesión, base de datos y despliegue.
- Servir contenido o adjuntos, aunque sea al responsable (D6). Si después hace falta, se agrega una clave solo para ese rol.
- Implementar `LecturaEstado` sobre el Gestor (#21). Acá solo está la versión en memoria sobre `FICHAS`.
- Un endpoint HTTP para leer los hechos. #24 y #23 usan el registro en el mismo proceso.
- Persistir la auditoría entre reinicios, ponerle límite de tamaño o rotarla.
- `405` y `Allow`, igualar los tiempos de respuesta y tests de tiempo.
- Cambiar `app/src/contrato/`, la fila `paquetes` del perfil o `.github/workflows/`.
