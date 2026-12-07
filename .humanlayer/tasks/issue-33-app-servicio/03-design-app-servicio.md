# Diseño · servicio app propio y front como proxy (#33)

Objetivo: tres procesos. **app** tiene el circuito, su estado, las rutas `/api/*` y los endpoints internos de #32. **api-permisos** (el de #32, sin cambios) lee de app. **front** sirve la interfaz y reenvía `/api/*` a app y `/pedidos/*` a permisos en el mismo origen. El navegador no cambia: mismas rutas, mismas respuestas.

## Formas consideradas

| | Forma A (elegida) | Forma B (descartada) |
|---|---|---|
| Proxy del front | `node:http.request` con `path: req.url` crudo; las copias de `X-User` salen de `req.rawHeaders`; el cuerpo va por `pipe` en los dos sentidos | `fetch`: normaliza `..` y `%2e` de la ruta, junta cabeceras repetidas (un `X-User` doble llegaría como uno solo) y obliga a rearmar el cuerpo binario |
| Endpoints internos | Los atiende el mismo `http.ts` de app, antes que `/api/*`; leen con `circuito.ficha`/`circuito.detalle`, que corren en `enSerie` | Un segundo servidor en otro puerto: otro proceso que coordinar y otro puerto que configurar, para el mismo estado |
| Hechos de permisos | `fuenteHechosHttp({ url, secreto })` del contrato inyectada en el circuito como `FuenteHechos<HechoPermisos>` | Que permisos empuje los hechos a app: otro endpoint y otro contrato, cuando #32 ya trae el cliente de lectura |
| Tests de app que miran `/pedidos/*` | Levantan un `api-permisos` real como proceso hijo apuntado al app del test | Un permisos falso dentro de app: repite las reglas de `camposVisibles` en un test, o importa `api-permisos/` desde app y arma un ciclo |

A gana porque cada estado tiene un solo dueño: el circuito es de app, los hechos de acceso son de `RegistroAccesos` en permisos, y el front no tiene estado ni reglas. Quien llama sabe menos: el front no conoce ninguna ruta salvo los dos prefijos.

## Decisiones

- **D1 · El circuito pasa entero a `app/src/servidor/`.** `circuito.ts`, `demo.ts`, `ficha.ts` y `reloj.ts` se mueven del front con sus imports corregidos (`../contrato/index.ts`, `../intake/…`). Cambios en `crearCircuito`:
  - `OpcionesCircuito` suma `permisos: FuenteHechos<HechoPermisos>` (obligatorio) y pierde `avisar`.
  - Se borra `RegistroAccesos`: Auditoría y Métricas reciben `{ intake: store, gestor, permisos: o.permisos }`.
  - `Circuito.permisos: Dependencias` se reemplaza por `ficha(id): Promise<FichaEstado | undefined>` y `detalle(id): Promise<DetallePedido | undefined>`, las dos dentro de `enSerie`. El resto de la interfaz (`recibir`, `tablero`, `adjunto`, `entrega`, `misPedidos`…) no cambia, y sigue decidiendo con `camposVisibles` y `rolSobre` (sin cambio de comportamiento hasta el issue de autorización por lote).
- **D2 · `app/src/servidor/http.ts` atiende `/api/*` y `/interno/*`.** Las rutas `/api/*` son las de `front/src/servidor/http.ts` hoy, con las mismas respuestas byte a byte. Nuevas:
  - `GET /interno/pedidos/{id}/ficha` → `200 {"clase":"ok","ficha":…}` o `200 {"clase":"no_existe"}`.
  - `GET /interno/pedidos/{id}/detalle` → `200 {"clase":"ok","detalle":…}` o `200 {"clase":"no_existe"}`.
  - Antes de leer nada: `verificarFirma(req.headers[CABECERA_FIRMA], secreto, 'GET', req.url)` sobre `req.url` crudo (con query). Firma inválida, otro método, `{id}` que no decodifica o ruta interna desconocida → el mismo `404 {"error":"no encontrado"}` de siempre. `/interno/*` no mira `X-User`.
  - Una ruta que no es `/api/*` ni `/interno/*` da el 404 único. app no sirve estáticos ni `/pedidos/*`.
  - Avisos fijos: `app: error inesperado` (reemplaza a `front: error inesperado`).
- **D3 · Orden.** Lo que cambia el estado, y toda lectura que no puede ver un estado a medias (también `ficha` y `detalle` para permisos), pasa por una sola cadena `enSerie`. Regla: dentro de `enSerie` solo hay trabajo local. Ninguna operación tiene tomada la cola mientras espera una llamada HTTP a otro servicio: toma la cola, hace lo local, la suelta y después llama afuera. Así `/interno/pedidos/{id}/ficha|detalle` se atienden aunque haya una operación esperando a permisos, y cuando permisos le pida fichas a app en medio de una llamada (#34) no hay bloqueo mutuo. Reemplaza a la versión anterior de esta decisión, que ponía todo en `enSerie`, también la lectura de `/interno/permisos/hechos`, porque ese endpoint no vuelve a llamar a app.
  - Auditoría y Métricas leen los hechos de permisos de un espejo local (`servidor/espejo-permisos.ts`). `/api/auditoria` y `/api/metricas` primero miran que el usuario sea admin (así nadie más dispara una llamada a permisos), después `espejo.actualizar()` lee lo nuevo con `fuenteHechosHttp` fuera de la cola, y recién entonces, en `enSerie`, sincronizan y responden. `actualizar` va envuelto en `unaALaVez`: las llamadas concurrentes comparten una lectura y ningún hecho se copia dos veces. `espejo.fuente` (la `FuenteHechos<HechoPermisos>` que reciben los módulos) lee solo lo copiado, con la misma semántica de cursor que `RegistroAccesos`.
  - Lo prueban `test/servidor/cola.test.ts` (una API de permisos falsa que, antes de dar sus hechos, pide la ficha de P-0001 a app: auditoría, métricas y la ficha responden muy por debajo de `TIEMPO_MAXIMO_MS`) y una regla estática en `test/servidor/reglas.test.ts` (dentro de `enSerie(` en `circuito.ts` no aparecen el espejo, `fetch`, `llamarInterno` ni `o.permisos`).
- **D4 · Falla de permisos.** Si permisos no responde, `fuenteHechosHttp` lanza dentro de `espejo.actualizar()` y `/api/auditoria` y `/api/metricas` dan el `500 {"error":"error interno"}` con `app: error inesperado`. Si permisos se reinicia y app no, el cursor del espejo queda viejo (`cursor_invalido`, `actualizar` lanza) y esas dos rutas dan 500 hasta reiniciar app. Por eso el comando de arranque (D7) baja los tres si cae uno. El resto de `/api/*` no depende de permisos.
- **D5 · El front es solo interfaz y proxy.** `front/src/servidor/` queda con `main.ts`, `entorno.ts`, `http.ts`, `proxy.ts` y `estaticos.ts`. Se borran `circuito.ts`, `demo.ts`, `ficha.ts` y `reloj.ts`. Ruteo por la ruta cruda antes de `?`:
  - empieza con `/api/` → app; empieza con `/pedidos/` → permisos;
  - `GET /` y `GET /assets/*` → estáticos, como hoy;
  - lo demás → `404 {"error":"no encontrado"}` del front.
  
  El proxy reenvía método, `req.url` crudo (ruta y query), cada copia de `X-User` tal como llegó (de `req.rawHeaders`), `content-type`, `content-length` y el cuerpo por `pipe`. Devuelve status, cabeceras (todas salvo las de salto: `connection`, `keep-alive`, `transfer-encoding`) y cuerpo por `pipe`, binarios incluidos. Si el servicio no acepta la conexión o no manda cabeceras en `TIEMPO_PROXY_MS` (15 s, inyectable en tests): `502 {"error":"servicio no disponible"}` con `content-type: application/json; charset=utf-8` y `cache-control: no-store`, y una línea fija en stderr, `front: app no responde` o `front: permisos no responde`. Si se corta a mitad del cuerpo, se corta la respuesta (`destroy`). El front no importa nada de `app/`, `api-permisos/` ni del Intake; un test lo verifica sobre `front/src/` (incluido `levantar.ts`).
- **D6 · Variables de entorno, todas con valores por defecto en `127.0.0.1` salvo el secreto.**

  | Proceso | Variable | Por defecto |
  |---|---|---|
  | app | `PUERTO` | `8023` |
  | app | `URL_PERMISOS` | `http://127.0.0.1:8022` |
  | app | `SECRETO_SERVICIOS` | ninguno: sin él termina con código 1 |
  | api-permisos | `PUERTO`, `URL_APP`, `SECRETO_SERVICIOS` | los de #32, sin cambios |
  | front | `PUERTO` | `8024` |
  | front | `URL_APP` | `http://127.0.0.1:8023` |
  | front | `URL_PERMISOS` | `http://127.0.0.1:8022` |

  Las URL se validan como en `api-permisos/src/entorno.ts`: origen sin credenciales, path, query ni fragmento; `http://` solo hacia `127.0.0.1`, `[::1]` o `localhost`. Mensajes fijos sin el valor recibido: `app: PUERTO inválido`, `app: URL_PERMISOS inválida`, `app: falta SECRETO_SERVICIOS`, `app: SECRETO_SERVICIOS inválido`, `app: no se pudo escuchar en el puerto <n>`, `front: PUERTO inválido`, `front: URL_APP inválida`, `front: URL_PERMISOS inválida`. Los tres escuchan solo en `127.0.0.1`. El front nunca recibe el secreto.
- **D7 · Un comando levanta los tres: `cd front && npm start`.** `npm start` compila la interfaz y corre `node src/levantar.ts`, que lanza los tres `main.ts` como procesos hijos (no los importa). Variables: `PUERTO` (front, 8024), `PUERTO_APP` (8023), `PUERTO_PERMISOS` (8022), `URL_APP` y `URL_PERMISOS` (por defecto `http://127.0.0.1:` y el puerto de cada servicio; se pasan a los hijos que las usan) y `SECRETO_SERVICIOS`; si falta el secreto, genera uno al azar por arranque (`randomBytes(32)` en hex) y nunca lo imprime. Arranca app y permisos, espera la línea de arranque de cada uno y recién ahí arranca el front, así que cuando el front responde `/` los otros dos ya escuchan. stdout: las tres líneas de arranque de los hijos. stderr: lo que escriban los hijos. Si un hijo termina, mata a los otros y sale con código 1 y `levantar: terminó <servicio>`. Con SIGINT o SIGTERM mata a los tres y sale. `npm run servidor` levanta solo el front.
- **D8 · `recibir` de Gmail.** El Intake de app vive en `:memory:` y `app` no acepta una ruta de base: ningún proceso puede abrir la base de app. `npm run recibir` sigue siendo un proceso aparte con su propia base (`--base`), que app nunca abre. Así no hay dos procesos escribiendo la misma base, sin lock entre procesos. Cuando app tenga base persistente, el bucle de `recibir` corre dentro del proceso de app (un solo escritor), no al lado. Se documenta en `app/src/intake/README.md`, `app/README.md` y `docs/decisiones.md`.
- **D9 · Tests.** Los de `front/test` que levantan el circuito en el proceso pasan a `app/test/servidor/` (lógica y rutas `/api/*`, endpoints internos, logs y arranque de `app/src/servidor/main.ts`). Su ayuda levanta app en el proceso y, solo en los tests que miran `/pedidos/*` o los hechos de permisos, un `api-permisos` real como proceso hijo (`node ../api-permisos/src/main.ts`) con el mismo secreto. app no importa nada de `api-permisos/`. En `front/test` quedan el proxy (contra servidores falsos que registran lo que reciben), los estáticos, el arranque del front y de `levantar.ts`, el test de imports, el de paquete y el de docs, y una vuelta corta con los tres procesos reales. El E2E de Playwright corre `node src/levantar.ts` por proyecto con puertos propios y pasa el recorrido del README.
- **D10 · Docs.** README raíz («Piezas» con una fila para el servicio app y otra para el front, «Cómo levantarlo», estructura), `app/README.md`, `front/README.md`, `docs/issue-workflow.md` (perfil), `docs/decisiones.md` (la API de permisos ya no va embebida; el front es proxy; D8) y el diagrama (tres servicios, sin colas ni «tomar», con Despacho). D3 y D7 de #24 quedan marcadas como reemplazadas por este issue.
- **D11 · Límite conocido: la fila de `enSerie`.** Las operaciones locales del circuito corren de a una (lo pide el issue: una lectura no ve un estado a medias), también la ficha y el detalle de la API de permisos, que espera 2 s por llamada (`TIEMPO_MAXIMO_MS`, del contrato, que este issue no cambia). Con carga muy alta (200 recargas de la demo, 200 de auditoría y 200 de estado a la vez) una ficha puede esperar más que eso: permisos contesta el 404 de siempre y escribe `api-permisos: app tardó de más`. Con unos 40 pedidos simultáneos no pasa. Se documenta en `app/README.md`; no se cambia código.

## Fuera de alcance

Autorización por lote (saca `camposVisibles` de app), persistencia, reconexión automática de cursores tras reiniciar permisos y cambios en `api-permisos/`.
