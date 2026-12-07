---
task: issue-32-api-permisos-servicio
type: design-discussion
repo: ram4-dev/legales-pedidos
branch: agent/issue-32-api-de-permisos-servicio-propio-que-lee-x0zk
sha: 08025742d3344f3194e4a23ea7d6f76489602a00
---

# Design discussion · API de permisos como servicio propio que lee app por HTTP

## Summary of change request
La API de permisos pasa a correr sola y deja de leer fichas ficticias: pide la ficha y el detalle de cada pedido al servicio app por HTTP, contra endpoints internos que fija un contrato nuevo en `app/src/contrato/`. Expone sus hechos de acceso en un endpoint interno con cursor, para que Auditoría y Métricas de app los lean, y trae el cliente HTTP que app va a usar para eso. Todos los endpoints internos exigen una firma HMAC por pedido, hecha con un secreto compartido que nunca viaja (Q3). Si app falla, el usuario recibe el 404 de siempre. Los endpoints públicos y `crearManejador(deps)` en memoria no cambian. El servicio app todavía no existe: se prueba contra un app falso.

## Current State
- Levantada sola, la API responde con pedidos ficticios: no ve ningún pedido real.
- Con datos reales funciona solo montada adentro del proceso del front, que le pasa las lecturas y el registro de accesos en memoria.
- Auditoría y Métricas leen los accesos en ese mismo proceso. No hay forma de leerlos desde otro.
- No hay secreto entre servicios, ni cliente HTTP entre procesos, ni variables de entorno salvo el puerto.
- (Estado de la rama antes de Q3: el secreto viajaba tal cual en el header `x-secreto-servicio` y se comparaba con `secretoValido` en `api-permisos/src/http.ts`. Q3 lo reemplaza por una firma.)
- Si una lectura falla, el usuario ya recibe el 404 de siempre y queda una línea fija en stderr.

## Desired End State
- `URL_APP=http://127.0.0.1:8023 SECRETO_SERVICIOS=<secreto> npm start` levanta la API en `127.0.0.1:8022`. Cada `GET /pedidos/{id}/estado` o `GET /pedidos/{id}` pide la ficha (y, solo si hace falta, el detalle) a app con el header `x-firma-servicio: t=<unix s>,f=<hex>`, una firma HMAC-SHA-256 de ese pedido (método, ruta con query y hora) hecha con `SECRETO_SERVICIOS`. El secreto no viaja.
- Sin `URL_APP`, con una inválida o sin `SECRETO_SERVICIOS`, el proceso termina con código 1 y una línea fija en stderr. No escucha.
- Si app no responde, tarda más de 2 s, rechaza la consulta o devuelve algo fuera de contrato, el usuario recibe el 404 de siempre (mismo status, cuerpo y headers salvo `Date`) y stderr recibe dos líneas fijas: la del adaptador (qué pasó) y la de siempre de `consulta.ts`.
- `GET /interno/permisos/hechos?desde=<cursor>` con una firma válida de ese pedido, de hace o para dentro de 60 s como mucho, devuelve `LecturaHechos<HechoPermisos>` como JSON. Sin firma, con una mal formada, vencida, de otra ruta o hecha con otro secreto, o con otro método, devuelve el 404 público, byte por byte.
- app (en otro issue) arma su fuente `permisos` con `fuenteHechosHttp({ url, secreto })` del contrato, sin importar nada de `api-permisos/`.
- El front actual sigue funcionando: llama a `crearManejador(deps)` con lecturas y registro en memoria, y el endpoint interno queda apagado.

## What we're not doing
- Implementar los endpoints internos de app: los hace el issue del servicio app sobre este contrato.
- Tocar `front/`, el README raíz, `docs/issue-workflow.md`, `app/package.json` ni `app/README.md`.
- Consultas por lote (otro issue), paginar los hechos, persistirlos o limitar su cantidad. `leerDesde(null)` sigue devolviendo todos los hechos desde el arranque, como hoy en proceso.
- Rotar el secreto (aceptar dos a la vez) o usar mTLS (descartado en Q3).
- Guardar las firmas ya vistas para rechazar una repetida dentro de la ventana (D21).
- Firmar cuerpos o respuestas: todos los pedidos internos son `GET` sin cuerpo, y las respuestas las protege el transporte (`https://` o loopback, Q1).
- Limitar el tamaño de la respuesta de app. El tiempo máximo acota la espera, pero no los bytes (app es un servicio interno autenticado).
- Health check de app al arrancar: si app está caída al arrancar, la API arranca igual y responde 404 (lo pide el E2E «app caído»).
- Escuchar fuera de `127.0.0.1`. `X-User` sigue siendo simulado y CA-P20 lo fija.
- Un modo demo con fichas ficticias en `npm start`. El ticket pide que sin URL o sin secreto el proceso no arranque.

## Proposed End State Architecture

### 1. Forma de los datos (antes que nada)

El cambio cruza dos límites de proceso: permisos → app (ficha y detalle) y app → permisos (hechos). Las dos puntas tienen que coincidir en la ruta, el header, la forma de la respuesta y qué es «no existe». Se esbozaron dos formas.

| | Forma A · el contrato solo trae tipos; cada servicio arma su HTTP | Forma B · el contrato es dueño del formato en el cable; cada servicio, de su lado del secreto (**elegida**) |
|---|---|---|
| `app/src/contrato/servicios.ts` | Constantes de rutas y header, y tipos de respuesta | Rutas, header, tipos de respuesta, `TIEMPO_MAXIMO_MS`, parsers `unknown → T \| undefined` (ficha, detalle, lectura de hechos), `llamarInterno` (fetch firmado, tiempo máximo y `redirect: 'error'`), `fuenteHechosHttp`, y `firmarPedido`/`verificarFirma` (Q3, §1b) |
| `api-permisos/src/` | `app-http.ts` con su propio `fetch`, su propia validación de la ficha y el detalle, y `cliente-hechos.ts` | `app-http.ts`: `lecturasHttp(config)` envuelve `llamarInterno` y los parsers, y convierte cada falla en aviso + excepción. `http.ts`: endpoint interno, que verifica con `verificarFirma` del contrato. `entorno.ts`: lee las variables |
| Quién valida lo que llega por el cable | Cada consumidor, por su cuenta: permisos valida fichas, y app (para usar el cliente) importa `../../api-permisos/src/cliente-hechos.ts` | Un solo parser por forma, en el contrato. El app falso de los tests y el app real usan los mismos tipos |
| Dirección de dependencias | `app → api-permisos → app/contrato`: un ciclo entre paquetes | `api-permisos → app/contrato`, `front → api-permisos`: igual que hoy. app no importa nada de afuera |
| Qué sabe quien llama | app conoce el path del cliente en otro paquete, la forma del endpoint y cómo se pasa el secreto | app llama `fuenteHechosHttp({ url, secreto })` y recibe una `FuenteHechos<HechoPermisos>`. permisos llama `lecturasHttp({ url, secreto, avisar })` y recibe `{ lectura, contenido }` para `Dependencias` |
| Política de la llamada (header, tiempo, redirecciones) | Duplicada en dos clientes | Una vez, en `llamarInterno` |

Se elige B. El formato del cable tiene un solo dueño, el contrato: rutas, header, respuestas, validación y, desde Q3, la firma completa (firmar y verificar, §1b). Quien recibe (permisos en su `http.ts`; app en su issue) solo llama `verificarFirma` y decide 404. Los hechos los tiene `RegistroAccesos` y el endpoint solo los serializa. Quien llama no arma URLs, no pone headers, no elige el tiempo máximo ni valida JSON.

### 1b. Forma de la firma (Q3)

La firma cruza los mismos dos límites, pero con dos puntas por dirección: quien firma (`llamarInterno`, en el contrato) y quien verifica (permisos en `http.ts` para los hechos; app, en su issue, para ficha y detalle). Se esbozaron dos formas.

| | Forma 1 · el contrato firma; cada receptor verifica con `node:crypto` | Forma 2 · el contrato firma y verifica con `crypto.subtle` (**elegida**) |
|---|---|---|
| `app/src/contrato/servicios.ts` | `CABECERA_FIRMA`, `VENTANA_FIRMA_S`, `firmarPedido`, `leerFirma(valor): {t, f} \| undefined` y el texto firmado exportado | `CABECERA_FIRMA`, `VENTANA_FIRMA_S`, `firmarPedido(secreto, metodo, ruta, t?)` y `verificarFirma(valor, secreto, metodo, ruta, ahora?) → 'valida' \| 'invalida'`. Formato, texto firmado y ventana quedan privados |
| `api-permisos/src/http.ts` | `firmaValida`: `leerFirma`, chequea la ventana, recalcula con `createHmac` y compara con `timingSafeEqual` | `await verificarFirma(req.headers[CABECERA_FIRMA], interno.secreto, 'GET', req.url)`; sin `node:crypto` |
| app (otro issue) | Reimplementa `firmaValida` con la misma ventana y el mismo texto | Llama `verificarFirma`, igual que permisos |
| Dueños de la regla (formato, texto, ventana) | Tres: el contrato y cada receptor. Si uno cambia la ventana o el texto, las puntas dejan de coincidir sin que falle ningún typecheck | Uno: el contrato |
| Qué sabe quien llama | Formato del header, qué se firma, la ventana, cómo comparar en tiempo constante | Nombre del header y que la respuesta es `'valida'` o `'invalida'` |
| Riesgo | Ninguno nuevo | Depende de que `subtle.verify` compare en tiempo constante en Node: lo hace desde v24.15.0 (D22) |

Se elige 2: una sola regla, en el contrato, y los receptores no saben nada del formato. `crypto` es un global (como `fetch`), así que el contrato sigue sin imports fuera de su carpeta (CA-C4). Prototipo `/tmp/claude-1001/p32-hmac/firma.ts`: compila con el `tsconfig` de `app/` y con el de `front/` (`lib: dom`), sin la palabra `boolean`, y su firma coincide byte a byte con `createHmac('sha256', …)` de `node:crypto`. `DestinoInterno` y `Dependencias.interno` no cambian (`{url, secreto}` y `{secreto, hechos}`): quien llama a `lecturasHttp`, `fuenteHechosHttp` o arma `Dependencias` no nota el cambio.

### 2. Tipos y firmas (esbozo)

```ts
// app/src/contrato/servicios.ts   (sin imports fuera de ./*.ts; sin any, TODO, enum, namespace ni la palabra boolean: CA-C4/C5)
import type { Cursor, FuenteHechos, HechoPermisos, LecturaHechos } from './hechos.ts';
import type { DetallePedido, FichaEstado } from './permisos.ts';

export const CABECERA_FIRMA = 'x-firma-servicio';              // en minúsculas, como lo da node:http (Q3; reemplaza a CABECERA_SECRETO)
export const VENTANA_FIRMA_S = 60;                              // segundos aceptados hacia atrás y hacia adelante (D20)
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
export function llamarInterno(d: DestinoInterno, ruta: string): Promise<Llamada>;   // GET firmado (x-firma-servicio), redirect: 'error', AbortSignal.timeout

// Firma (Q3, D17-D23). Privados: FORMATO_FIRMA = /^t=([1-9]\d{0,11}),f=([0-9a-f]{64})$/ y textoFirmado = `v1\n${metodo}\n${ruta}\n${t}`.
export type VerificacionFirma = 'valida' | 'invalida';
export function firmarPedido(secreto: string, metodo: string, ruta: string, t?: number): Promise<string>;   // 't=<t>,f=<hex>'; t por defecto = ahora en s; rechaza si el secreto es vacío
export function verificarFirma(valor: unknown, secreto: string, metodo: string, ruta: string, ahora?: number): Promise<VerificacionFirma>;   // nunca rechaza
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
// secretoValido se borra (Q3). El endpoint de hechos llama await verificarFirma(req.headers[CABECERA_FIRMA], interno.secreto, 'GET', req.url ?? '').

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
                                                                  │   llamarInterno(app, rutaFicha(id)) ─GET + x-firma-servicio─> app (verificarFirma)
                                                                  │     200 {clase:'ok',ficha} ─> respuestaFicha() ─> FichaEstado
                                                                  │     200 {clase:'no_existe'} ─> undefined ─> acceso_denegado ─> 404
                                                                  │     red/tiempo/≠200/JSON malo ─> aviso del adaptador + throw
                                                                  │        ─> catch de consulta: AVISO_LECTURA, acceso_denegado ─> 404
                                                                  │ camposVisibles ─> registrar ─> (solo responsable) contenido.detalle(id): igual que ficha
                                                                  v
                                                               200 | 404 constante

 app (otro issue) ─fuenteHechosHttp.leerDesde(c)─> GET /interno/permisos/hechos?desde=c + x-firma-servicio: t=<s>,f=<hex>
                       api-permisos http.ts:  método GET y ruta exacta y deps.interno y verificarFirma(header, secreto, 'GET', req.url) === 'valida' ─> interno.hechos.leerDesde(c) ─> 200 JSON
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
| `front` typecheck (`lib: dom` + `types: node`) | `servicios.ts` usa el global `crypto.subtle` y el tipo `CryptoKey` | Prototipo: `firma.ts` compila con la configuración de `front/` sin choques entre los tipos de DOM y los de Node |

## Decisiones tomadas

- **D1 · Forma B: el contrato es dueño del cable y la decisión de rechazar es de quien recibe.** (Con Q3, la verificación de la firma también la provee el contrato, D17. Quien recibe la llama y responde el 404.) Se deduce del repo. `app/README.md:101` dice que el contrato no importa nada fuera de su carpeta, y hoy ningún archivo de `app/` importa otros paquetes. Si el cliente de hechos viviera en `api-permisos/src/`, app tendría que importar `../../api-permisos/` y se armaría un ciclo entre paquetes. La política de llamada (header, tiempo máximo, redirecciones) se escribe una vez. Prototipo (`/tmp/claude-1001/p32/sk/servicios.ts`): `llamarInterno` con `fetch` global compila con el `tsconfig` de app, sin imports y sin la palabra `boolean`.
- **D2 · Archivo `app/src/contrato/servicios.ts`, re-exportado desde `index.ts`.** CA-C4 exige que `index.ts` re-exporte cada archivo de la carpeta y que los nombres sean `[a-z]+`. Los tests del contrato van en `app/test/contrato/servicios.test.ts` con IDs `CA-Sn`.
- **D3 · «No existe» es un `200 {"clase":"no_existe"}`. Cualquier status ≠ 200 es una falla.** Los endpoints de app, como el de permisos, responden 404 sin secreto o con uno incorrecto (lo pide el ticket para el de permisos, y por simetría se fija en el contrato para los de app). Si «no existe» también fuera un 404, un secreto mal configurado haría que todo pedido «no exista», sin un solo aviso en stderr. Con la unión discriminada, el 404 de app significa «rechazado» y deja el aviso `app rechazó la consulta`. El usuario ve el mismo 404 en los dos casos. Es la convención del repo: uniones por `clase`, como `LecturaHechos`.
- **D4 · Rutas: `/interno/pedidos/{id}/ficha`, `/interno/pedidos/{id}/detalle`, `/interno/permisos/hechos?desde=<cursor>`, todas `GET`.** El prefijo `/interno/` no choca con `RUTA_ESTADO` ni con `RUTA_PEDIDO` (`^/pedidos/…`). El cursor va en la query, con `encodeURIComponent`. Prototipo: `URLSearchParams('desde=permisos%3A3').get('desde')` da `permisos:3`. Sin `desde`, `null` (desde el principio). Con `desde=` vacío, se pasa `''` y `leerDesde` responde `cursor_invalido`. Si `desde` se repite, se toma el primero. En el servidor, el path se compara exacto antes del `?`, como hoy (D4 de #22). Solo la query pasa por `URLSearchParams`.
- **D5 · El fetch usa `redirect: 'error'`.** Prototipo: con el `redirect` por defecto (`follow`), un 302 de `127.0.0.1` a `localhost` llevó `x-secreto-servicio: S3CRETO` al segundo servidor. Con `'error'`, el fetch rechaza (`TypeError: fetch failed`), el segundo servidor no recibe nada y el error no contiene el secreto. Un 3xx cuenta como `sin_respuesta`. Desde Q3 lo que viajaría al otro destino es la firma, no el secreto (una firma de esa ruta, válida 60 s); se mantiene igual: no hay motivo para mandar nada a un destino que no se configuró.
- **D6 · Tiempo máximo: `AbortSignal.timeout(2000)` por llamada, y cubre también la lectura del cuerpo.** Prototipo: un servidor que manda headers y deja el cuerpo colgado hace que `r.text()` rechace con `TimeoutError` a los 204 ms (con 200 ms de límite). Un servidor que no contesta da `TimeoutError` antes de los headers, y un puerto cerrado da `TypeError: fetch failed`. Las tres se mapean a `tiempo_agotado` o `sin_respuesta`. 2 s es el valor por defecto en el contrato (`TIEMPO_MAXIMO_MS`). Los tests pasan `tiempoMs` chico. No hay variable de entorno: lo más chico.
- **D7 · Fallas de app: aviso fijo del adaptador + excepción, y `consulta.ts` sigue igual.** `lecturasHttp` emite una de cuatro líneas fijas (`AVISOS_APP`) y lanza. El `catch` que ya existe en `autorizar` y en `consultarPedido` emite `AVISO_LECTURA` o `AVISO_CONTENIDO`, registra `acceso_denegado` si falló la ficha y responde el 404 constante. El ticket pide «aviso fijo», y el patrón del repo es un texto fijo por causa (`consulta.ts:13-14,20`). Las líneas no llevan el ID, la URL, el status ni el mensaje del error. Los tests de `consulta` usan lecturas en memoria, así que su `deepEqual(avisos, [AVISO_LECTURA])` no cambia.
- **D8 · Entorno: `PUERTO` (igual que hoy), `URL_APP` y `SECRETO_SERVICIOS`, validados en ese orden, con textos fijos.** `api-permisos: PUERTO inválido` (ya existe), `api-permisos: falta URL_APP`, `api-permisos: URL_APP inválida`, `api-permisos: falta SECRETO_SERVICIOS`. Código de salida 1, stdout vacío. Variables en español, como `PUERTO`. Un valor vacío cuenta como ausente. `URL_APP` tiene que parsear con `new URL`, sin usuario ni contraseña, con path `/`, sin query ni fragmento. Lo que se guarda es `url.origin`, y las rutas se concatenan a eso. Prototipo: `http://user:pw@127.0.0.1` parsea con `username` no vacío (se rechaza), `ftp://x` da `ftp:` (se rechaza) y `http://127.0.0.1:8023/base/` da path `/base/` (se rechaza). Esquema y host: `https:` a cualquier host o `http:` solo a `127.0.0.1`, `[::1]` o `localhost` (Q1 resuelta). Ningún mensaje repite el valor recibido. Q3 no cambia estas reglas (pedido del dueño): `SECRETO_SERVICIOS` sigue sin largo mínimo y solo ASCII imprimible sin espacios. El motivo de esa última regla cambia: el secreto ya no va en un header, pero es la clave HMAC (sus bytes UTF-8), y limitarlo a ASCII imprimible evita que app y permisos deriven claves distintas del mismo texto (espacios recortados por un archivo `.env`, normalización Unicode).
- **D9 · (cambiada por Q3) Comparación en tiempo constante: la hace `crypto.subtle.verify` adentro de `verificarFirma` del contrato (D22).** Antes era `timingSafeEqual(sha256(recibido), sha256(esperado))` sobre el secreto recibido en `x-secreto-servicio`, en `api-permisos/src/http.ts`; `secretoValido` y el import de `node:crypto` de `http.ts` se borran. Ni el secreto ni las firmas se escriben en stdout, stderr, respuestas, hechos, avisos ni errores. Lo verifican los tests de privacidad, que buscan el secreto y cada firma enviada en todas las salidas capturadas, y uno de cable, que busca el secreto en cada header y URL que recibe el app falso.
- **D10 · Endpoint de hechos: mismo servidor, la misma respuesta 404 constante, el mismo `catch`.** El orden es: método `GET`, ruta exacta, `deps.interno` presente y `await verificarFirma(req.headers[CABECERA_FIRMA], interno.secreto, 'GET', req.url ?? '') === 'valida'` (Q3; antes, `secretoValido`). Si falla cualquiera, `noEncontrado(res)`. Así es imposible por construcción que «sin firma» o «firma vencida» difiera de una ruta inexistente. Con firma válida, `200` + `JSON.stringify(await interno.hechos.leerDesde(desde))` con los mismos headers que cualquier 200. `cursor_invalido` también es un 200: es un resultado de dominio de `LecturaHechos`. No deja hecho, porque `HechoPermisos.pedidoId` es obligatorio, ni aviso, porque un 404 por una firma inválida no es una falla del servicio. Rechazar por formato es más rápido que rechazar por HMAC; eso solo revela si el header tiene la forma pública `t=…,f=…`, no nada del secreto.
- **D11 · Un solo secreto para las dos direcciones, usado como clave HMAC (Q3).** Lo dice el ticket («un secreto compartido entre servicios») y lo confirma el dueño: la firma aplica a permisos → app y a app → permisos con el mismo `SECRETO_SERVICIOS`. El secreto no viaja en ninguna. Una firma de una dirección no sirve en la otra porque la ruta va firmada y los prefijos no se cruzan: app sirve `/interno/pedidos/*` y permisos `/interno/permisos/*`. El contrato exporta el nombre de la variable (`ENTORNO_SECRETO`), para que app lea la misma.
- **D12 · Parsers estrictos que copian clave por clave.** Ficha: `id` igual al pedido pedido, `estado` en `ESTADOS_PEDIDO`, `responsable` string o `null`, `falta` ⊆ `NOMBRES_CAMPO`, `solicitantes` lista de strings. Detalle: `campos` solo con claves de `CampoContenido` y valores string. `versiones` con `pedidoId` igual al pedido, `version` y `bytes` enteros ≥ 1 y ≥ 0, `sha256` string, `subidoPor` string, `en` string, y `link` que empieza con `interno:documentos/`. `adjuntos` con `{nombre, tipoMime, bytes}`. Hechos: `clase` `ok` o `cursor_invalido`, `cursor` string o `null`, cada hecho con exactamente las seis claves de `HechoPermisos`, `id` válido según `numeroDeCursor('permisos', …)`, `en` parseable y `accion` una de las dos. Si una sola pieza falla, el resultado es `undefined` (`fuera_de_contrato`). Nunca pasa la ficha a medias. Así, una clave trampa que mande app no sale ni por la API ni en los hechos (mismo patrón que `consulta.ts:85-103` y `lectura/index.ts:34-43`).
- **D13 · `fuenteHechosHttp` rechaza ante cualquier falla.** `LecturaHechos` solo tiene `ok` y `cursor_invalido`, y cambiar `hechos.ts` está fuera de alcance. El error lleva un mensaje fijo (`permisos: <falla>`). `leerNuevos` ya propaga las excepciones de `leerDesde`. Lo que haga Auditoría con eso es del issue de app.
- **D14 · `npm start` sin variables no arranca, y `lectura-memoria.ts` queda.** Lo dice el ticket. `lecturaEnMemoria` lo siguen usando los tests (`ayudas.ts`), y CA-P21 pide al menos 5 archivos en `src`. CA-P4 «datos ficticios» se reescribe contra el app falso (sección 4).
- **D15 · App falso en `api-permisos/test/app-falso.ts`.** Un `node:http` en el puerto 0 que sirve las rutas del contrato sobre `FICHAS` y `DETALLE_P0004`, y responde 404 si `verificarFirma(header, secreto, método, req.url)` del contrato no da `'valida'` (Q3; antes comparaba el secreto con `!==`). Para los casos de falla se puede configurar con `modo`: `caido` (cerrado), `lento` (no contesta), `basura` (200 no JSON), `trampa` (ficha con claves extra). Registra, por request, el método, la ruta, el header de firma, el resultado de verificarla al recibir y los headers crudos, para verificar que la firma valida y que el secreto no viaja. El E2E del ticket hace spawn de `src/main.ts` real contra este app. Solo datos ficticios `empresa.test`, y nada sale de `127.0.0.1`.
- **D16 · `GET /pedidos/{id}/estado` sigue sin pedir el detalle.** `consultarEstado` no llama a `contenido`, y `consultarPedido` lo llama solo si el rol ve `contenido` o `adjuntos` (`consulta.ts:72-73`). Los otros roles generan una sola llamada a app. No cambia nada.
- **D17 · La firma completa vive en el contrato (Forma 2 de §1b); los receptores solo llaman `verificarFirma`.** `servicios.ts` exporta `CABECERA_FIRMA`, `VENTANA_FIRMA_S`, `VerificacionFirma`, `firmarPedido` y `verificarFirma`, y deja de exportar `CABECERA_SECRETO`. El formato, el texto firmado y la decodificación del hex quedan privados. `llamarInterno` firma por dentro, así que `DestinoInterno` (`{url, secreto, tiempoMs?}`), `lecturasHttp`, `fuenteHechosHttp`, `main.ts` y `Dependencias.interno` no cambian de forma. En `api-permisos/src/http.ts` se borran `secretoValido` y el import de `node:crypto`. Prototipo: `/tmp/claude-1001/p32-hmac/firma.ts` usa solo los globales `crypto.subtle`, `TextEncoder` y `Date`, y compila con los `tsconfig` de `app/` y de `front/`.
- **D18 · Header `x-firma-servicio: t=<unix s>,f=<hex>`, con formato estricto.** El valor tiene que cumplir completo `/^t=([1-9]\d{0,11}),f=([0-9a-f]{64})$/`: `t` son segundos Unix, sin signo, sin ceros a la izquierda y con 12 dígitos como mucho; `f` es el HMAC-SHA-256 en hex minúsculas (32 bytes). Si no lo cumple, la firma es inválida y se responde el 404. Prototipo (`run.ts`, caso 4): son inválidos el header ausente, vacío, una lista, en mayúsculas, con espacios alrededor, con otro orden (`f=…,t=…`), con un campo de más, `t` negativo, decimal, en notación científica o con ceros a la izquierda, y `f` de 63 caracteres. El header repetido llega de `node:http` como `"<v1>, <v2>"` (caso 7): no cumple el formato y es inválido. Sin ceros a la izquierda, cada `t` tiene una sola escritura, así que el texto firmado es el mismo con el que firmó el emisor.
- **D19 · Qué se firma: `v1\n<MÉTODO>\n<ruta con query tal como viaja>\n<t>`, en UTF-8, con HMAC-SHA-256 y como clave los bytes UTF-8 de `SECRETO_SERVICIOS`.** `v1` permite cambiar el formato más adelante sin ambigüedad. El emisor firma el `href` sin fragmento y sin el origen de la URL (no `pathname + search`: con query vacía, `search` es `""` pero el `?` viaja; hallazgo del review) que efectivamente pide (`u = new URL(ruta, d.url)`), no la `ruta` que recibe: prototipo (caso 6), `rutaFicha('..')` da `/interno/pedidos/../ficha` y `new URL` la normaliza a `/interno/ficha`, que es lo que llega en `req.url`. En los demás casos probados (`P-0004`, `a/b`, `ñ x`, `%2e%2e` y `?desde=permisos%3A3`) la ruta firmada, la pedida y `req.url` coinciden byte a byte. El receptor verifica sobre `req.url` crudo, sin decodificar ni normalizar, y con el método recibido. No se firma el host (un proxy `https://` lo puede cambiar, y D11 ya separa las direcciones por ruta) ni un cuerpo (no hay: todo es `GET`). Prototipo (caso 2): cambiar el método, la ruta, la query, `t` o el secreto da `'invalida'`.
- **D20 · Ventana: `|ahora − t| ≤ 60` s, hacia atrás y hacia adelante (`VENTANA_FIRMA_S = 60`).** «Por poco tiempo», según el dueño. 60 s cubre la latencia (el pedido dura 2 s como mucho, D6) y un desfase de relojes con NTP, que entre máquinas sincronizadas es de menos de un segundo, sin depender de un reloj compartido. Hacia adelante se acepta lo mismo porque el reloj del emisor puede ir adelantado. Prototipo (caso 3): `t ± 60` válido y `t ± 61` inválido. `ahora` es `Math.floor(Date.now() / 1000)` y `verificarFirma` lo acepta como parámetro opcional para testear los bordes sin relojes falsos. Si los relojes difieren más de 60 s, el receptor responde 404 y el emisor ve `rechazado` (permisos avisa `api-permisos: app rechazó la consulta`). Lo documenta el README.
- **D21 · Sin protección contra repetición dentro de la ventana.** Todos los pedidos internos son `GET` de solo lectura. Repetir una firma capturada solo vuelve a pedir esa misma ruta con esa misma query durante lo que quede de los 60 s. Para capturarla hay que leer el tráfico (loopback o `https://`, Q1), y quien lo lee también ve la respuesta, así que repetirla expone como mucho lo que haya cambiado en esos segundos (en hechos, los hechos nuevos posteriores a ese mismo cursor). Rechazar repeticiones pide un estado nuevo en cada receptor (las firmas vistas en los últimos 60 s), que app también tendría que llevar, y se pierde al reiniciar. El pedido del dueño («sirve solo para ese pedido y por poco tiempo») acepta que la firma se pueda reusar dentro de la ventana. Un test lo deja fijado: la misma firma reusada dentro de la ventana vuelve a dar 200.
- **D22 · `crypto.subtle.verify` compara en tiempo constante en las versiones de Node que pide el repo.** Fuente: `src/crypto/crypto_hmac.cc`, `HmacTraits::EncodeOutput`, modo `Verify`: `out->size() == params.signature.size() && CRYPTO_memcmp(out->data(), params.signature.data(), out->size()) == 0`. `CRYPTO_memcmp` es la comparación en tiempo constante de OpenSSL. Revisado en los tags v24.23.0 (la versión local), v26.0.0 y `main`. En v22.0.0, v22.22.0, v24.0.0 a v24.14.0 y v25.0.0 usaba `memcmp` común: el cambio entró en v24.15.0. Los paquetes piden `node >= 26` (`engines`), y la versión local tiene el cambio. El largo que se compara antes es público: siempre son 32 bytes, porque D18 exige 64 hex. La verificación no compara nada derivado del secreto con `===`. Prototipo (caso 9): `verify` con una firma de 31 bytes da falso sin lanzar. Costo (caso 8): unos 80 µs por verificación con `importKey`, contra unos 7 µs con `node:crypto`. Por pedido interno es despreciable, así que no se guarda la clave importada (sería estado nuevo).
- **D23 · Las fallas de firmar y verificar no rompen nada.** Con secreto vacío, `importKey` lanza `DataError: Zero-length key is not supported` (caso 5). `leerEntorno` ya lo impide, pero `fuenteHechosHttp` la puede usar app con cualquier valor. Por eso `llamarInterno` atrapa la falla de `firmarPedido` y devuelve `{clase:'falla', falla:'rechazado'}` sin mandar el pedido. Es la misma falla que da un secreto distinto, y `FallaInterna` y `AVISOS_APP` no cambian. `verificarFirma` nunca rechaza: cualquier excepción da `'invalida'`, y el endpoint responde el 404.

## Design Questions

(ninguna abierta)

## Resolved Design Questions

- **Q1 · ¿A qué `URL_APP` acepta mandar el secreto? → A: `http://` solo a loopback (`127.0.0.1`, `[::1]`, `localhost`) y `https://` a cualquier host** (respuesta del dueño, 2026-12-07). Rationale: cierra la fuga del secreto en claro por la red sin atar dónde se despliega app. Patrón: en `leerEntorno`, `url.protocol === 'https:' || (url.protocol === 'http:' && ['127.0.0.1','[::1]','localhost'].includes(url.hostname))`; si no, `api-permisos: URL_APP inválida`. Descartadas: B (solo loopback, ata app a la misma máquina) y C (cualquier http/https, permite fuga por error de configuración). Con Q3 el secreto ya no viaja, pero la regla sigue igual: ahora protege las firmas (que se podrían reusar dentro de la ventana, D21) y los datos de las respuestas (fichas, detalle y hechos).
- **Q2 · ¿Largo mínimo de `SECRETO_SERVICIOS`? → B: cualquier valor no vacío** (respuesta del dueño, 2026-12-07). Rationale: más simple de configurar a mano en la demo. Patrón: vacío o ausente → `api-permisos: falta SECRETO_SERVICIOS`; no hay texto «demasiado corto» ni chequeo de largo. Descartada: A (mínimo 32 caracteres).
- **Q3 · ¿Cómo se autentican los pedidos internos? → HMAC: cada pedido se firma con `SECRETO_SERVICIOS` y el secreto nunca viaja** (decisión del dueño, 2026-12-07, en la misma PR #36). Rationale: una firma capturada sirve solo para ese pedido (método, ruta con query) y por poco tiempo, y el secreto no queda expuesto en tránsito ni en un proxy que registre headers. Aplica a las dos direcciones (permisos → app para ficha y detalle; app → permisos para hechos). Lo demás sigue: sin firma válida, el 404 idéntico a cualquier otro; comparación en tiempo constante; ni el secreto ni las firmas en logs o respuestas; la variable sigue siendo `SECRETO_SERVICIOS` con las reglas de `leerEntorno` (D8). Patrón: `x-firma-servicio: t=<unix s>,f=<hex>`, con la firma completa en el contrato (D17 a D23). Descartadas: el secreto tal cual en `x-secreto-servicio` (lo que estaba implementado: una captura vale para siempre y para cualquier ruta) y TLS mutuo (pide una CA, certificados por servicio y rotarlos, y no sirve en loopback por `http://`, que Q1 permite).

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
  // url = req.url crudo (D19); el || corta antes de verificar si el método o interno ya fallan
  if (req.method !== 'GET' || interno === undefined || (await verificarFirma(req.headers[CABECERA_FIRMA], interno.secreto, 'GET', url)) !== 'valida') { noEncontrado(res); return; }
  const query = url.split('?')[1];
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

**Prototipo de Q3 (descartable, fuera del repo):** `/tmp/claude-1001/p32-hmac/firma.ts` (la firma tal como iría en el contrato: sin imports, sin la palabra `boolean`; compila con los `tsconfig` de `app/` y de `front/`) y `run.ts` (casos 1 a 9 citados en D18 a D23: interoperabilidad con `createHmac`, campos firmados, bordes de la ventana, formatos inválidos, secreto vacío, ruta firmada contra `req.url`, header repetido, costo, firma de otro largo). Fuente de Node para D22: `crypto_hmac.cc` de v24.23.0, v26.0.0 y `main` (con `CRYPTO_memcmp`) y de v22.0.0, v22.22.0, v24.0.0, v24.14.0 y v25.0.0 (con `memcmp`), bajados de `raw.githubusercontent.com/nodejs/node/<tag>/src/crypto/crypto_hmac.cc`.
