---
task: issue-32-api-permisos-servicio
type: spec-funcional
precedencia: 03-design-discussion-api-permisos-servicio.md > 02-research-api-permisos-servicio.md > ticket.md
---

# Spec funcional · API de permisos como servicio propio que lee app por HTTP

Esta spec describe lo que observan quien consulta la API por HTTP, quien la levanta con `npm start`, el servicio app (que lee los hechos con un cursor y va a servir la ficha y el detalle en otro issue) y quien verifica el repo. No hay UI, así que no aplican anchos de pantalla. Las firmas, los archivos y la tabla CA → test están en `05-spec-tecnica-api-permisos-servicio.md`.

Nombres que se usan abajo:
- **la API**: el servidor HTTP de `api-permisos/`.
- **el 404**: la respuesta única de denegación que ya existe. Status `404`, cuerpo `{"error":"no encontrado"}` (25 bytes) y headers `content-type: application/json; charset=utf-8`, `content-length: 25` y `cache-control: no-store`, más los de `node:http` (`date`, `connection`, `keep-alive`). «Igual al 404» quiere decir: mismo status, mismo cuerpo byte a byte y la misma lista de headers con sus valores salvo `date`, comparado contra `beto` en `GET /pedidos/P-9999/estado` (la referencia de #22).
- **el contrato de servicios**: el archivo nuevo `app/src/contrato/servicios.ts`, re-exportado desde `app/src/contrato/index.ts`.
- **el secreto**: el valor de la variable `SECRETO_SERVICIOS`, que viaja en el header `x-secreto-servicio`. En los tests es una cadena trampa única (`secreto-e2e-4b9d`), nunca un valor real.
- **app falso**: un servidor `node:http` de test que cumple el contrato de servicios sobre `FICHAS` y `DETALLE_P0004` (solo P-0004 tiene detalle), en `127.0.0.1` y puerto libre.
- **app caído**: una `URL_APP` que apunta a un puerto de `127.0.0.1` donde no escucha nadie.
- **hecho**: un `HechoPermisos` (`{id, origen: 'permisos', en, pedidoId, usuario, accion}`).
- **las fallas de app**: `sin_respuesta` (no conecta, se corta o redirige), `tiempo_agotado` (pasan 2 s sin respuesta completa, cuerpo incluido), `rechazado` (cualquier status distinto de 200) y `fuera_de_contrato` (200 que no es JSON o no cumple la forma).

Los CA llevan el prefijo `CA-H`. `CA-S` ya lo usa `intake/test/`, por eso no se usa el `CA-Sn` del 03 (D2). Los tests de este issue viven en `app/test/contrato/servicios.test.ts` y en `api-permisos/test/`.

## Criterios de aceptación

### Contrato de servicios (`app/src/contrato/servicios.ts`)

**CA-H1 · Rutas, header y tiempo como código.**
Dado el contrato, cuando se importa desde `app/src/contrato/index.ts`, entonces exporta:
- `CABECERA_SECRETO = 'x-secreto-servicio'`, `ENTORNO_SECRETO = 'SECRETO_SERVICIOS'` y `TIEMPO_MAXIMO_MS = 2000`;
- `rutaFicha('P-0004') === '/interno/pedidos/P-0004/ficha'`, `rutaDetalle('P-0004') === '/interno/pedidos/P-0004/detalle'`, y el ID va con `encodeURIComponent` (`rutaFicha('a/b')` da `/interno/pedidos/a%2Fb/ficha`);
- `RUTA_HECHOS = '/interno/permisos/hechos'`, `rutaHechos(null) === RUTA_HECHOS` y `rutaHechos('permisos:3') === '/interno/permisos/hechos?desde=permisos%3A3'`.

Los tests `CA-C4` (imports solo `./[a-z]+.ts`, `index.ts` re-exporta todos los archivos) y `CA-C5` (sin `any`, `TODO`, `enum`, `namespace` ni `boolean`) de `app/test/contrato/reglas.test.ts` siguen pasando sin cambios.

**CA-H2 · «No existe» es un 200 con `clase: 'no_existe'`; todo otro status es una falla.**
Dado un endpoint de app, cuando responde, entonces:
- `200 {"clase":"ok","ficha":…}` o `200 {"clase":"ok","detalle":…}` es el pedido;
- `200 {"clase":"no_existe"}` es «no existe»;
- cualquier otro status (incluido `404`, que es lo que app responde sin el secreto o con uno incorrecto) es la falla `rechazado`, nunca «no existe».

Las respuestas del endpoint de hechos de la API son `LecturaHechos<HechoPermisos>` tal cual (`{clase:'ok', hechos, cursor}` o `{clase:'cursor_invalido'}`). Estados y fallas son uniones de tipos (`RespuestaFicha`, `RespuestaDetalle`, `FallaInterna`, `Llamada`).

**CA-H3 · Validación de la ficha.**
Dado un JSON que llega de app para el pedido `P-0003`, cuando se valida, entonces:
- `{clase:'ok', ficha: <FICHAS.en_triage>}` da un objeto nuevo (no el mismo) igual a la ficha, y las claves que sobran (por ejemplo, `contenido: 'contenido-trampa-7f3a'`) no aparecen en el resultado;
- `{clase:'no_existe'}` da `{clase:'no_existe'}`;
- da «fuera de contrato» si: no es un objeto, `clase` no es `ok` ni `no_existe`, falta `ficha`, `ficha.id` no es `P-0003`, `estado` no es uno de `ESTADOS_PEDIDO`, `responsable` no es texto ni `null`, `falta` tiene un nombre fuera de `NOMBRES_CAMPO` o no es lista, o `solicitantes` no es una lista de textos. Nunca se devuelve una ficha a medias.

**CA-H4 · Validación del detalle.**
Dado un JSON que llega de app para `P-0004`, cuando se valida, entonces:
- `{clase:'ok', detalle: DETALLE_P0004}` da un objeto nuevo igual a `DETALLE_P0004`; las claves que sobran, en cualquier nivel (también dentro de `campos`, por ejemplo `texto`), no aparecen;
- `{clase:'no_existe'}` da `{clase:'no_existe'}`;
- da «fuera de contrato» si: un campo conocido (`contraparte`, `proposito`, `objeto_servicio`, `plazo`) no es texto, una versión tiene `pedidoId` distinto de `P-0004`, `version` no es entero ≥ 1, `bytes` no es entero ≥ 0, `sha256`, `subidoPor` o `en` no son texto, `link` no es exactamente `interno:documentos/P-0004/v<version>`, o un adjunto no tiene `nombre` y `tipoMime` de texto y `bytes` entero ≥ 0.

**CA-H5 · Validación de la lectura de hechos.**
Dado un JSON que llega del endpoint de hechos, cuando se valida, entonces:
- `{clase:'ok', hechos:[…], cursor}` con hechos válidos da un objeto nuevo igual; `{clase:'cursor_invalido'}` da `{clase:'cursor_invalido'}`; `cursor` puede ser texto o `null`;
- da «fuera de contrato» si un hecho no tiene exactamente las seis claves `accion, en, id, origen, pedidoId, usuario`, si su `id` no es un cursor `permisos:<n>` válido, `origen` no es `permisos`, `en` no es una fecha que `Date.parse` entienda, `pedidoId` no es texto, `usuario` no es texto ni `null`, o `accion` no es `acceso_permitido` ni `acceso_denegado`. Un hecho con una séptima clave (`cuerpo`) hace fallar toda la lectura.

**CA-H6 · La llamada interna: método, header, tiempo y fallas.**
Dado `llamarInterno({url, secreto, tiempoMs?}, ruta)`, cuando llama a un servidor, entonces hace `GET <url><ruta>` con `x-secreto-servicio: <secreto>` y devuelve, sin rechazar nunca:
- `{clase:'ok', cuerpo}` con el JSON ya parseado si el status es 200;
- `sin_respuesta` si el puerto está cerrado;
- `tiempo_agotado` si el servidor no contesta, o si manda los headers y deja el cuerpo colgado, dentro de `tiempoMs` (por defecto 2000; los tests usan 200);
- `rechazado` con 404 o 500;
- `fuera_de_contrato` con un 200 que no es JSON.

**CA-H7 · Las redirecciones no se siguen.**
Dado un app que responde `302` con `Location` hacia otro servidor, cuando `llamarInterno` lo llama, entonces el resultado es `sin_respuesta` y el segundo servidor no recibe ninguna request (el secreto no viaja a otro destino).

**CA-H8 · Cliente de hechos para app.**
Dado `fuenteHechosHttp({url, secreto})`, cuando se usa como `FuenteHechos<HechoPermisos>`, entonces:
- `leerDesde(null)` pide `GET /interno/permisos/hechos` y `leerDesde('permisos:2')` pide `?desde=permisos%3A2`, los dos con el header del secreto, y devuelven la lectura validada (`ok` o `cursor_invalido`);
- ante cualquier falla de la llamada o una respuesta fuera de contrato, rechaza con un `Error` cuyo mensaje es exactamente `permisos: <falla>` (`permisos: sin_respuesta`, `permisos: tiempo_agotado`, `permisos: rechazado` o `permisos: fuera_de_contrato`), sin la URL ni el secreto;
- compila asignado a `FuenteHechos<HechoPermisos>` sin casts, y app lo puede usar sin importar nada de `api-permisos/`.

### Lecturas por HTTP contra app (`api-permisos/`)

**CA-H9 · Con app sano, las lecturas devuelven lo de app.**
Dado `lecturasHttp({url, secreto})` contra el app falso, cuando se llama, entonces `lectura.ficha('P-0003')` da `FICHAS.en_triage`, `lectura.ficha('P-9999')` da `undefined`, `contenido.detalle('P-0004')` da `DETALLE_P0004` y `contenido.detalle('P-0003')` da `undefined`. Cada request que recibe el app falso trae `x-secreto-servicio` con el secreto, y no se escribe ningún aviso.

**CA-H10 · Cada falla de app deja un aviso fijo y rechaza.**
Dado `lecturasHttp` con un `avisar` que captura líneas, cuando `ficha` o `detalle` encuentran una falla, entonces rechazan y queda exactamente una línea:

| Situación | Aviso |
|---|---|
| app caído | `api-permisos: app no responde` |
| app no contesta en `tiempoMs` | `api-permisos: app tardó de más` |
| app responde 404 porque el secreto no coincide, o 500 | `api-permisos: app rechazó la consulta` |
| 200 que no es JSON, ficha de otro pedido o forma inválida | `api-permisos: respuesta de app fuera de contrato` |

Ni el aviso ni el mensaje del error incluyen el ID, la URL, el status ni el secreto.

**CA-H11 · Si app falla, el usuario recibe el 404 de siempre.**
Dada la API levantada con `lecturasHttp` contra un app que falla de cada una de las cuatro formas de CA-H10, cuando `ana` pide `GET /pedidos/P-0003/estado` y `GET /pedidos/P-0003`, entonces cada respuesta es igual al 404 (nunca un 5xx ni otro cuerpo), queda un hecho `acceso_denegado` con `usuario: 'ana'`, y los avisos son exactamente dos líneas, en este orden: la de CA-H10 y `api-permisos: falló la lectura de estado`.
Dado un app cuya ficha responde bien pero cuyo detalle falla, cuando `carla` pide `GET /pedidos/P-0004`, entonces recibe el 404 y los avisos son la línea de CA-H10 y `api-permisos: falló la lectura de contenido`.

**CA-H12 · Lo que sobra en las respuestas de app no sale.**
Dado un app falso que agrega a la ficha y al detalle claves trampa (`contenido-trampa-7f3a`, `texto-trampa-9c1d`, `cuerpo-extra-9c1d`, también dentro de `campos`, de cada versión y de cada adjunto), cuando consultan `ana` (P-0003) y `carla` (P-0004) por las dos rutas públicas, entonces `ana` recibe exactamente el cuerpo de la Prueba A, `carla` recibe las seis claves de siempre, ninguna respuesta ni ningún hecho contienen las cadenas trampa, y ninguna respuesta trae `solicitantes`.

**CA-H13 · Las rutas públicas responden igual que hoy.**
Dados dos servidores de la API, uno con `lecturaEnMemoria(FICHAS)` y la fuente de contenido ficticia (solo P-0004), y otro con `lecturasHttp` contra el app falso, cuando se pide `GET /pedidos/{id}/estado` y `GET /pedidos/{id}` para `ana`, `beto`, `carla`, `julia`, `laura`, sin `X-User` y con `X-User: zoe`, sobre `P-0003`, `P-0004` y `P-9999`, entonces los dos dan el mismo status, el mismo cuerpo y los mismos headers salvo `date`. Además, el app falso recibe solo pedidos de ficha para `/estado` y para quienes no son responsables, y recibe un pedido de detalle solo cuando `carla` pide `GET /pedidos/P-0004` (D16). `X-User` sigue siendo la identidad simulada. Los tests actuales de #22 y #24 siguen pasando; el único que cambia es el primero de `CA-P4`, que reemplaza CA-H16.

### Arranque y entorno

**CA-H14 · Sin entorno válido, no arranca.**
Dado `node src/main.ts` (lo que corre `npm start`), cuando el entorno es el de esta tabla, entonces termina con código 1, stdout vacío, no escucha y stderr es exactamente la línea indicada. Se valida en el orden `PUERTO`, `URL_APP`, `SECRETO_SERVICIOS`, y un valor vacío cuenta como ausente (salvo `PUERTO`, donde vacío es inválido, como hoy):

| Entorno | stderr |
|---|---|
| `PUERTO=abc` (con o sin el resto) | `api-permisos: PUERTO inválido` |
| sin `URL_APP`, o `URL_APP=` | `api-permisos: falta URL_APP` |
| `URL_APP` que no parsea (`no-es-url`), con usuario o contraseña (`http://u:p@127.0.0.1:8023`), con path (`http://127.0.0.1:8023/base/`), con query (`…?x=1`) o fragmento (`…#f`), con otro esquema (`ftp://127.0.0.1`), o `http://` a un host que no es `127.0.0.1`, `[::1]` ni `localhost` (`http://app.empresa.test`) | `api-permisos: URL_APP inválida` |
| `URL_APP` válida, sin `SECRETO_SERVICIOS` o vacío | `api-permisos: falta SECRETO_SERVICIOS` |
| `URL_APP` válida, `SECRETO_SERVICIOS` fuera de `/^[\x21-\x7e]+$/` (con espacios o caracteres no ASCII imprimibles; fetch y node:http los recortan o rechazan y nunca coincidirían) | `api-permisos: SECRETO_SERVICIOS inválido` |

Ningún mensaje repite el valor recibido.

**CA-H15 · URLs de app que se aceptan.**
Dado `SECRETO_SERVICIOS` no vacío y ASCII imprimible sin espacios (cualquier largo, por ejemplo `s`), cuando `URL_APP` es `http://127.0.0.1:8023`, `http://127.0.0.1:8023/`, `http://localhost:8023`, `http://[::1]:8023` o `https://app.empresa.test`, entonces el entorno es válido y lo que se guarda es el origen (`http://127.0.0.1:8023`, …, `https://app.empresa.test`), sin barra final. El puerto sigue siendo `PUERTO` (8022 por defecto).

**CA-H16 · `npm start` con entorno arranca contra app.**
Dado el app falso levantado, cuando se corre `node src/main.ts` con `PUERTO=0`, `URL_APP=<url del app falso>` y `SECRETO_SERVICIOS=<secreto>`, entonces imprime en stdout `api-permisos escuchando en http://127.0.0.1:<puerto>` y la Prueba A (`ana` en `GET /pedidos/P-0003/estado`) da `200` con `{"id":"P-0003","estado":"en_triage","responsable":null,"falta":[]}`. Si al arrancar el app no responde, arranca igual (no hay chequeo de salud). `main.ts` ya no usa `FICHAS` ni `lecturaEnMemoria`.

### Endpoint interno de hechos

**CA-H17 · Con el secreto, devuelve los hechos desde un cursor.**
Dada la API con `interno: {secreto, hechos: registro}` y tres consultas hechas, cuando se pide `GET /interno/permisos/hechos` con `x-secreto-servicio: <secreto>`, entonces responde `200` con los headers de siempre (`content-type` JSON utf-8, `content-length` exacto, `cache-control: no-store`) y un cuerpo igual a `JSON.stringify(await registro.leerDesde(null))`. Además:
- `?desde=permisos%3A1` da los hechos `permisos:2` y `permisos:3`, con `cursor: 'permisos:3'`;
- `?desde=permisos:3` da `hechos: []` y el mismo cursor;
- `?desde=` (vacío), `?desde=permisos:9` o `?desde=intake:1` dan `200 {"clase":"cursor_invalido"}`;
- si `desde` se repite, vale el primero; otras claves de la query se ignoran;
- leer los hechos no deja un hecho nuevo ni un aviso.

**CA-H18 · Sin el secreto correcto, el 404 de siempre.**
Dada la misma API, cuando se pide el endpoint de hechos sin el header, con un secreto incorrecto del mismo largo, con uno de otro largo, con el header vacío, con el header repetido (el correcto y otro), con `POST`, `PUT` o `DELETE` y el secreto correcto, o en `/interno/permisos/hechos/` o `/interno/permisos/hechosx` con el secreto correcto, entonces cada respuesta es igual al 404; con `HEAD`, `404` sin cuerpo. Ninguna deja un hecho ni un aviso.

**CA-H19 · El secreto se compara en tiempo constante.**
Dado `secretoValido(recibido, esperado)`, cuando se compara, entonces da verdadero solo si `recibido` es un texto idéntico a `esperado`, y falso con `undefined`, una lista, `''`, otro valor del mismo largo u otro largo, sin lanzar. Compara los SHA-256 de los dos valores con `crypto.timingSafeEqual`, de modo que el largo del secreto no cambia el camino. `api-permisos/src/` no compara el secreto con `===`, `!==` ni `includes`.

**CA-H20 · El secreto nunca sale.**
Dada una corrida completa (la de CA-H22) con el secreto `secreto-e2e-4b9d`, cuando se juntan stdout y stderr del proceso, todos los cuerpos y headers de las respuestas públicas e internas, y los hechos, entonces el secreto no aparece en ninguno. Tampoco aparece en los avisos ni en los mensajes de error de `lecturasHttp` y `fuenteHechosHttp`, ni en el resultado de `llamarInterno` ante una falla.

**CA-H21 · `crearManejador(deps)` sigue funcionando en memoria.**
Dado `crearManejador` o `escuchar` con `Dependencias` sin `interno` (lectura en memoria y `RegistroAccesos`, como arma el front), cuando se piden las rutas públicas, entonces responden como hoy; y cuando se pide `GET /interno/permisos/hechos` con cualquier header `x-secreto-servicio`, la respuesta es igual al 404. `cd front && npm run typecheck && npm test` pasa sin cambios en `front/`.

### E2E, documentación y límites

**CA-H22 · La API real contra un app falso por HTTP.**
Dado el app falso con el secreto `secreto-e2e-4b9d` y la API levantada con `node src/main.ts` (proceso aparte) contra él, cuando se hacen, en orden, las requests de esta tabla, entonces:

| Request | Resultado |
|---|---|
| `beto`, `GET /pedidos/P-9999/estado` (la referencia) | `404 {"error":"no encontrado"}` |
| `ana`, `GET /pedidos/P-0003` (solicitante) | `200`, exactamente `{"id":"P-0003","estado":"en_triage","responsable":null,"falta":[]}`: sin `contenido` ni `adjuntos` |
| `carla`, `GET /pedidos/P-0004` (responsable) | `200` con `id, estado, responsable, falta, contenido, adjuntos`, y `contenido`/`adjuntos` iguales a `DETALLE_P0004` |
| `beto`, `GET /pedidos/P-0003` (otro empleado) | igual al 404 |
| `GET /interno/permisos/hechos` con el secreto | `200`, `clase: 'ok'`, cuatro hechos en orden (`permisos:1` a `permisos:4`): `beto`/`P-9999` denegado, `ana`/`P-0003` permitido, `carla`/`P-0004` permitido, `beto`/`P-0003` denegado; `cursor: 'permisos:4'` |
| el mismo, sin secreto y con uno incorrecto | igual al 404 |
| se cierra el app falso; `ana`, `GET /pedidos/P-0003` | igual al 404; las líneas `api-permisos:` de stderr son exactamente `api-permisos: app no responde` y `api-permisos: falló la lectura de estado` |

Cada request que recibió el app falso traía el secreto en `x-secreto-servicio`. `fuenteHechosHttp({url: <url de la API>, secreto}).leerDesde(null)` devuelve la misma lectura que el endpoint.

**CA-H23 · El README dice cómo levantarla con app.**
Dado `api-permisos/README.md`, cuando alguien lo lee, entonces encuentra una sección `## Levantarla con app` con: el comando `URL_APP=http://127.0.0.1:8023 SECRETO_SERVICIOS=<secreto> npm start`, las variables `URL_APP` y `SECRETO_SERVICIOS` y qué pasa si faltan (los cuatro textos de CA-H14), que `http://` solo se acepta hacia `127.0.0.1`, `[::1]` o `localhost` y `https://` hacia cualquier host, el header `x-secreto-servicio`, las rutas `/interno/pedidos/{id}/ficha`, `/interno/pedidos/{id}/detalle` y `/interno/permisos/hechos?desde=<cursor>`, `{"clase":"no_existe"}`, `fuenteHechosHttp`, el tiempo máximo de 2 s y los cuatro avisos de CA-H10. Ya no dice que `npm start` usa fichas ficticias, y «Fuera de la v1» ya no lista el endpoint de auditoría. Todas las cadenas que fija `CA-P3` siguen presentes.

**CA-H24 · Límites del paquete.**
Dado el repo después del cambio, cuando se revisa, entonces: `api-permisos/package.json` sigue sin `dependencies`; `api-permisos/src/` solo importa `node:*`, `./<x>.ts` y `../../app/src/contrato/index.ts`, no contiene `any`, `TODO`, `enum` ni `namespace`, y su único `.listen(` sigue en `http.ts` con `'127.0.0.1'` (`CA-P1`, `CA-P20` y `CA-P21`, sin cambios); `main.ts` no menciona `FICHAS` ni `lectura-memoria`; y los datos de los tests son ficticios (correos solo `@empresa.test`). No cambian `front/`, el `README.md` raíz, `docs/issue-workflow.md`, `app/package.json` ni `app/README.md`.

## Casos borde cubiertos
- App caído al arrancar o durante la corrida (CA-H16, CA-H22), lento, con cuerpo colgado, que redirige, que responde 404/500, basura o la ficha de otro pedido (CA-H6, CA-H7, CA-H10, CA-H11).
- Secreto mal configurado en app: 404 de app → `rechazado` con aviso, nunca «no existe» silencioso (CA-H2, CA-H10).
- Claves extra en ficha, detalle y hechos (CA-H3, CA-H4, CA-H5, CA-H12).
- Cursor ausente, vacío, codificado, repetido, de otro origen o posterior al último (CA-H17).
- Header del secreto ausente, vacío, repetido o de otro largo; otro método; ruta casi igual; API sin `interno` (CA-H18, CA-H19, CA-H21).
- `URL_APP` con credenciales, path, query, fragmento, otro esquema o `http://` remoto (CA-H14).

## Mapa ticket → CA

| Casilla del ticket | CA |
|---|---|
| Contrato como código en `app/src/contrato/` con tests | CA-H1, CA-H2, CA-H3, CA-H4, CA-H5, CA-H6, CA-H7 |
| `LecturaEstado` y `LecturaContenido` HTTP; `main.ts` con URL y secreto; sin ellos no arranca | CA-H9, CA-H14, CA-H15, CA-H16, CA-H24 |
| App que no responde, tarda o rompe el contrato: 404 de siempre y aviso fijo | CA-H10, CA-H11, CA-H12 |
| Endpoint interno de hechos solo con el secreto; cliente `FuenteHechos<HechoPermisos>` | CA-H8, CA-H17, CA-H18 |
| Secreto en tiempo constante, nunca en logs ni respuestas | CA-H19, CA-H20 |
| Endpoints públicos sin cambios; `X-User` simulado | CA-H13 |
| `crearManejador(deps)` en memoria para el front | CA-H21 |
| E2E contra app falso | CA-H22 |
| README de cómo levantarla con app | CA-H23 |

## Qué queda afuera
- Los endpoints internos reales de app (los hace el issue del servicio app sobre este contrato).
- Tocar `front/`, el `README.md` raíz (su fila sigue mostrando `cd api-permisos && npm start`, que ahora pide las variables: lo ajusta el issue que edita el README raíz), `docs/issue-workflow.md`, `app/package.json` ni `app/README.md`.
- Consultas por lote, paginar o limitar los hechos, persistirlos. Rotar el secreto, mTLS o tokens por pedido. Limitar los bytes de la respuesta de app. Chequeo de salud de app al arrancar. Escuchar fuera de `127.0.0.1`. Un modo demo con fichas ficticias en `npm start`. Un largo mínimo para el secreto (Q2). Una variable de entorno para el tiempo máximo.
