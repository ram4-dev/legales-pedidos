---
task: issue-34-permisos-unica-decide
type: spec-funcional
precedencia: 03-design-discussion-permisos-unica-decide.md > 02-research-permisos-unica-decide.md > ticket.md
---

# Spec funcional · API de permisos, única que decide

Lo que observan: quien usa la interfaz (tablero de Legales, «mis pedidos», descarga de adjuntos y de la entrega), el admin en Auditoría y Métricas, el servicio app cuando le pregunta a la API de permisos, quien llama a la API de permisos por HTTP y quien verifica el repo. La UI no cambia (03 «What we're not doing»), así que no hay anchos de pantalla nuevos: el E2E de Playwright existente fija los de siempre. Firmas, archivos, algoritmo y la tabla CA → test están en `05-spec-tecnica-permisos-unica-decide.md`.

Nombres que se usan abajo:
- **permisos**: el servidor HTTP de `api-permisos/`. **app**: el de `app/src/servidor/`.
- **el 404**: la respuesta única de denegación de permisos: status `404`, cuerpo `{"error":"no encontrado"}` y headers `content-type: application/json; charset=utf-8`, `content-length: 25`, `cache-control: no-store`, más los de `node:http`. «Igual al 404» es: mismo status, mismo cuerpo byte a byte y los mismos headers con sus valores salvo `date`, comparado contra `beto` en `GET /pedidos/P-9999/estado`.
- **el 404 de app**: `404 {"error":"no encontrado"}` de `app/src/servidor/http.ts` (`noEncontrado`).
- **ficha**: `FichaEstado` del contrato (`id`, `estado`, `responsable`, `falta`, `solicitantes`). Nunca lleva asunto, cuerpo, campos ni adjuntos.
- **decisión**: `{id, rol, campos}`: lo único que permisos devuelve por cada pedido visible.
- **consulta por lote**: `POST /interno/permisos/visibles`. **consulta puntual**: `POST /interno/permisos/acceso` (`acceso: 'adjunto' | 'entrega'`).
- **firma v1**: la de #32 (`v1\n<MÉTODO>\n<ruta con query>\n<t>`), solo para los `GET` internos. **firma v2**: la nueva, que suma el SHA-256 del cuerpo (`v2\n<MÉTODO>\n<ruta>\n<t>\n<sha256 hex del cuerpo>`), solo para los `POST` nuevos. Las dos usan el header `x-firma-servicio: t=<unix s>,f=<hex>`, HMAC-SHA-256 con el secreto `SECRETO_SERVICIOS`, ventana de ±60 s y verificación en tiempo constante.
- **el tope**: `TOPE_CONSULTA = 1048576` bytes (1 MiB) de cuerpo.
- **hecho de acceso**: `{id, origen:'permisos', en, pedidoId, usuario, accion:'acceso_permitido'|'acceso_denegado'}`. **hecho `listado`**: `{id, origen:'permisos', en, usuario, accion:'listado', cantidad}`, sin `pedidoId`.
- **identidades**: las 11 ficticias de `USUARIOS` (`laura`, `ana`, `sofia`, `martin`, `diego` solicitantes; `carla`, `pablo`, `julia`, `tomas` de Legales; `beto` empleado; `irene` admin). Correos solo `@empresa.test`.
- **permisos real**: el proceso `node api-permisos/src/main.ts` que lanza `levantarConPermisos()` en los tests de app.

Los CA llevan el prefijo `CA-U` (libre en el repo: ya se usan `C, F, G, H, I, N, P, S, T`).

## Criterios de aceptación

### Reglas en el contrato (`app/src/contrato/permisos.ts`)

**CA-U1 · La entrega es una regla del contrato.**
Dado `puedeAcceder('entrega', u, f)`, cuando se evalúa, entonces da `'permitido'` solo si `u` es solicitante de `f` (su email, en minúsculas, está en `f.solicitantes`) y `f.estado === 'completado'`. Da `'denegado'`: al mismo solicitante con cada uno de los otros siete estados; a un otro empleado (`beto`); al admin (`irene`) aunque su email esté entre los solicitantes de un pedido completado; a la persona de Legales responsable (`pablo` en `FICHAS.completado`) y a otra de Legales (`carla`); y con `u` `undefined`. La regla vive junto a `QUE_VE`, `rolSobre` y `camposVisibles`.

**CA-U2 · El adjunto se decide con la misma tabla que hoy.**
Dado `puedeAcceder('adjunto', u, f)`, cuando se evalúa para cada ficha de `FICHAS` y cada identidad, entonces da `'permitido'` exactamente cuando `camposVisibles(u, f)` incluye `'adjuntos'` (solo la persona de Legales responsable actual), y `'denegado'` con `u` `undefined`.

**CA-U3 · Qué ve cada uno de un lote.**
Dado `decidirVisibles(u, fichas)`, cuando se evalúa con las 8 fichas de `FICHAS` para cada identidad, entonces devuelve, en el orden recibido, una decisión `{id, rol, campos}` por cada ficha con `camposVisibles(u, f)` no vacío, con `rol === rolSobre(u, f)` y `campos` igual a `camposVisibles(u, f)`; nunca una decisión con rol `otro_empleado` ni con `campos` vacío. Con `u` `undefined` o `fichas` vacío devuelve `[]`. Para `irene` y `beto` sobre `FICHAS` devuelve `[]`.

### Contrato de las consultas (`app/src/contrato/servicios.ts`)

**CA-U4 · Rutas, tope y tipos como código.**
Dado el contrato, cuando se importa desde `app/src/contrato/index.ts`, entonces exporta `RUTA_VISIBLES = '/interno/permisos/visibles'`, `RUTA_ACCESO = '/interno/permisos/acceso'`, `TOPE_CONSULTA = 1048576`, `AVISO_DECISOR = 'app: permisos no decidió, se niega'`, y desde `permisos.ts` `ACCESOS = ['adjunto', 'entrega']` y `RESULTADOS_ACCESO = ['permitido', 'denegado']`. Consulta, respuesta, acceso, resultado, rol y campos son uniones de tipos (`ConsultaVisibles`, `ConsultaAcceso`, `RespuestaVisibles`, `RespuestaAcceso`, `Acceso`, `ResultadoAcceso`, `RolSobrePedido`, `CampoVisible`, `DecisionVisible`), sin `any` ni `boolean`. `CA-C4` y `CA-C5` siguen pasando sin cambios.

**CA-U5 · Validador de ida (lo usa permisos).**
Dado un JSON ya parseado, cuando se valida con `consultaVisibles` o `consultaAcceso`, entonces:
- una consulta válida da un objeto nuevo con solo las claves conocidas (`usuario`, `fichas` / `acceso`, `usuario`, `ficha`) y cada ficha con solo sus cinco claves: una clave de más (por ejemplo `contenido: 'contenido-trampa-5e1b'`, en la consulta o en una ficha) no aparece en el resultado;
- `usuario` puede ser texto (aunque no sea una identidad conocida) o `null`;
- da `undefined` si: no es un objeto; `usuario` falta o no es texto ni `null`; `fichas` no es una lista; una ficha no cumple el mismo criterio que `respuestaFicha` (estado fuera de `ESTADOS_PEDIDO`, `responsable` que no es texto ni `null`, `falta` con un nombre fuera de `NOMBRES_CAMPO`, `solicitantes` que no es lista de textos, `id` que no es texto); dos fichas tienen el mismo `id`; falta `ficha`; `acceso` no es `adjunto` ni `entrega`. Una sola ficha inválida invalida la consulta entera. Nunca devuelve una consulta a medias.

**CA-U6 · Validadores de vuelta (los usa app).**
Dado lo que respondió permisos y las fichas preguntadas, cuando se valida, entonces:
- `respuestaVisibles` acepta `{"clase":"ok","visibles":[…]}` donde cada decisión tiene **exactamente** las claves `id`, `rol`, `campos`; `id` está entre los de las fichas preguntadas y no se repite; `rol` está en `ROLES_SOBRE_PEDIDO`; `campos` no está vacío, no repite y cada uno está en `CAMPOS_VISIBLES`; devuelve un objeto nuevo. Da `undefined` con `clase` distinta de `ok`, una clave de más junto a `clase` y `visibles`, `visibles` que no es lista, una decisión con una clave de más (por ejemplo `estado` o `solicitantes`) o de menos, un `id` no preguntado o repetido, un rol o un campo desconocido, `campos` vacío o repetido. No compara contra `QUE_VE`.
- `respuestaAcceso` acepta exactamente `{"clase":"permitido"}` o `{"clase":"denegado"}`; cualquier otra cosa, también con una clave de más, da `undefined`.

**CA-U7 · Firma v2 con cuerpo.**
Dado `firmarConCuerpo(secreto, metodo, ruta, cuerpo, t)`, cuando firma, entonces da `t=<t>,f=<hex>` donde `<hex>` es igual al HMAC-SHA-256 (con `createHmac` de referencia) de `v2\n<metodo>\n<ruta>\n<t>\n<sha256 hex en minúsculas de los bytes del cuerpo>`, y con secreto vacío rechaza. Dado `verificarFirmaConCuerpo(valor, secreto, metodo, ruta, cuerpo, ahora)`, cuando verifica, entonces da `'valida'` solo con el formato exacto, el mismo método, la misma ruta, los mismos bytes de cuerpo, el mismo secreto y `|ahora − t| ≤ 60`; y da `'invalida'` sin rechazar con: cuerpo alterado en un byte, cuerpo de otra consulta (otro pedido) firmado bien, método cambiado (`GET`, `PUT`), ruta cambiada (la otra ruta nueva, con `?x=1`, con barra final), `t` a 61 s hacia atrás o adelante, otro secreto, valor que no es texto o con formato inválido, una firma v1 de la misma ruta y método, y secreto vacío. Una firma v2 presentada a `verificarFirma` (v1) también da `'invalida'`. Usa `crypto.subtle.verify`. `firmarPedido` y `verificarFirma` no cambian: `CA-H25` y `CA-H26` pasan sin tocarlos.

**CA-U8 · La llamada interna con cuerpo.**
Dado `llamarInterno(d, ruta, cuerpo)` con `cuerpo` definido, cuando llama a un servidor `node:http` real, entonces hace `POST <url><ruta>` con `content-type: application/json`, el cuerpo `JSON.stringify(cuerpo)` en UTF-8 (un cuerpo con «ñ» y «é» llega con los mismos bytes) y un header `x-firma-servicio` que el servidor verifica como `'valida'` con `verificarFirmaConCuerpo(…, 'POST', req.url, bytesRecibidos)`, sin el secreto en headers ni URL; y clasifica las fallas igual que el `GET` (`sin_respuesta`, `tiempo_agotado`, `rechazado`, `fuera_de_contrato`), nunca rechaza y no sigue redirecciones. Sin `cuerpo`, hace el `GET` firmado v1 de siempre (`CA-H6`, `CA-H7`, `CA-H27` sin cambios).

**CA-U9 · El decisor de app niega ante cualquier falla.**
Dado `decisorHttp({url, secreto}, avisar)`, cuando app pregunta, entonces:
- `visibles(usuario, fichas)` hace `POST /interno/permisos/visibles` con cuerpo `{"usuario":…,"fichas":[…]}` y devuelve las decisiones validadas por `respuestaVisibles`;
- `acceso(acceso, usuario, ficha)` hace `POST /interno/permisos/acceso` con `{"acceso":…,"usuario":…,"ficha":…}` y devuelve `'permitido'` o `'denegado'`;
- ante cada falla (`sin_respuesta`, `tiempo_agotado`, `rechazado`, `fuera_de_contrato`) y ante cada respuesta que el validador rechaza, `visibles` devuelve `[]` y `acceso` devuelve `'denegado'`, sin rechazar, y `avisar` recibe una sola línea exactamente igual a `AVISO_DECISOR`, que no contiene la URL, el secreto, la firma, IDs ni correos.

**CA-U10 · El hecho `listado` en el contrato.**
Dado `lecturaHechosPermisos`, cuando valida hechos, entonces acepta un `listado` con exactamente las seis claves `accion, cantidad, en, id, origen, usuario` (`cantidad` entero seguro ≥ 0, `usuario` texto o `null`) junto a los hechos de acceso de siempre; y rechaza la lectura entera si un `listado` trae `pedidoId`, no trae `cantidad`, tiene `cantidad` negativa, decimal o de texto, o tiene una séptima clave. Un hecho de acceso sin `pedidoId` o con `cantidad` también se rechaza. `CA-H5` pasa sin cambios.

### API de permisos (`api-permisos/`)

**CA-U11 · La consulta por lote y la puntual.**
Dado permisos con `interno` configurado, cuando recibe `POST /interno/permisos/visibles` con firma v2 válida y una consulta válida, entonces responde `200` con headers `content-type: application/json; charset=utf-8`, `content-length` correcto y `cache-control: no-store`, y cuerpo `{"clase":"ok","visibles":[…]}` con las decisiones de `decidirVisibles` en el orden recibido (por ejemplo, `carla` con `FICHAS.en_plantilla` y `FICHAS.en_redaccion`: `[{"id":"P-0004","rol":"legales_responsable","campos":["estado","responsable","falta","contenido","adjuntos"]},{"id":"P-0005","rol":"legales_otro","campos":["estado","responsable","falta"]}]`). Cuando recibe `POST /interno/permisos/acceso`, responde `200 {"clase":"permitido"}` o `200 {"clase":"denegado"}` según `puedeAcceder` (por ejemplo `ana` + `entrega` + `FICHAS.completado` → permitido; `pablo` + `entrega` + la misma ficha → denegado; `carla` + `adjunto` + `FICHAS.en_plantilla` → permitido).

**CA-U12 · Sin firma v2 válida, el 404 de siempre.**
Dado permisos, cuando a una ruta nueva le llega: sin firma; firma vacía o mal formada; firma v1 válida para esa ruta y método; firma v2 de otro secreto; vencida (61 s) o del futuro; cuerpo alterado después de firmar; firma v2 válida de otro cuerpo (la consulta de otro pedido); firma de la otra ruta nueva; método `GET`, `PUT` o `DELETE`; la ruta con `?x=1` o con barra final; o permisos sin `interno` en `Dependencias`, entonces responde igual al 404, no deja ningún hecho y no avisa nada. Lo mismo para una ruta casi igual (`/interno/permisos/visible`).

**CA-U13 · Cuerpo inválido o grande: igual que denegar.**
Dado permisos, cuando recibe en una ruta nueva:
- un cuerpo de `TOPE_CONSULTA + 1` bytes (firmado bien o no), entonces responde igual al 404, sin hecho, y la respuesta llega completa (la conexión no se corta a mitad);
- una consulta válida rellenada con espacios hasta exactamente `TOPE_CONSULTA` bytes y firmada, entonces responde `200`;
- un JSON inválido firmado bien, o una consulta firmada bien que no cumple CA-U5 (ficha inválida, `id` repetido, `acceso` desconocido, `usuario` numérico), entonces responde igual al 404, sin hecho, y avisa una sola línea fija `api-permisos: consulta interna fuera de contrato`, sin el cuerpo, IDs ni correos.
En ningún caso la respuesta es una lista con pedidos ni `permitido`.

**CA-U14 · Permisos devuelve solo decisiones.**
Dadas fichas con valores trampa (solicitantes `trampa-7c2e@empresa.test`, responsable `responsable-trampa-7c2e`, una clave extra `contenido: 'contenido-trampa-7c2e'` en cada ficha), cuando se consultan por lote y puntualmente con cada identidad, entonces cada elemento de `visibles` tiene exactamente las claves `id`, `rol`, `campos`, la respuesta puntual tiene exactamente la clave `clase`, y ningún cuerpo de respuesta contiene `@`, `trampa`, ni los valores de `estado` o `falta` de las fichas recibidas.

**CA-U15 · Usuario desconocido o sin usuario.**
Dado permisos, cuando la consulta por lote trae `usuario: null` o `usuario: 'zoe'` (desconocido), entonces responde `200 {"clase":"ok","visibles":[]}`, con el mismo cuerpo byte a byte y los mismos headers salvo `date` que la respuesta para `irene` con las mismas fichas; y registra un `listado` con `usuario: null` y `cantidad: 0` (nunca el texto `zoe`). En la consulta puntual responde `{"clase":"denegado"}` y registra `acceso_denegado` con `usuario: null`.

**CA-U16 · Un hecho por consulta.**
Dado permisos, cuando responde una consulta por lote, entonces registra exactamente **un** hecho `listado` (no uno por ficha) con `usuario` (la identidad resuelta o `null`), `en` del reloj y `cantidad` = decisiones devueltas: 3 fichas visibles de 5 → un hecho con `cantidad: 3`; lote vacío → un hecho con `cantidad: 0`. Cuando responde una consulta puntual, registra exactamente un hecho de acceso con `pedidoId = ficha.id` y `acceso_permitido` o `acceso_denegado`. Los dos aparecen en `GET /interno/permisos/hechos` (firma v1) con su cursor. Si el registro falla, responde igual al 404 aunque la decisión fuera permitir, y avisa `api-permisos: falló el registro de auditoría`.

**CA-U17 · Sin llamadas de vuelta.**
Dado permisos con una lectura de fichas y una de contenido que cuentan sus llamadas, cuando atiende cualquier cantidad de consultas por lote y puntuales (válidas o no), entonces no llama a `ficha` ni a `detalle`: las dos cuentas quedan en 0.

**CA-U18 · Lo de #32 no cambia.**
Dado permisos, cuando recibe `GET /pedidos/{id}`, `GET /pedidos/{id}/estado` o `GET /interno/permisos/hechos` firmado v1, entonces responde igual que antes: todos los tests existentes de `api-permisos/test/` pasan sin cambiar lo que esperan, y `GET /interno/permisos/hechos` con firma v2 da el 404.

### Uso en app

**CA-U19 · Tablero con la API de permisos real.**
Dado app con permisos real, cuando una persona de Legales abre el tablero, entonces recibe lo mismo que hoy: `incompletos` (pedidos del Intake incompletos sin Gestor) y `mios` (los del Gestor con ella como responsable), cada fila con exactamente `id, tipo, estado, responsable, falta`; el pedido que tomó `carla` está en los `mios` de `carla` y no en los de `pablo` (Legales no responsable), y los incompletos los ven las cuatro personas de Legales. `laura`, `beto` e `irene` reciben el 404 de app y esa carga no deja `listado`. Cada carga de Legales hace una sola consulta por lote y deja un solo `listado`, también con el tablero vacío.

**CA-U20 · «Mis pedidos» con la API de permisos real.**
Dado app con permisos real y pedidos de `laura` y de `diego`, cuando cada identidad pide `GET /api/mis-pedidos`, entonces `laura` recibe solo sus IDs ordenados, `diego` solo los suyos, y `beto` (otro empleado), `irene` (admin), `carla` y `pablo` (Legales) reciben `[]`. Cada carga hace una sola consulta por lote con todas las fichas y deja un solo `listado`.

**CA-U21 · Adjunto con la API de permisos real.**
Dado app con permisos real y un pedido con un adjunto que tomó una persona de Legales, cuando cada identidad pide `GET /api/adjuntos/{id}/0`, entonces solo esa persona recibe `200` con los bytes, `content-type: application/octet-stream` y `content-disposition: attachment; filename="<nombre>"`; las otras tres de Legales (no responsables), `laura` (la solicitante), `beto`, `irene` y sin identidad reciben el 404 de app. El índice inexistente da el 404 de app también al responsable. Cada consulta con identidad sobre un pedido existente deja un hecho `acceso_permitido` o `acceso_denegado` con ese `pedidoId`; un pedido inexistente (`P-9999`) da el 404 de app sin preguntar a permisos ni dejar hecho.

**CA-U22 · Entrega con la API de permisos real.**
Dado app con permisos real y el flujo básico de `laura` (subido, listo y completado por `carla`), cuando se pide `GET /api/entregas/{id}`, entonces antes de completar `laura` recibe el 404 de app (pedido incompleto o listo, no entregado), y después recibe `200` con la versión vigente como adjunto (`filename="<id>-v1"`); `carla` (Legales responsable), `pablo`, `beto`, `irene` y sin identidad reciben el 404 de app. Cada consulta con identidad sobre un pedido existente deja su hecho de acceso con ese `pedidoId`.

**CA-U23 · Permisos caído: nunca se muestra de más.**
Dado app con datos cargados (incompletos, un pedido tomado con adjunto, uno completado) y permisos real que después se termina, cuando se piden las cuatro pantallas, entonces el tablero de `carla` responde `200 {"incompletos":[],"mios":[]}`, `GET /api/mis-pedidos` de `laura` responde `200 []`, el adjunto al responsable y la entrega a `laura` responden el 404 de app; las rutas que no dependen de permisos (por ejemplo `GET /api/usuarios` y `POST /api/simulador/mensajes`) siguen respondiendo; y por cada consulta negada el decisor avisa exactamente `AVISO_DECISOR`.

**CA-U24 · Permisos fuera de contrato: nunca se muestra de más.**
Dado app con los mismos datos y una API de permisos falsa que responde `200` con decisiones con una clave de más (`estado`) o con un `id` no preguntado, `200` con `{"clase":"permitido","extra":1}`, `200` con un cuerpo que no es JSON, o `500`, cuando se piden las cuatro pantallas, entonces el resultado es el de CA-U23 (vacíos con `200` y 404 de app) para cada modo.

**CA-U25 · El `listado` en `/api/auditoria`.**
Dado app con permisos real, después de que `carla` abre el tablero y `laura` abre «mis pedidos», cuando `irene` pide `GET /api/auditoria`, entonces hay exactamente dos entradas con `accion: 'listado'`, cada una con exactamente las claves `id, origen, en, quien, accion, cantidad`, `origen: 'permisos'`, `quien` `{clase:'usuario', id:'carla'}` y `{clase:'usuario', id:'laura'}`, y `cantidad` entero ≥ 0; su texto no contiene ningún ID de pedido (`P-\d{4}`), correo ni campo. `GET /api/auditoria?pedidoId=<id>` no las incluye. `GET /api/metricas` mantiene sus claves y `accesosDenegados` no cuenta los `listado`.

**CA-U26 · Auditoría, Métricas y la lectura procesan el hecho nuevo.**
Dados hechos de permisos con `listado`, cuando sincronizan los módulos, entonces: `leerNuevos` acepta `accion: 'listado'`; Auditoría arma una entrada `{id, origen:'permisos', en, quien, accion:'listado', cantidad}` sin `pedidoId` (usuario `null` → `quien: {clase:'sin_identificar'}`), que el filtro por pedido excluye; Métricas lo marca como visto (releer no cambia nada) y no lo suma a permitidos ni denegados: con los hechos de `CA-N18` más tres `listado`, `accesosDenegados` sigue en 2 de 8.

**CA-U27 · app no tiene tomada la cola mientras espera a permisos.**
Dada una API de permisos falsa que, antes de responder una consulta por lote o puntual, le pide a app la ficha de un pedido por `/interno/pedidos/{id}/ficha`, cuando se piden el tablero, «mis pedidos», un adjunto y una entrega, entonces cada una responde y cada ficha pedida sale en menos de `TIEMPO_MAXIMO_MS / 2`. En `circuito.ts`, ningún tramo `enSerie(…)` contiene `decisor`, `fetch(`, `llamarInterno(`, `actualizar(`, `o.permisos` ni `espejo`, y siguen siendo 15 o más.

**CA-U28 · app no importa las reglas.**
Dado `app/src` salvo `app/src/contrato/`, cuando se buscan, entonces no aparecen `camposVisibles`, `rolSobre`, `QUE_VE`, `decidirVisibles` ni `puedeAcceder` como palabra.

**CA-U29 · El decisor es obligatorio.**
Dado `iniciar` (`OpcionesServidor`) y `crearCircuito` (`OpcionesCircuito`), cuando se los llama sin `decisor`, entonces no compila; y `app/src/servidor/main.ts` arma el decisor con `decisorHttp` sobre el mismo destino (`URL_PERMISOS`, `SECRETO_SERVICIOS`) que `fuenteHechosHttp`.

**CA-U30 · Mismo comportamiento visible que hoy.**
Dado el repo después del cambio, cuando se corre la verificación del perfil, entonces los tests de tablero (`legales.test.ts`), solicitante (`solicitante.test.ts`), adjuntos (`adjuntos.test.ts`), entrega (`entrega.test.ts`), privacidad (`privacidad.test.ts`), `transversales.test.ts`, `circuito.test.ts` y `fusion.test.ts` pasan sin cambiar lo que esperan, salvo la lista de claves permitidas de las entradas de auditoría de `privacidad.test.ts`, que suma `cantidad`. El E2E de Playwright (`front/e2e/*.spec.ts`) y `cd app && npm run demo-intake` pasan sin cambios. Además, para la misma secuencia de mensajes y acciones, el tablero, «mis pedidos», el adjunto y la entrega de las 11 identidades dan con permisos real exactamente las mismas respuestas (status y cuerpo) que con las reglas del contrato en memoria.

**CA-U31 · El proxy del front no alcanza las consultas.**
Dado el front, cuando recibe `POST /interno/permisos/visibles` o `POST /interno/permisos/acceso` (con o sin cuerpo), entonces responde su 404 único sin llamar a app ni a permisos, sin avisos. app tampoco atiende esas rutas: `POST` a app con esas rutas da el 404 de app.

**CA-U32 · Docs al día.**
Dado el repo, cuando se leen, entonces:
- `docs/decisiones.md` dice quién decide qué (la API de permisos decide toda visibilidad por pedido; app elige candidatos, compone pantallas y controla el acceso a pantallas por rol), explica la consulta por lote, por qué app manda las fichas (B3 frente a B2, A y B1), que la entrega es una regla de `permisos.ts`, y su tabla «Controles de privacidad» ya no dice «A construir» en «Autorización por pedido en la API», «404 indistinguible para no autorizados» ni «Ver estado ≠ ver contenido»; la tabla «Qué ve cada uno» sigue con sus 4 filas (`CA-C27` y `CA-F38` sin cambios);
- `api-permisos/README.md` documenta `POST /interno/permisos/visibles` y `POST /interno/permisos/acceso` con un ejemplo de pedido y respuesta cada uno, el tope de 1 MiB, que todo error da el 404, el texto firmado v2 `v2\n<MÉTODO>\n<ruta>\n<t>\n<sha256 del cuerpo>`, que v1 es para los `GET` y v2 para los `POST` y que la versión la elige la ruta, y el hecho `listado`; las cadenas de `CA-P3` y `CA-H23` siguen;
- `app/README.md` ya no dice que el tablero, los adjuntos, la entrega y «mis pedidos» se deciden en app, y documenta `DecisorPermisos`, `decisorHttp` y `/interno/permisos/visibles`, y que sin permisos esas cuatro pantallas quedan vacías o en 404.

**CA-U33 · La consulta lleva solo fichas.**
Dado app con una API de permisos falsa que guarda los cuerpos que recibe, después de mensajes con asunto, cuerpo y adjunto trampa (`TRAMPAS` de `app/test/servidor/ayudas.ts`) y de cargar las cuatro pantallas, cuando se revisan los cuerpos, entonces cada uno es `{usuario, fichas}` o `{acceso, usuario, ficha}`, cada ficha tiene exactamente las claves `id, estado, responsable, falta, solicitantes`, y ninguno contiene los textos trampa, el nombre del adjunto ni sus bytes. Ninguna consulta sale de `127.0.0.1`.

## Casos borde cubiertos
- Permisos caído, lento, que rechaza, que responde basura, con una clave de más o con un ID no pedido (CA-U9, CA-U23, CA-U24).
- Firma ausente, mal formada, v1 en lugar de v2 y al revés, de otro secreto, vencida, del futuro, de otro cuerpo, de otro método o de otra ruta; ruta con query o barra final; permisos sin `interno` (CA-U7, CA-U12, CA-U18).
- Cuerpo justo en el tope y uno por encima; JSON inválido; consulta mal formada; fichas con `id` repetido; claves de más en la ida (CA-U5, CA-U13).
- Usuario desconocido, `null`, admin con su email entre solicitantes (CA-U1, CA-U15, CA-U20, CA-U22).
- Lote vacío; pedido inexistente; índice de adjunto inexistente; versión inexistente (CA-U16, CA-U19, CA-U21, CA-U22).
- Registro de auditoría que falla (CA-U16).
- Un cambio de estado mientras se espera a permisos: la respuesta sale de una sola foto tomada en un tramo de la cola (03 D11); la cola no queda tomada (CA-U27).

## Mapa ticket → CA

| Casilla del ticket | CA |
|---|---|
| Contrato de las consultas en `servicios.ts`, uniones, sin `any`, validadores de ida y vuelta, con tests | CA-U4, CA-U5, CA-U6, CA-U9 |
| Endpoints internos bajo `/interno/`; el proxy no los alcanza; sin firma, 404 | CA-U11, CA-U12, CA-U31 |
| Firma con cuerpo, versión nueva; los `GET` de #32 siguen; cuerpo, método, ruta y firma de otro pedido dan 404 | CA-U7, CA-U8, CA-U12, CA-U18 |
| Permisos valida ficha por ficha y con tope; inválido o grande = denegar | CA-U5, CA-U13 |
| Permisos devuelve solo decisiones | CA-U11, CA-U14 |
| Entrega como regla en `permisos.ts` con tabla completa | CA-U1 (y CA-U2, CA-U3 para el resto de las reglas) |
| Usuario desconocido o sin usuario: lista vacía de forma idéntica | CA-U15 |
| Un hecho por listado; puntuales como hoy; Auditoría y Métricas lo procesan | CA-U10, CA-U16, CA-U25, CA-U26 |
| Permisos no responde o fuera de contrato: app niega | CA-U9, CA-U23, CA-U24 |
| app no tiene tomada la cola mientras espera | CA-U27 |
| app no importa `camposVisibles`, `rolSobre` ni `QUE_VE` | CA-U28 (y CA-U29) |
| Mismo comportamiento visible; tests y E2E sin cambiar expectativas | CA-U19, CA-U20, CA-U21, CA-U22, CA-U30 |
| Docs: `decisiones.md` y `api-permisos/README.md` | CA-U32 |
| Sin llamadas de vuelta (Resultado esperado) | CA-U17 |
| `GET /pedidos/{id}` y `/estado` no cambian (Resultado esperado) | CA-U18 |
| Privacidad: solo fichas en la ida (perfil: nada de contenido fuera de app) | CA-U14, CA-U33 |

## Qué queda afuera
- Cambios de UI, del proxy del front, de `GET /pedidos/{id}` o `/estado`, y del estado del circuito.
- Un indicador nuevo en Métricas o una columna «cantidad» en la vista de Auditoría (la fila `listado` se ve con la columna Pedido vacía).
- Mover a permisos el acceso a pantallas por rol (`esDeLegales`, `esAdmin`) o la noción de «pantalla».
- Nonce o protección contra repetición dentro de los 60 s; cambiar la ventana; rotar el secreto.
- Cache de decisiones o lista guardada por persona; consultas por encima del tope (miles de pedidos): app recibe el 404 y muestra vacío, y queda documentado como límite conocido.
- Persistir los hechos de permisos (siguen en memoria).
