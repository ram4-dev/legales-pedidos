# app

`app/` es la aplicación de pedidos de Legales. Hoy tiene el contrato (`src/contrato/`: los tipos y los datos ficticios que importan todos los módulos, más el contrato con la API de permisos, que vive en el paquete neutro [`contrato/`](../contrato/README.md) de la raíz), el Triage (`src/triage/`, mock sin estado) y el Gestor de pedidos (`src/gestor/`, en memoria y con mocks sin estado para tests), el lector común de hechos (`src/lectura/`), los módulos transversales de #23 (`src/notificaciones/`, `src/auditoria/`, `src/metricas/`) y el servicio app (`src/servidor/`, #33), que los conecta en un servidor HTTP. Cada módulo nuevo va en su carpeta de `src/`.

## Comandos

```bash
cd app
npm ci
npm run typecheck
npm test
```

## Qué exporta el contrato

`src/contrato/index.ts` re-exporta todo, incluido el paquete neutro `contrato/` de la raíz (lo que app comparte con la API de permisos: estados, faltantes, `Usuario` y roles, `FichaEstado`, `HechoPermisos`, `cursor`/`numeroDeCursor`, las rutas internas, la firma y la forma de cada pregunta y respuesta):

- **Vocabulario**: canales, tipos de pedido, motivos de fusión, acciones del Intake y las rutas de cada estado.
- **Hechos**: `HechoIntake`, `HechoGestor` y `HechoPermisos`, la interfaz `FuenteHechos<H>` con `leerDesde(cursor)`, y `cursor`/`numeroDeCursor` para el formato del cursor. Los hechos nunca llevan contenido.
- **Gestor**: `decidir` (función pura de transición e idempotencia por `requestId`), `huellaDe`, `ComandoGestor`, `PedidoGestor` y la interfaz `Gestor`.
- **Lecturas para la consulta**: `LecturaEstado` y `LecturaContenido` (con `DetallePedido`, `ContenidoPedido` y `AdjuntoVisible`: el contenido que solo ve quien tomó el pedido). Las reglas de permisos (`QUE_VE`, `rolSobre`, `camposVisibles`) no están en app: viven solo en `api-permisos/src/reglas.ts`.
- **Cliente de permisos** (`cliente-permisos.ts`): `llamarInterno`, `decisorHttp`, `fuenteHechosHttp` y `leerPersonas`, que firman por dentro y niegan si permisos falla.
- **Documentos**: `RepositorioDocumentos`, `VersionDocumento` y `linkInterno`.
- **Datos ficticios**: `FICHAS` y `HECHOS_EJEMPLO`, con correos `empresa.test`. Las 11 personas (con el admin `irene`) ya no están acá: son el registro de la API de permisos (`api-permisos/src/personas.ts`), y app recibe una copia por `GET /interno/permisos/personas`.

## Triage (`src/triage/`)

Es un mock sin estado: una consulta a una tabla a partir del input, con datos ficticios fijos.

`comandosDeTriage(hecho)` traduce un hecho `derivado_a_triage` del Intake en dos comandos del Gestor: `ingresar` y `asignar_ruta`. Cualquier otro hecho da una lista vacía. Las reglas son un supuesto a validar con Legales y se cambian en `CRITERIOS_POR_TIPO`:

| Tipo | Plantilla aprobada | Cambios de la contraparte | Revisión especializada | Ruta |
|---|---|---|---|---|
| `nda` | sí | no | no | `plantilla` |
| `proveedor` | no | no | no | `redaccion` |
| `revision_documento` | no | sí | sí | `revision_especializada` |

## Despacho (`src/despacho/`)

`comandosDeDespacho(pedidos, usuarios)` es puro y sin estado; `usuarios` es la copia del registro de personas de la API de permisos. Por cada pedido del Gestor que está en una ruta sin responsable (recién derivado por el Triage o escalado), devuelve un `tomar` a nombre de la persona de Legales de esa tarea con menos pedidos activos (en ruta o listos para entregar; los completados no cuentan). Si empatan, va la primera del registro. El `requestId` es `despacho:<pedido>:<estado>`, así que repetir el despacho no asigna dos veces. Si nadie tiene esa tarea, el pedido queda sin responsable. Es un punto de partida: el dispatcher real (disponibilidad, especialidad, prioridad) lo reemplaza.

## Gestor (`src/gestor/`)

Hay dos versiones del Gestor.

**En memoria** (`memoria.ts`, la que usa el servicio app): `crearGestorEnMemoria` y `crearRepositorioEnMemoria` guardan pedidos, hechos y versiones en el proceso, aplican `decidir` (transiciones, idempotencia por `requestId`) y se pierden al reiniciar.

**Registro de pedidos** (`consulta.ts`, mock): el Gestor es quien responde por un pedido. El Intake le entrega cada pedido que crea o cambia (`procesarNuevos(tanda, entregar)`), incluidos los incompletos, y `crearRegistroMock` guarda una copia y responde `pedido(id)`, `pedidos()`, `detalle(id)` y `adjunto(id, i)`, sumando el estado del Gestor en memoria. Nadie le pregunta al Intake por un pedido.

**Mocks sin estado** (para tests): `crearGestor` y `crearRepositorioMock` siguen como mocks sin estado: responden con el input o con datos ficticios fijos, y nada se guarda entre llamadas. El Triage también es un mock sin estado.

```ts
const g = crearGestor({ ahora: () => new Date().toISOString() });
```

- `ejecutar(comando)` siempre devuelve `aplicado`, con el pedido y el hecho armados a partir del comando.
- `cola(ruta)` devuelve una lista fija de pedidos ficticios por ruta.
- `ficha(id)` devuelve la ficha de `FICHAS` con ese id, o `undefined`.
- `leerDesde(cursor)` devuelve los hechos del Gestor de `HECHOS_EJEMPLO` con `null` y una lista vacía con otro cursor.
- `crearRepositorioMock()` (`documentos.ts`) implementa `RepositorioDocumentos` sin guardar: sube la versión 1 con el input y lee datos ficticios fijos.

## Cómo se comparte el contrato

Ningún paquete hermano importa `app/`. Lo que app comparte con la API de permisos está en el paquete neutro `contrato/` de la raíz, con `"type": "module"`, que los dos importan por ruta relativa y con extensión. `front/` no importa nada: habla con el servicio app por HTTP.

```ts
import { RUTA_CAMPOS, consultaCampos } from '../../contrato/src/index.ts';
```

`npm ci` en `contrato/` alcanza para su typecheck y sus tests (`npm run typecheck`, `npm test`). Los tests de app usan la API de permisos en proceso (`test/permisos-falso.ts`: sus reglas y su registro de personas, sin HTTP); `app/src` nunca importa `api-permisos/` (lo verifica `test/modulos/independencia.test.ts`).

## Notificaciones, auditoría y métricas

Los tres módulos de #23 reciben las fuentes de hechos (`FuenteHechos`) y exponen `sincronizar()`:

```ts
import { crearNotificaciones } from './src/notificaciones/index.ts';
import { crearAuditoria } from './src/auditoria/index.ts';
import { crearMetricas } from './src/metricas/index.ts';

const notificaciones = crearNotificaciones({ intake, gestor });   // lee intake y gestor
const auditoria = crearAuditoria({ intake, gestor, permisos });   // lee los tres orígenes
const metricas = crearMetricas({ intake, gestor, permisos });     // lee los tres orígenes

await notificaciones.sincronizar();   // { clase: 'ok', nuevos }
notificaciones.bandeja();             // qué se le avisaría a quién
await auditoria.sincronizar();
auditoria.entradas({ pedidoId: 'P-0001' });
await metricas.sincronizar();
metricas.calcular();                  // los indicadores
```

- **`sincronizar()`** lee los hechos nuevos desde el cursor de cada origen, los aplica y recién entonces confirma los cursores. Leer dos veces los mismos hechos no cambia nada (un hecho se cuenta una sola vez), y dos llamadas a la vez comparten la misma lectura.
- **`cursor_invalido` y `hecho_invalido`** no confirman nada: ni los cursores ni los hechos de los otros orígenes. Una fuente que falla deja el estado como estaba.
- **`src/lectura/`** es el lector compartido: funciones puras y sin estado (`leerNuevos`, `claveDeHecho`, `compararHechos`, `unaALaVez`) que usan los tres módulos.
- **Notificaciones**: la bandeja de salida es ficticia. Las notificaciones solo se registran y no envían nada: ni correo ni chat. `redactarAviso(n)` (`src/notificaciones/mensaje.ts`) arma el texto que recibiría el solicitante (`titulo` y `mensaje`): para `faltan_datos`, un renglón por dato con la etiqueta que el Intake lee en la respuesta («Contraparte:», «Propósito:», «Objeto del servicio:», «Plazo:») y, si falta el tipo, las tres opciones. Un `faltan_datos` con `reiterado: true` es la repregunta: el solicitante contestó el pedido de datos y no completó nada, y `redactarAviso` arma «Recibimos tu respuesta, pero todavía nos falta…». La genera el circuito del servicio app, que es quien sabe que el mensaje contestaba ese pedido (el Intake no repregunta: un «gracias» en el hilo no es una respuesta). Una fusión por duplicado (`mensaje_asociado` con motivo `duplicado`) avisa a quien mandó el mensaje con el motivo `duplicado`: «Ya teníamos este pedido como P-0001. Sumamos tu mensaje ahí…», sin contenido. Las fusiones por hilo o por ID no avisan, porque la persona ya respondió en ese pedido. Para `completado`, `redactarAviso(n, adjunto)` nombra el documento que va adjunto a la respuesta («Va adjunto P-0001-v2.»). Usa solo ID, estado y nombres de campo.
- **Auditoría**: solo agrega. No hay editar, borrar ni reemplazar una entrada.
- **Métricas**: calculan los indicadores a partir de los hechos; los que todavía no se pueden calcular están en `PENDIENTES` y en [`../metricas/README.md`](../metricas/README.md).
- **Todo vive en memoria** y se pierde al reiniciar; no hay base de datos.
- **Privacidad**: ninguna salida lleva contenido del contrato (asunto, cuerpo, valores de campos ni adjuntos). Solo ID, estado, quién, qué acción y cuándo; los correos `empresa.test` solo salen como destinatario (`para`) de la bandeja.

## Servicio app (`src/servidor/`)

Un servidor HTTP con el circuito y su estado (#33). `crearCircuito` (`circuito.ts`) arma el Intake en `:memory:`, el Gestor y el repositorio en memoria, Triage, Despacho, Notificaciones, Auditoría y Métricas, y guarda lo que no es de ningún módulo: el buzón simulado, los bytes de los adjuntos y las repreguntas. Lo que cambia el estado y las lecturas que no pueden ver un estado a medias corren de a una, en una sola cadena de promesas (`enSerie`), también la ficha y el detalle de una consulta. Dentro de `enSerie` solo hay trabajo local: ninguna operación tiene tomada la cola mientras espera una llamada HTTP a la API de permisos, así las demás siguen mientras una espera su decisión (lo prueba `test/servidor/cola.test.ts`). La API de permisos nunca le pide nada a app: no hay forma de que los dos servicios se esperen entre sí.

`http.ts` atiende:

- `/api/*`: las rutas de la interfaz, con `X-User` (ver la tabla de [`front/README.md`](../front/README.md)). El tablero, los adjuntos, la entrega y «mis pedidos» los decide la API de permisos con `DecisorPermisos` (`decisorHttp` del contrato, vía `/interno/permisos/visibles` y `/interno/permisos/acceso`): app saca una foto en `enSerie`, suelta la cola y pregunta. Si la API no responde o responde fuera de contrato, esas pantallas quedan vacías o en 404 y stderr dice `app: permisos no decidió, se niega`. **Límite conocido:** con más de ~4000 pedidos la consulta por lote pasa el tope de 1 MiB (`TOPE_CONSULTA`), permisos responde 404 y app niega: el tablero y «mis pedidos» quedan vacíos.
- `GET /pedidos/{id}/estado` y `GET /pedidos/{id}`: la consulta de un pedido (ver «Consulta de un pedido»).
- Cualquier otra ruta, también `/` y `/interno/*`: `404 {"error":"no encontrado"}`. app no sirve la interfaz ni atiende rutas internas: es la que pregunta.

### Consulta de un pedido

`GET /pedidos/{id}/estado` y `GET /pedidos/{id}` (`consulta.ts`) son las rutas públicas de la consigna. app lee la ficha del Gestor en `enSerie`, suelta la cola y le pregunta a la API de permisos qué campos ve ese usuario (`POST /interno/permisos/campos`, con la ficha en la pregunta, o `null` si el pedido no existe). Permisos decide y deja el hecho de acceso; app responde solo con esos campos. El detalle (contenido y adjuntos) se lee solo si permisos dejó ver `contenido` o `adjuntos`, y se copia clave por clave.

- La identidad sale de `X-User` (ids del registro de personas de la API de permisos, comparación exacta). Sin `X-User`, desconocido o repetido, se pregunta con `usuario: null` y la respuesta es el 404.
- Quien no puede ver el pedido recibe `404 {"error":"no encontrado"}`, con el mismo status, cuerpo y headers (salvo `Date`) que un ID inexistente, un ID mal formado o un método distinto de `GET`. También es el 404 si la API de permisos no responde o responde fuera de contrato (`app: permisos no decidió, se niega`) y ante cualquier error (`app: error inesperado`): nunca un 500.
- `/estado` nunca trae contenido ni adjuntos, ni para el responsable. Nunca se sirven los bytes del documento.

```bash
curl -i -H 'X-User: laura' http://127.0.0.1:8023/pedidos/P-0001/estado   # o por el front, en 127.0.0.1:8024
curl -i -H 'X-User: carla' http://127.0.0.1:8023/pedidos/P-0001
```

| Prueba | Pedido | Respuesta esperada |
|---|---|---|
| A · autorizada | `GET /pedidos/{id}/estado` como su solicitante | 200 con `{id, estado, responsable, falta}`, sin contenido ni adjuntos |
| B · no autorizada | `GET /pedidos/{id}/estado` como `beto` (otra área) | 404 `{error: "no encontrado"}`, con el mismo status, cuerpo y headers (salvo `Date`) que `GET /pedidos/P-9999/estado` |

`GET /pedidos/{id}` devuelve además `contenido` (campos y versiones) y `adjuntos` (nombre, tipo y tamaño) solo para quien tiene el pedido asignado.

Auditoría y Métricas leen los hechos de acceso de la API de permisos con `fuenteHechosHttp` (`FuenteHechos<HechoPermisos>`, de `/interno/permisos/hechos`), a través de un espejo local (`espejo-permisos.ts`): `/api/auditoria` y `/api/metricas` primero miran que sea un admin, después traen lo nuevo al espejo fuera de la cola (una lectura a la vez) y recién entonces, en `enSerie`, sincronizan y responden. Si la API de permisos no responde, `/api/auditoria` y `/api/metricas` dan `500 {"error":"error interno"}` y stderr dice `app: error inesperado`.

`main.ts` lee el entorno y escucha solo en `127.0.0.1`. Lo levanta `cd front && npm start` junto con los otros dos servicios; solo: `SECRETO_SERVICIOS=<secreto> node src/servidor/main.ts`.

| Variable | Por defecto | Si falta o es inválida |
|---|---|---|
| `PUERTO` | `8023` | `app: PUERTO inválido` |
| `URL_PERMISOS` | `http://127.0.0.1:8022` | `app: URL_PERMISOS inválida` |
| `SECRETO_SERVICIOS` | ninguno | `app: falta SECRETO_SERVICIOS` o `app: SECRETO_SERVICIOS inválido` |

Con un error termina con código 1 y esa línea, sin el valor; con el puerto ocupado, `app: no se pudo escuchar en el puerto <n>`. Al arrancar imprime `app escuchando en http://127.0.0.1:<puerto>`.

**`recibir` y la base del Intake.** El Intake de app vive en `:memory:` y app no acepta una ruta de base, así que ningún otro proceso puede abrirla. `npm run recibir` sigue siendo un proceso aparte con su propia base (`--base`), que app nunca abre: no hay dos procesos escribiendo la misma base, y no hace falta un lock entre procesos. Cuando app tenga base persistente, el bucle de `recibir` va a correr dentro del proceso de app (un solo escritor), no al lado.

## Reglas

- El contrato no importa nada fuera de su carpeta, salvo el paquete neutro `contrato/` de la raíz: ni `node:*` ni paquetes.
- Los módulos de #23 importan solo el contrato y `src/lectura/`; ninguno importa a otro.
- Los hechos nunca llevan contenido (asunto, cuerpo, campos, adjuntos, texto ni `idOrigen`).
- Si la API de permisos no deja ver ningún campo, es el 404: no se distingue «no existe» de «no tenés permiso».
- Solo el responsable actual de un pedido ve su contenido y sus adjuntos.
