---
task: issue-32-api-permisos-servicio
type: design-discussion
repo: ram4-dev/legales-pedidos
branch: agent/issue-32-api-de-permisos-servicio-propio-que-lee-x0zk
sha: 08025742d3344f3194e4a23ea7d6f76489602a00
---

# Design discussion · API de permisos como servicio propio que lee app por HTTP

## Summary of change request
La API de permisos pasa a correr sola y deja de leer fichas ficticias: pide la ficha y el detalle de cada pedido al servicio app por HTTP, contra endpoints internos que fija un contrato nuevo en `app/src/contrato/`. Expone sus hechos de acceso en un endpoint interno con cursor, para que Auditoría y Métricas de app los lean, y trae el cliente HTTP que app va a usar para eso. Todos los endpoints internos exigen un secreto compartido. Si app falla, el usuario recibe el 404 de siempre. Los endpoints públicos y `crearManejador(deps)` en memoria no cambian. El servicio app todavía no existe: se prueba contra un app falso.

## Current State
- Levantada sola, la API responde con pedidos ficticios: no ve ningún pedido real.
- Con datos reales funciona solo montada adentro del proceso del front, que le pasa las lecturas y el registro de accesos en memoria.
- Auditoría y Métricas leen los accesos en ese mismo proceso. No hay forma de leerlos desde otro.
- No hay secreto entre servicios, ni cliente HTTP entre procesos, ni variables de entorno salvo el puerto.
- Si una lectura falla, el usuario ya recibe el 404 de siempre y queda una línea fija en stderr.

## Desired End State
- `URL_APP=http://127.0.0.1:8023 SECRETO_SERVICIOS=<secreto> npm start` levanta la API en `127.0.0.1:8022`. Cada `GET /pedidos/{id}/estado` o `GET /pedidos/{id}` pide la ficha (y, solo si hace falta, el detalle) a app con el header del secreto.
- Sin `URL_APP`, con una inválida o sin `SECRETO_SERVICIOS`, el proceso termina con código 1 y una línea fija en stderr. No escucha.
- Si app no responde, tarda más de 2 s, rechaza la consulta o devuelve algo fuera de contrato, el usuario recibe el 404 de siempre (mismo status, cuerpo y headers salvo `Date`) y stderr recibe dos líneas fijas: la del adaptador (qué pasó) y la de siempre de `consulta.ts`.
- `GET /interno/permisos/hechos?desde=<cursor>` con el secreto correcto devuelve `LecturaHechos<HechoPermisos>` como JSON. Sin el secreto, con uno incorrecto o con otro método, devuelve el 404 público, byte por byte.
- app (en otro issue) arma su fuente `permisos` con `fuenteHechosHttp({ url, secreto })` del contrato, sin importar nada de `api-permisos/`.
- El front actual sigue funcionando: llama a `crearManejador(deps)` con lecturas y registro en memoria, y el endpoint interno queda apagado.

## What we're not doing
- Implementar los endpoints internos de app: los hace el issue del servicio app sobre este contrato.
- Tocar `front/`, el README raíz, `docs/issue-workflow.md`, `app/package.json` ni `app/README.md`.
- Consultas por lote (otro issue), paginar los hechos, persistirlos o limitar su cantidad. `leerDesde(null)` sigue devolviendo todos los hechos desde el arranque, como hoy en proceso.
- Rotar el secreto (aceptar dos a la vez), usar mTLS o un token por pedido.
- Limitar el tamaño de la respuesta de app. El tiempo máximo acota la espera, pero no los bytes (app es un servicio interno autenticado).
- Health check de app al arrancar: si app está caída al arrancar, la API arranca igual y responde 404 (lo pide el E2E «app caído»).
- Escuchar fuera de `127.0.0.1`. `X-User` sigue siendo simulado y CA-P20 lo fija.
- Un modo demo con fichas ficticias en `npm start`. El ticket pide que sin URL o sin secreto el proceso no arranque.

## Proposed End State Architecture

### 1. Forma de los datos (antes que nada)

El cambio cruza dos límites de proceso: permisos → app (ficha y detalle) y app → permisos (hechos). Las dos puntas tienen que coincidir en la ruta, el header, la forma de la respuesta y qué es «no existe». Se esbozaron dos formas.

| | Forma A · el contrato solo trae tipos; cada servicio arma su HTTP | Forma B · el contrato es dueño del formato en el cable; cada servicio, de su lado del secreto (**elegida**) |
|---|---|---|
| `app/src/contrato/servicios.ts` | Constantes de rutas y header, y tipos de respuesta | Rutas, header, tipos de respuesta, `TIEMPO_MAXIMO_MS`, parsers `unknown → T \| undefined` (ficha, detalle, lectura de hechos), `llamarInterno` (fetch con secreto, tiempo máximo y `redirect: 'error'`) y `fuenteHechosHttp` |
| `api-permisos/src/` | `app-http.ts` con su propio `fetch`, su propia validación de la ficha y el detalle, y `cliente-hechos.ts` | `app-http.ts`: `lecturasHttp(config)` envuelve `llamarInterno` y los parsers, y convierte cada falla en aviso + excepción. `http.ts`: endpoint interno y comparación del secreto (`node:crypto`). `entorno.ts`: lee las variables |
| Quién valida lo que llega por el cable | Cada consumidor, por su cuenta: permisos valida fichas, y app (para usar el cliente) importa `../../api-permisos/src/cliente-hechos.ts` | Un solo parser por forma, en el contrato. El app falso de los tests y el app real usan los mismos tipos |
| Dirección de dependencias | `app → api-permisos → app/contrato`: un ciclo entre paquetes | `api-permisos → app/contrato`, `front → api-permisos`: igual que hoy. app no importa nada de afuera |
| Qué sabe quien llama | app conoce el path del cliente en otro paquete, la forma del endpoint y cómo se pasa el secreto | app llama `fuenteHechosHttp({ url, secreto })` y recibe una `FuenteHechos<HechoPermisos>`. permisos llama `lecturasHttp({ url, secreto, avisar })` y recibe `{ lectura, contenido }` para `Dependencias` |
| Política de la llamada (header, tiempo, redirecciones) | Duplicada en dos clientes | Una vez, en `llamarInterno` |

Se elige B. El formato del cable tiene un solo dueño, el contrato: rutas, header, respuestas y validación. La verificación del secreto la tiene quien recibe (permisos en su `http.ts`; app en su issue), porque usa `node:crypto` y el contrato no importa `node:*` (CA-C4). Los hechos los tiene `RegistroAccesos` y el endpoint solo los serializa. Quien llama no arma URLs, no pone headers, no elige el tiempo máximo ni valida JSON.

### 2. Tipos y firmas (esbozo)

```ts
// app/src/contrato/servicios.ts   (sin imports fuera de ./*.ts; sin any, TODO, enum, namespace ni la palabra boolean: CA-C4/C5)
import type { Cursor, FuenteHechos, HechoPermisos, LecturaHechos } from './hechos.ts';
import type { DetallePedido, FichaEstado } from './permisos.ts';

export const CABECERA_SECRETO = 'x-secreto-servicio';          // en minúsculas, como lo da node:http
export const ENTORNO_SECRETO = 'SECRETO_SERVICIOS';             // mismo nombre de variable en los dos servicios
export const TIEMPO_MAXIMO_MS = 2000;                           // por llamada, incluye leer el cuerpo
export const rutaFicha = (id: string): string => `/interno/pedidos/${encodeURIComponent(id)}/ficha`;
export const rutaDetalle = (id: string): string => `/interno/pedidos/${encodeURIComponent(id)}/detalle`;
export const RUTA_HECHOS = '/interno/permisos/hechos';
export const rutaHechos = (desde: Cursor | null): string => desde === null ? RUTA_HECHOS : `${RUTA_HECHOS}?desde=${encodeURIComponent(desde)}`;

// Respuestas 200 de app. «No existe» es un 200 con clase no_existe; cualquier otro status es una falla (ver D3).
export type RespuestaFicha = { readonly clase: 'ok'; readonly ficha: FichaEstado } | { readonly clase: 'no_existe' };
export type RespuestaDetalle = { readonly clase: 'ok'; readonly detalle: DetallePedido } | { readonly clase: 'no_existe' };
// Respuesta 200 de permisos: LecturaHechos<HechoPermisos> tal cual.

// Parsers: copian clave por clave y devuelven undefined si algo no cumple. Nunca dejan pasar claves extra.
export function respuestaFicha(x: unknown, pedidoId: string): RespuestaFicha | undefined;     // exige ficha.id === pedidoId
export function respuestaDetalle(x: unknown, pedidoId: string): RespuestaDetalle | undefined; // exige versiones[].pedidoId === pedidoId
export function lecturaHechosPermisos(x: unknown): LecturaHechos<HechoPermisos> | undefined;

export type FallaInterna = 'sin_respuesta' | 'tiempo_agotado' | 'rechazado' | 'fuera_de_contrato';
export type Llamada = { readonly clase: 'ok'; readonly cuerpo: unknown } | { readonly clase: 'falla'; readonly falla: FallaInterna };
export interface DestinoInterno { readonly url: string; readonly secreto: string; readonly tiempoMs?: number }   // url = origen, sin path
export function llamarInterno(d: DestinoInterno, ruta: string): Promise<Llamada>;   // GET, header del secreto, redirect: 'error', AbortSignal.timeout
export function fuenteHechosHttp(d: DestinoInterno): FuenteHechos<HechoPermisos>;  // rechaza con Error(`permisos: ${falla}`) si la llamada o el parser fallan

// api-permisos/src/app-http.ts
export const AVISOS_APP: Readonly<Record<FallaInterna, string>>;   // 'api-permisos: app no responde', '…: app tardó de más', '…: app rechazó la consulta', '…: respuesta de app fuera de contrato'
export function lecturasHttp(d: DestinoInterno & { readonly avisar?: (linea: string) => void }): { readonly lectura: LecturaEstado; readonly contenido: LecturaContenido };
//   ok + no_existe -> undefined;  ok + ok -> ficha/detalle;  falla o parser undefined -> avisar(AVISOS_APP[f]) y throw new Error(f)

// api-permisos/src/consulta.ts   (se agrega un campo opcional; el resto queda igual)
export interface Dependencias {
  readonly lectura: LecturaEstado;
  readonly registro: Pick<RegistroAccesos, 'registrar'>;
  readonly contenido?: LecturaContenido;
  readonly avisar?: (linea: string) => void;
  readonly interno?: { readonly secreto: string; readonly hechos: FuenteHechos<HechoPermisos> };   // sin él, /interno/* da 404
}

// api-permisos/src/http.ts
export function secretoValido(recibido: string | string[] | undefined, esperado: string): boolean;   // sha256 de los dos + timingSafeEqual

// api-permisos/src/entorno.ts
export type Entorno =
  | { readonly clase: 'ok'; readonly puerto: number; readonly app: DestinoInterno }
  | { readonly clase: 'error'; readonly mensaje: string };   // uno de los textos fijos de D8
export function leerEntorno(env: Readonly<Record<string, string | undefined>>): Entorno;
```

### 3. Flujo

```
 usuario ─GET /pedidos/P-0004 (X-User)─> api-permisos http.ts ──> consulta.ts (sin cambios)
                                                                  │ lectura.ficha(id)            = lecturasHttp
                                                                  │   llamarInterno(app, rutaFicha(id)) ─GET + x-secreto-servicio─> app
                                                                  │     200 {clase:'ok',ficha} ─> respuestaFicha() ─> FichaEstado
                                                                  │     200 {clase:'no_existe'} ─> undefined ─> acceso_denegado ─> 404
                                                                  │     red/tiempo/≠200/JSON malo ─> aviso del adaptador + throw
                                                                  │        ─> catch de consulta: AVISO_LECTURA, acceso_denegado ─> 404
                                                                  │ camposVisibles ─> registrar ─> (solo responsable) contenido.detalle(id): igual que ficha
                                                                  v
                                                               200 | 404 constante

 app (otro issue) ─fuenteHechosHttp.leerDesde(c)─> GET /interno/permisos/hechos?desde=c + x-secreto-servicio
                       api-permisos http.ts:  método GET y ruta exacta y deps.interno y secretoValido ─> interno.hechos.leerDesde(c) ─> 200 JSON
                                              cualquier otra cosa ─> 404 constante (sin hecho, sin aviso)
```

### 4. Convivencia con los tests existentes y con los archivos que no se tocan

| Test | Qué fija | Cómo convive |
|---|---|---|
| `app/test/contrato/reglas.test.ts` CA-C4 | `index.ts` re-exporta **todos** los archivos de `src/contrato`; imports `./[a-z]+.ts` | El archivo se llama `servicios.ts` (solo minúsculas). Se agrega `export * from './servicios.ts';` a `index.ts`: lo exige este test, así que tocarlo es parte del archivo nuevo |
| CA-C5 | sin `any`, `TODO`, `enum`, `namespace` ni `boolean` en el contrato | Los parsers devuelven `T \| undefined` y no usan predicados ni la palabra `boolean` |
| `api-permisos/test/paquete.test.ts` CA-P1 | sin `dependencies`; devDeps = app | `fetch` y `AbortSignal` son globales y `node:crypto` es nativo: no se agrega nada |
| CA-P20 | único `.listen(` de `src`, en `http.ts`, con `127.0.0.1` | El endpoint interno vive en el mismo servidor y el mismo `http.ts`. El app falso escucha desde `test/`, que este test no mira |
| CA-P21 | imports de `src`: `node:*`, `./[a-z-]+.ts` o el index del contrato; sin `any`/`TODO`/`enum`/`namespace` | Archivos nuevos `app-http.ts` y `entorno.ts`. `servicios.ts` se importa vía `../../app/src/contrato/index.ts` |
| `docs.test.ts` CA-P2 | filas del perfil en `docs/issue-workflow.md` | No se toca el archivo. Las filas ya incluyen `api-permisos` |
| CA-P3 (README de api-permisos) | ~25 cadenas literales (`npm start`, `PUERTO`, `8022`, `solo en memoria`, el `curl` de `carla`, las tablas por rol, sin `## Pendiente` ni `P-001`) | El README se edita **sumando** la sección «Levantarla con app» (variables, secreto, endpoint interno, avisos) y cambiando la línea de `npm start` y «Fuera de la v1». Todas las cadenas fijadas se conservan. Las del ejemplo `curl` siguen siendo válidas con app levantada |
| CA-P3 (README raíz) | la fila «API de permisos» incluye `cd api-permisos && npm start` | No se toca. El comando sigue existiendo. Sin variables, ahora termina con un mensaje fijo: queda anotado para el issue que edita el README raíz |
| `http.e2e.test.ts` CA-P4 «npm start levanta el servidor con datos ficticios» | spawn con solo `PUERTO=0` y Prueba A | **Se reescribe**: el ticket elimina ese comportamiento. Ahora hace spawn con `URL_APP` del app falso y `SECRETO_SERVICIOS`, y la Prueba A da el mismo cuerpo. Los CA de endpoints públicos (CA-P5…, privacidad, consulta, pedido) no cambian |
| CA-P4 «PUERTO inválido» | spawn sin `URL_APP` y `stderr` exacto `api-permisos: PUERTO inválido` | `leerEntorno` valida en este orden: `PUERTO`, `URL_APP`, `SECRETO_SERVICIOS`. El test pasa sin cambios |
| `front` (`crearManejador`, `Dependencias`, `RegistroAccesos`) | firmas | `interno` es opcional. El front no lo pasa y no nota nada |

## Decisiones tomadas

- **D1 · Forma B: el contrato es dueño del cable y la verificación del secreto es de quien recibe.** Se deduce del repo. `app/README.md:101` dice que el contrato no importa nada fuera de su carpeta, y hoy ningún archivo de `app/` importa otros paquetes. Si el cliente de hechos viviera en `api-permisos/src/`, app tendría que importar `../../api-permisos/` y se armaría un ciclo entre paquetes. La política de llamada (header, tiempo máximo, redirecciones) se escribe una vez. Prototipo (`/tmp/claude-1001/p32/sk/servicios.ts`): `llamarInterno` con `fetch` global compila con el `tsconfig` de app, sin imports y sin la palabra `boolean`.
- **D2 · Archivo `app/src/contrato/servicios.ts`, re-exportado desde `index.ts`.** CA-C4 exige que `index.ts` re-exporte cada archivo de la carpeta y que los nombres sean `[a-z]+`. Los tests del contrato van en `app/test/contrato/servicios.test.ts` con IDs `CA-Sn`.
- **D3 · «No existe» es un `200 {"clase":"no_existe"}`. Cualquier status ≠ 200 es una falla.** Los endpoints de app, como el de permisos, responden 404 sin secreto o con uno incorrecto (lo pide el ticket para el de permisos, y por simetría se fija en el contrato para los de app). Si «no existe» también fuera un 404, un secreto mal configurado haría que todo pedido «no exista», sin un solo aviso en stderr. Con la unión discriminada, el 404 de app significa «rechazado» y deja el aviso `app rechazó la consulta`. El usuario ve el mismo 404 en los dos casos. Es la convención del repo: uniones por `clase`, como `LecturaHechos`.
- **D4 · Rutas: `/interno/pedidos/{id}/ficha`, `/interno/pedidos/{id}/detalle`, `/interno/permisos/hechos?desde=<cursor>`, todas `GET`.** El prefijo `/interno/` no choca con `RUTA_ESTADO` ni con `RUTA_PEDIDO` (`^/pedidos/…`). El cursor va en la query, con `encodeURIComponent`. Prototipo: `URLSearchParams('desde=permisos%3A3').get('desde')` da `permisos:3`. Sin `desde`, `null` (desde el principio). Con `desde=` vacío, se pasa `''` y `leerDesde` responde `cursor_invalido`. Si `desde` se repite, se toma el primero. En el servidor, el path se compara exacto antes del `?`, como hoy (D4 de #22). Solo la query pasa por `URLSearchParams`.
- **D5 · El fetch usa `redirect: 'error'`.** Prototipo: con el `redirect` por defecto (`follow`), un 302 de `127.0.0.1` a `localhost` llevó `x-secreto-servicio: S3CRETO` al segundo servidor. Con `'error'`, el fetch rechaza (`TypeError: fetch failed`), el segundo servidor no recibe nada y el error no contiene el secreto. Un 3xx cuenta como `sin_respuesta`.
- **D6 · Tiempo máximo: `AbortSignal.timeout(2000)` por llamada, y cubre también la lectura del cuerpo.** Prototipo: un servidor que manda headers y deja el cuerpo colgado hace que `r.text()` rechace con `TimeoutError` a los 204 ms (con 200 ms de límite). Un servidor que no contesta da `TimeoutError` antes de los headers, y un puerto cerrado da `TypeError: fetch failed`. Las tres se mapean a `tiempo_agotado` o `sin_respuesta`. 2 s es el valor por defecto en el contrato (`TIEMPO_MAXIMO_MS`). Los tests pasan `tiempoMs` chico. No hay variable de entorno: lo más chico.
- **D7 · Fallas de app: aviso fijo del adaptador + excepción, y `consulta.ts` sigue igual.** `lecturasHttp` emite una de cuatro líneas fijas (`AVISOS_APP`) y lanza. El `catch` que ya existe en `autorizar` y en `consultarPedido` emite `AVISO_LECTURA` o `AVISO_CONTENIDO`, registra `acceso_denegado` si falló la ficha y responde el 404 constante. El ticket pide «aviso fijo», y el patrón del repo es un texto fijo por causa (`consulta.ts:13-14,20`). Las líneas no llevan el ID, la URL, el status ni el mensaje del error. Los tests de `consulta` usan lecturas en memoria, así que su `deepEqual(avisos, [AVISO_LECTURA])` no cambia.
- **D8 · Entorno: `PUERTO` (igual que hoy), `URL_APP` y `SECRETO_SERVICIOS`, validados en ese orden, con textos fijos.** `api-permisos: PUERTO inválido` (ya existe), `api-permisos: falta URL_APP`, `api-permisos: URL_APP inválida`, `api-permisos: falta SECRETO_SERVICIOS`. Código de salida 1, stdout vacío. Variables en español, como `PUERTO`. Un valor vacío cuenta como ausente. `URL_APP` tiene que parsear con `new URL`, sin usuario ni contraseña, con path `/`, sin query ni fragmento. Lo que se guarda es `url.origin`, y las rutas se concatenan a eso. Prototipo: `http://user:pw@127.0.0.1` parsea con `username` no vacío (se rechaza), `ftp://x` da `ftp:` (se rechaza) y `http://127.0.0.1:8023/base/` da path `/base/` (se rechaza). Esquema y host: `https:` a cualquier host o `http:` solo a `127.0.0.1`, `[::1]` o `localhost` (Q1 resuelta). Ningún mensaje repite el valor recibido.
- **D9 · Comparación del secreto: `timingSafeEqual(sha256(recibido), sha256(esperado))`.** Prototipo: `timingSafeEqual` con largos distintos lanza `ERR_CRYPTO_TIMING_SAFE_EQUAL_LENGTH`. Con los digests, el largo es siempre 32 bytes y no se filtra el largo del secreto. Header ausente o repetido (Node lo da como `"a, b"`, que no coincide): inválido. La función vive en `api-permisos/src/http.ts`, porque el contrato no puede importar `node:crypto`. El secreto no se escribe en stdout, stderr, respuestas ni hechos. Lo verifica un test de privacidad que busca el valor del secreto en todas las salidas capturadas.
- **D10 · Endpoint de hechos: mismo servidor, la misma respuesta 404 constante, el mismo `catch`.** El orden es: método `GET`, ruta exacta, `deps.interno` presente y `secretoValido`. Si falla cualquiera, `noEncontrado(res)`. Así es imposible por construcción que «sin secreto» difiera de una ruta inexistente. Con el secreto, `200` + `JSON.stringify(await interno.hechos.leerDesde(desde))` con los mismos headers que cualquier 200. `cursor_invalido` también es un 200: es un resultado de dominio de `LecturaHechos`. No deja hecho, porque `HechoPermisos.pedidoId` es obligatorio, ni aviso, porque un 404 por un secreto incorrecto no es una falla del servicio.
- **D11 · Un solo secreto para las dos direcciones.** Lo dice el ticket: «un secreto compartido entre servicios». El contrato exporta el nombre de la variable (`ENTORNO_SECRETO`), para que app lea la misma.
- **D12 · Parsers estrictos que copian clave por clave.** Ficha: `id` igual al pedido pedido, `estado` en `ESTADOS_PEDIDO`, `responsable` string o `null`, `falta` ⊆ `NOMBRES_CAMPO`, `solicitantes` lista de strings. Detalle: `campos` solo con claves de `CampoContenido` y valores string. `versiones` con `pedidoId` igual al pedido, `version` y `bytes` enteros ≥ 1 y ≥ 0, `sha256` string, `subidoPor` string, `en` string, y `link` que empieza con `interno:documentos/`. `adjuntos` con `{nombre, tipoMime, bytes}`. Hechos: `clase` `ok` o `cursor_invalido`, `cursor` string o `null`, cada hecho con exactamente las seis claves de `HechoPermisos`, `id` válido según `numeroDeCursor('permisos', …)`, `en` parseable y `accion` una de las dos. Si una sola pieza falla, el resultado es `undefined` (`fuera_de_contrato`). Nunca pasa la ficha a medias. Así, una clave trampa que mande app no sale ni por la API ni en los hechos (mismo patrón que `consulta.ts:85-103` y `lectura/index.ts:34-43`).
- **D13 · `fuenteHechosHttp` rechaza ante cualquier falla.** `LecturaHechos` solo tiene `ok` y `cursor_invalido`, y cambiar `hechos.ts` está fuera de alcance. El error lleva un mensaje fijo (`permisos: <falla>`). `leerNuevos` ya propaga las excepciones de `leerDesde`. Lo que haga Auditoría con eso es del issue de app.
- **D14 · `npm start` sin variables no arranca, y `lectura-memoria.ts` queda.** Lo dice el ticket. `lecturaEnMemoria` lo siguen usando los tests (`ayudas.ts`), y CA-P21 pide al menos 5 archivos en `src`. CA-P4 «datos ficticios» se reescribe contra el app falso (sección 4).
- **D15 · App falso en `api-permisos/test/app-falso.ts`.** Un `node:http` en el puerto 0 que sirve las rutas del contrato sobre `FICHAS` y `DETALLE_P0004`, y responde 404 sin el secreto. Para los casos de falla se puede configurar con `modo`: `caido` (cerrado), `lento` (no contesta), `basura` (200 no JSON), `trampa` (ficha con claves extra). Además registra los headers recibidos para verificar que llega el secreto. El E2E del ticket hace spawn de `src/main.ts` real contra este app. Solo datos ficticios `empresa.test`, y nada sale de `127.0.0.1`.
- **D16 · `GET /pedidos/{id}/estado` sigue sin pedir el detalle.** `consultarEstado` no llama a `contenido`, y `consultarPedido` lo llama solo si el rol ve `contenido` o `adjuntos` (`consulta.ts:72-73`). Los otros roles generan una sola llamada a app. No cambia nada.

## Design Questions

(ninguna abierta)

## Resolved Design Questions

- **Q1 · ¿A qué `URL_APP` acepta mandar el secreto? → A: `http://` solo a loopback (`127.0.0.1`, `[::1]`, `localhost`) y `https://` a cualquier host** (respuesta del dueño, 2026-12-07). Rationale: cierra la fuga del secreto en claro por la red sin atar dónde se despliega app. Patrón: en `leerEntorno`, `url.protocol === 'https:' || (url.protocol === 'http:' && ['127.0.0.1','[::1]','localhost'].includes(url.hostname))`; si no, `api-permisos: URL_APP inválida`. Descartadas: B (solo loopback, ata app a la misma máquina) y C (cualquier http/https, permite fuga por error de configuración).
- **Q2 · ¿Largo mínimo de `SECRETO_SERVICIOS`? → B: cualquier valor no vacío** (respuesta del dueño, 2026-12-07). Rationale: más simple de configurar a mano en la demo. Patrón: vacío o ausente → `api-permisos: falta SECRETO_SERVICIOS`; no hay texto «demasiado corto» ni chequeo de largo. Descartada: A (mínimo 32 caracteres).

## Patterns to follow

**Respuesta única de denegación (actual, `api-permisos/src/http.ts`): todas las ramas nuevas pasan por acá.**
```ts
function noEncontrado(res: ServerResponse): void {
  res.writeHead(404, cabeceras(CUERPO_404.length));
  res.end(CUERPO_404);
}
```
Propuesto, en `responder`, antes de las rutas públicas:
```ts
if (ruta === RUTA_HECHOS) {
  const interno = deps.interno;
  if (req.method !== 'GET' || interno === undefined || !secretoValido(req.headers[CABECERA_SECRETO], interno.secreto)) { noEncontrado(res); return; }
  const query = (req.url ?? '').split('?')[1];
  const desde = query === undefined ? null : new URLSearchParams(query).get('desde');
  const cuerpo = Buffer.from(JSON.stringify(await interno.hechos.leerDesde(desde)));
  res.writeHead(200, cabeceras(cuerpo.length)); res.end(cuerpo); return;
}
```

**Unión por `clase` y tupla `as const` (actual, `app/src/contrato/hechos.ts:24-27`):**
```ts
export type LecturaHechos<H> =
  | { readonly clase: 'ok'; readonly hechos: readonly H[]; readonly cursor: Cursor | null }
  | { readonly clase: 'cursor_invalido' };
```
Propuesto: `RespuestaFicha`, `RespuestaDetalle`, `Llamada` y `FallaInterna` con la misma forma (sección 2).

**Validación manual de `unknown` (actual, `app/src/lectura/index.ts:34-43`):** `typeof x !== 'object' || x === null`, después `x as Record<string, unknown>` y chequeos campo por campo. Los parsers de `servicios.ts` siguen este patrón, pero **devuelven un objeto nuevo** armado clave por clave (no el original) o `undefined`.

**Arranque con texto fijo (actual, `api-permisos/src/main.ts`):**
```ts
if (!/^\d{1,5}$/.test(texto) || Number(texto) > 65535) { process.stderr.write('api-permisos: PUERTO inválido\n'); process.exitCode = 1; }
```
Propuesto: `const e = leerEntorno(process.env); if (e.clase === 'error') { process.stderr.write(`${e.mensaje}\n`); process.exitCode = 1; } else { const { lectura, contenido } = lecturasHttp(e.app); const registro = new RegistroAccesos(); await escuchar({ lectura, contenido, registro, interno: { secreto: e.app.secreto, hechos: registro } }, e.puerto); … }`.

**Prototipos de esta discusión (descartables, fuera del repo):** `/tmp/claude-1001/p32/proto.mjs` (`timingSafeEqual`, redirect, timeout, `URL`, `URLSearchParams`) y `/tmp/claude-1001/p32/sk/servicios.ts` + `run.ts` (`llamarInterno` compila con el tsconfig de app y da `ok`, `tiempo_agotado`, `fuera_de_contrato`, `rechazado` y `sin_respuesta`). Corridos en Node 24.23.0, porque los paquetes piden ≥26. `fetch`, `AbortSignal.timeout` y `timingSafeEqual` son estables en las dos versiones.
