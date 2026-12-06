---
task: issue-14-recepcion-gmail
type: design-discussion
repo: legales-pedidos
branch: agent/issue-14-intake-recepcion-real-desde-gmail-legale-u9zm
sha: d02824c
---

# Design discussion · recepción real desde Gmail (`legales@`) por historial (#14)

## Summary of change request

Dos comandos nuevos en `intake/`:

- `npm run autorizar-gmail`: hace una sola vez el consentimiento OAuth de la cuenta `legales@`, en una app interna del Workspace con scope `gmail.readonly`, y guarda el refresh token fuera del repo.
- `npm run recibir`: lee los mails nuevos del buzón desde el último `historyId` guardado (`history.list` + `messages.get` en formato `raw`) y los pasa por el mismo `leerCorreo` que los `.eml`, con `archivo = gmail:<id>`. Después los procesa con el store de #13 en una tanda atómica que también guarda el cursor, e imprime el `resumen()`. Corre una vez (`--una-vez`) o en bucle con un intervalo.

Además: reintentos con backoff, resincronización acotada si el `historyId` venció, y ningún contenido ni secreto en logs, errores, tests ni repo. Los tests corren sin red, con un buzón falso; uno de ellos prueba la equivalencia con los 12 `.eml` de la demo. El README explica la configuración.

## Current State

- Los pedidos reales llegan al buzón `legales@` y nadie los lee automáticamente. El Intake solo procesa una carpeta de archivos de demo (`npm start`).
- El estado persistente de #13 existe (base SQLite fuera del repo, tandas atómicas, cursores por fuente), pero ningún conector lo usa. No hay ningún comando que escriba en la base.
- No hay credenciales de Google en ningún lado, ni un procedimiento para pedírselas a IT.

## Desired End State

- Quien opera el Intake crea la app OAuth interna siguiendo el README, corre una vez `npm run autorizar-gmail -- --cuenta legales@<dominio> --credenciales <ruta fuera del repo>` y abre en el navegador la URL que se imprime. Si la cuenta autorizada no es la indicada, no se guarda nada.
- `npm run recibir -- --una-vez` en la primera corrida guarda el `historyId` actual y no importa el histórico. Con `--importar <n>` lee los n mensajes más recientes de Recibidos (tope 500). Desde la segunda corrida, cada mail nuevo de Recibidos se convierte en pedido o se asocia a uno existente, exactamente como si fuera un `.eml` de la demo.
- `npm run recibir` sin `--una-vez` repite la lectura cada `--intervalo` segundos (60 por defecto) hasta recibir SIGINT o SIGTERM. Al cortar, cierra la base sin dejar tandas a medias.
- Cada tanda imprime una línea de informe con IDs y cantidades, seguida del `resumen()` del estado acumulado. Un mail que no se puede leer queda como error `gmail:<id>: <motivo>`. Ni la consola ni los errores muestran asuntos, cuerpos, nombres de adjuntos, valores de campos, tokens ni el client secret.
- Si Gmail falla por red o por cuota, se reintenta. Si aun así falla, la tanda no se guarda y el cursor queda donde estaba. En modo bucle se vuelve a intentar en la vuelta siguiente; con `--una-vez` sale con código 1.
- Si el `historyId` venció, se releen los 500 mensajes más recientes de Recibidos (los ya procesados dan `ya_procesado`) y se informa que hubo resincronización y si quedaron mensajes afuera del tope.

## What we're not doing

- Avisos push por Pub/Sub (#15). El bucle con intervalo es el respaldo.
- Leer otras carpetas que no sean Recibidos: enviados, borradores, spam, papelera ni etiquetas propias. No se leen mails que un filtro saca de Recibidos al llegar.
- Revocar tokens desde el sistema, rotar el client secret, ni manejar más de una cuenta. El README indica cómo revocar desde la consola de Google.
- Cuenta de servicio o delegación de dominio (descartado por el ticket).
- Abrir el navegador automáticamente. La URL se imprime y el operador la abre.
- Paralelizar `messages.get` o pedir varios mensajes en un solo pedido HTTP. Se leen de a uno, en serie.
- Varios procesos `recibir` sobre la misma base. Un segundo proceso falla con `SQLITE_BUSY` al escribir la tanda y no corrompe nada (#13 D7), pero no hay un lock propio.
- Cambiar `store.ts` (salvo extraer el chequeo de «ruta dentro del repo», ver D11), `cli.ts`, `reporte.ts`, `resumen.ts`, `lectores/`, `esperado.json` o `.github/workflows/`.
- Retención o cifrado de la base (fuera de alcance desde #13).

## Proposed End State Architecture

### Forma de los datos

Lo que viaja entre Gmail y el store es una sola `Tanda` de #13 (`{ mensajes, errores, cursores: { gmail: historyId } }`) por corrida. Hacia arriba, el comando recibe un `InformeTanda` con IDs y cantidades, y el `Reporte` se sigue armando con `armarReporte` sobre lo que devuelve el store.

### Dos formas consideradas para el límite Gmail ↔ store

**Forma A (elegida): `sincronizar(cliente, destino)` es dueño de la tanda completa.** `fuentes/gmail.ts` lee el cursor del store, recorre todas las páginas de history, baja cada mensaje, lo convierte con `leerCorreo` y llama a `procesarNuevos` una sola vez con el `historyId` final de la respuesta. El 404 lo resuelve adentro: resincroniza y lo informa. El store es el único dueño de dónde quedó el cursor. `gmail.ts` es el único que sabe qué significa (startHistoryId, cuándo vence, cuál guardar). El comando conoce tres cosas: crear el cliente, abrir el store y llamar a `sincronizar`.

**Forma B (descartada): la fuente produce tandas por página y el comando las persiste.** `leerNuevos(cliente, desde): AsyncIterable<{ mensajes, errores, cursor }>` y el comando hace `store.procesarNuevos` por cada página. Problemas:
- El comando tiene que saber que el cursor va en la misma tanda, qué cursor intermedio es válido (el `id` del último registro de la página, que la documentación no garantiza como `startHistoryId`) y qué hacer con el 404. La semántica del cursor queda repartida en dos módulos.
- Partir en páginas hace que el resultado dependa del orden de llegada. El store ordena por `(recibidoEn, idOrigen)` solo dentro de una tanda (#13 D6). Prototipo con los 12 correos de la demo en tandas sucesivas:
  - en orden alfabético da igual que una sola tanda (10 pedidos);
  - en orden inverso da 12, 11 y 10 pedidos con tandas de 1, 2 y 5, contra 10 de referencia.
  Con la Forma A, el orden en que Gmail devuelve los mensajes no importa dentro de una corrida.

Motivo: A deja un dueño por estado y obliga al comando a saber menos. La tanda completa no carga bytes en memoria: cada `raw` se descarta después de `leerCorreo` (el `MensajeEntrante` guarda sha256 y tamaño, no bytes). El atraso que puede acumular está acotado por la vigencia del `historyId` (al menos una semana, research §6). Pasado eso, cae en la resincronización con tope.

### Interfaz del cliente: forma de la API, no de HTTP

`ClienteGmail` devuelve lo mismo que Gmail (ids, `historyId`, `raw` en base64url, `labelIds`), sin auth ni reintentos. Hay dos implementaciones:
- `crearClienteGmail(cred, deps)`, real, sobre `fetch`. Se testea con un `fetch` falso.
- `BuzonFalso`, en los tests: un buzón en memoria con `historyId` creciente, inyección de fallos y vencimiento del cursor.

La decodificación base64url, el filtro por etiqueta y `leerCorreo` viven en `sincronizar`, así que el test de equivalencia con `BuzonFalso` también los cubre.

```mermaid
flowchart LR
  R["recibir.ts (args, bucle, señal, salida)"] -->|crearCliente| H["fuentes/gmail-http.ts<br/>token, reintentos, ErrorGmail"]
  R -->|abrirStore| ST[(store.ts / SQLite)]
  R --> S["fuentes/gmail.ts · sincronizar()"]
  S -->|ClienteGmail| H
  H -->|fetch| G[(Gmail API / oauth2)]
  S -->|leerCorreo gmail:id| L[lectores/correo.ts]
  S -->|"leerCursor · procesarNuevos({mensajes, errores, cursores:{gmail}})"| ST
  R -->|"leerResultado · leerErroresLectura → armarReporte → resumen"| RP[reporte.ts / resumen.ts]
  A["autorizar-gmail.ts"] --> O["fuentes/oauth.ts (PKCE + loopback)"] --> G
  A --> C["fuentes/credenciales.ts (0600, fuera del repo)"]
  R --> C
```

### Firmas TS

```ts
// src/fuentes/gmail.ts: semántica del cursor de Gmail. No importa node:sqlite (solo `import type` de store.ts).
export const FUENTE = 'gmail';
export const TOPE_RECIENTES = 500;
export class HistorialVencido extends Error {}
export interface PaginaHistorial { ids: string[]; historyId: string; siguiente?: string }
export interface MensajeRaw { id: string; labelIds: string[]; raw: string }      // raw: base64url, como lo da Gmail
export interface ClienteGmail {
  historyIdActual(): Promise<string>;                                     // users.getProfile
  historial(desde: string, pagina?: string): Promise<PaginaHistorial>;    // users.history.list; 404 => HistorialVencido
  recientes(cota: number): Promise<{ ids: string[]; hayMas: boolean }>;   // users.messages.list labelIds=INBOX
  mensajeRaw(id: string): Promise<MensajeRaw | null>;                     // users.messages.get format=raw; 404 => null
}
export type Destino = Pick<Store, 'leerCursor' | 'procesarNuevos'>;
export interface InformeTanda {
  modo: 'inicial' | 'incremental' | 'resincronizacion' | 'importacion';
  desde: string | null;
  hasta: string;                  // historyId guardado
  omitidos: number;               // borrados entre history y get, o ya fuera de Recibidos
  hayMas: boolean;                // la resincronización o importación llegó al tope
  entradas: ResultadoEntrada[];   // las de procesarNuevos; [] si no hubo nada que guardar
}
export function sincronizar(c: ClienteGmail, d: Destino, op?: { importar?: number }): Promise<InformeTanda>;

// src/fuentes/gmail-http.ts: transporte. Único lugar que ve tokens.
export type CodigoErrorGmail =
  | 'red' | 'cuota_o_servidor' | 'cuota_diaria'          // transitorios para el bucle
  | 'no_autorizado' | 'refresh_invalido' | 'permiso' | 'http';
export class ErrorGmail extends Error { codigo: CodigoErrorGmail; estado: number | null; transitorio: boolean }
  // message = `Gmail: <codigo> (HTTP <estado>)`; nunca cuerpo de respuesta, URL con token ni reason fuera de la lista
export interface Credenciales { clientId: string; clientSecret: string; refreshToken: string }
export interface DependenciasHttp {
  fetch?: typeof fetch; esperar?: (ms: number, señal?: AbortSignal) => Promise<void>;
  azar?: () => number; señal?: AbortSignal; intentos?: number;   // por defecto 5
}
export function crearClienteGmail(cred: Credenciales, deps?: DependenciasHttp): ClienteGmail;

// src/fuentes/credenciales.ts
export const VARIABLES = { clientId: 'GMAIL_CLIENT_ID', clientSecret: 'GMAIL_CLIENT_SECRET',
  refreshToken: 'GMAIL_REFRESH_TOKEN', archivo: 'GMAIL_CREDENCIALES' } as const;
export class CredencialesInvalidas extends Error {}   // nombra variables y ruta, nunca valores
export function leerCredenciales(ruta: string | undefined, env?: NodeJS.ProcessEnv): Credenciales;
export function leerCliente(ruta: string | undefined, env?: NodeJS.ProcessEnv): Pick<Credenciales, 'clientId' | 'clientSecret'>;
export function guardarCredenciales(ruta: string, c: Credenciales): void;   // fuera del repo, temporal 0600 + rename

// src/fuentes/oauth.ts
export const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
export class AutorizacionFallida extends Error { codigo: string }
export function autorizar(o: {
  clientId: string; clientSecret: string; cuenta: string;
  mostrarUrl: (url: string) => void; fetch?: typeof fetch; espera?: number;   // 300 s por defecto
}): Promise<string>;   // devuelve el refresh token; no escribe nada

// src/rutas.ts (extraído de store.ts, sin cambio de comportamiento)
export function dentroDelRepo(rutaReal: string): boolean;

// src/recibir.ts y src/autorizar-gmail.ts: comandos testeables en proceso
export function recibir(argv: string[], deps?: Partial<DependenciasRecibir>): Promise<number>;        // código de salida
export function autorizarGmail(argv: string[], deps?: Partial<DependenciasAutorizar>): Promise<number>;
// al final de cada archivo: if (import.meta.main) process.exitCode = await recibir(process.argv.slice(2));
```

Flujo de `sincronizar`:
1. `desde = leerCursor('gmail')`.
2. Sin cursor y sin `importar`: `hasta = historyIdActual()` y se hace `procesarNuevos({ mensajes: [], cursores })`.
3. Con cursor: se recorren todas las páginas de `historial(desde)` y se juntan los ids, sin repetir. Para cada id se llama a `mensajeRaw`:
   - `null`, o `labelIds` sin `INBOX`: cuenta como omitido.
   - Si no, se pasa por `leerCorreo('gmail:<id>', Buffer.from(raw, 'base64url'))`. Un `ErrorDeLectura` se convierte en un `ErrorLectura`.
   Al final, una sola llamada `procesarNuevos({ mensajes, errores, cursores: { gmail: <historyId de la última página> } })`. Si no hubo mensajes ni errores y `hasta === desde`, no se escribe.
4. Si llega `HistorialVencido`, o hay `importar` sin cursor: primero `hasta = historyIdActual()`, después `recientes(min(importar ?? 500, 500))`, el mismo paso 3 sobre esos ids, y una sola tanda con `hasta`.

Cualquier otra excepción sale sin escribir, así que el cursor no se mueve.

## Decisiones tomadas

Prototipo descartable en `/tmp/claude-1001/-home-agents--t3-worktrees-legales-pedidos-agent-issue-14-intake-r-b669c87136f1f374/d4bf80c7-019e-4279-9286-a188ccbf286c/scratchpad/proto/`: copia de `intake/src` con `fuentes/gmail.ts`, `fuentes/http.ts` y `fuentes/autorizar.ts` mínimos, `BuzonFalso` y 12 tests, sobre Node 24.23.0. `tsc --noEmit` dio rc=0 y los 12 tests pasaron. Todo sin red externa ni credenciales. El repo no se tocó.

- **D1 · Sin librerías de Google: `fetch` propio.** Hacen falta 4 endpoints GET de Gmail y 2 POST de OAuth (canje y refresh), más SHA-256, random y un servidor HTTP loopback, y todo eso ya viene en Node. `googleapis` y `@googleapis/gmail` agregan 45 paquetes y `google-auth-library` 23 (research §8), en un repo público que maneja secretos. El cliente HTTP del prototipo ocupa unas 60 líneas, con refresh y backoff incluidos. `postal-mime` sigue siendo la única dependencia.
- **D2 · Forma A y tanda = corrida completa.** Ver la arquitectura. El cursor que se guarda es el `historyId` de la última página de `history.list`, que es la fuente documentada para el próximo `startHistoryId` («previous list response»). Evidencia del prototipo:
  - Con los 12 `.eml` servidos en orden alfabético e inverso, y páginas de 1, 5 y 100, el `JSON.stringify(leerResultado())` es igual en todos los casos.
  - Con tandas por página, el orden inverso cambia el resultado (ver Forma B).
  - Releer da 0 entradas.
- **D3 · El cursor no avanza si la tanda no se guardó.** Mensajes, errores y cursor viajan en la misma llamada a `procesarNuevos`, que es todo o nada (#13 D7). Evidencia: un fallo de red en `mensajeRaw('m07')`, con reintentos agotados, deja el cursor igual y 0 pedidos. La corrida siguiente guarda todo y mueve el cursor. Un `ErrorDeLectura` no es un fallo: va a `errores` y el cursor avanza (lo pide el ticket). En el prototipo, un mail sin remitente quedó como `gmail:roto: sin_remitente`.
- **D4 · Qué mensajes se leen: Recibidos.** `history.list` con `labelId=INBOX` y `historyTypes=messageAdded` y `labelAdded`, para no perder un mail que se rescata de spam. Como `labelIds` no está garantizado en los registros de history (research §6), la decisión final usa los `labelIds` de `messages.get`: si no incluye `INBOX`, el mensaje se omite y se cuenta. Leer de más es inofensivo, porque la idempotencia por `idOrigen` absorbe los repetidos. Motivo:
  - Los enviados de `legales@` son respuestas del propio equipo y se volverían pedidos con remitente `legales@`.
  - Spam y papelera son ruido y riesgo de phishing.
  - El ticket pide «los mails nuevos del buzón».
  Si `messages.get` da 404 (mail borrado entre history y get), devuelve `null` y se omite sin error. De la respuesta solo se toman `id`, `labelIds` y `raw`. `snippet` tiene contenido y nunca se propaga.
- **D5 · Resincronización acotada.** Ante `HistorialVencido`, primero se toma `historyIdActual()` (antes de listar, así no se pierde nada de lo que llegue mientras), después `messages.list` con `labelIds=INBOX` y `maxResults=500` (una página, los más recientes), y una tanda con todo. El informe dice `resincronizacion`, `desde`, `hasta`, cantidades y `hayMas`, sin contenido. Motivos de la cota de 500:
  - Es el máximo de una página de `messages.list`.
  - Cuesta unas 30.000 unidades, unos 5 minutos de la cuota de 6.000 por minuto.
  - Un 404 significa que la base quedó al menos días sin leer, y 500 mails cubre semanas del volumen de un equipo de 4 personas.
  Lo que quede afuera se informa con `hayMas: true` («puede haber más»). Es una constante (`TOPE_RECIENTES`). Evidencia: con 12 mensajes ya guardados, 1 nuevo y 1 roto, la resincronización da 12 `ya_procesado`, 1 `procesado` y 1 `error`.
- **D6 · Primera corrida e importación explícita.** El ticket ya fija la primera corrida sin cursor: guarda el `historyId` actual y no importa nada. `--importar <n>`, con n entero entre 1 y 500, reusa el camino de D5 con cota n y solo vale sin cursor. Con cursor es un error de uso (código 1), para que nadie crea que reimporta. No se agrega otro camino para el histórico.
- **D7 · Reintentos en el transporte, no en `sincronizar`.** `crearClienteGmail` reintenta en estos casos:
  - error de red (`fetch` lanza) o timeout de 30 s;
  - 429;
  - 500, 502, 503 y 504;
  - 403 con reason `rateLimitExceeded` o `userRateLimitExceeded`.
  El backoff es exponencial (1, 2, 4, 8 s, más un jitter de 0 a 1 s) y son 5 intentos en total (research §6). Un 401 refresca el access token una vez y repite; un segundo 401 da `no_autorizado`. El refresh con `invalid_grant` da `refresh_invalido`, con el mensaje «volvé a correr npm run autorizar-gmail». 403 `dailyLimitExceeded` da `cuota_diaria`, y otros 403 dan `permiso`, ninguno de los dos se reintenta. El access token vive solo en memoria. `esperar`, `azar` y `fetch` se inyectan, así que los tests no duermen. Evidencia en el prototipo:
  - 429 y luego 503 esperan [1000, 2000] ms y después responden bien.
  - 401 refresca y responde bien; 401 dos veces lanza `no_autorizado`.
  - `invalid_grant` lanza `refresh_invalido`, y ni `message` ni `stack` contienen ningún valor de las credenciales.
  - 403 `dailyLimitExceeded` no espera nada.
  - 5 respuestas 500 con «Asunto: NDA con Acme» en el cuerpo dan el mensaje exacto `Gmail: cuota_o_servidor (HTTP 500)`.
  `codigo` sale de una lista cerrada: un reason desconocido da `http` y nunca se copia el texto de Google.
- **D8 · Credenciales.** Cada valor sale de su variable (`GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`) y, si no está, del archivo JSON `{clientId, clientSecret, refreshToken}` indicado por `--credenciales` o `GMAIL_CREDENCIALES`. No hay ruta por defecto, igual que con `INTAKE_BASE` (#13 D10). Al leer el archivo:
  - si está dentro del repo, se rechaza;
  - si no es un archivo regular, se rechaza;
  - si tiene bits de grupo u otros (`mode & 0o077`), se rechaza con «permisos demasiado abiertos, usá chmod 600».
  Si falta algún valor, `CredencialesInvalidas` nombra las variables y la ruta, nunca los valores.
- **D9 · Dónde vive el refresh token tras autorizar.** Solo en el archivo de credenciales. `autorizar-gmail` lo escribe en un temporal creado con `wx` y `0600` en la misma carpeta y después lo renombra, así nunca queda un archivo a medias ni con permisos abiertos. Nunca lo imprime: el ticket prohíbe secretos en logs, y la terminal y su historial lo son. Quien prefiera variables de entorno copia el valor del archivo a su gestor de secretos (README). Evidencia: en el prototipo el archivo queda en `600` y con `state` distinto no se escribe nada ni se llama al endpoint de token.
- **D10 · Flujo de autorización.** PKCE S256 (verifier de 64 caracteres) y `state` aleatorio. El servidor HTTP escucha en `127.0.0.1`, puerto 0, y el `redirect_uri` es `http://127.0.0.1:<puerto>` (research §7). La URL lleva `login_hint=<cuenta>` y se imprime; el navegador no se abre solo. La espera máxima es de 5 minutos. La página de respuesta es un texto fijo que no repite ningún parámetro. Antes de devolver el token se valida:
  - `state` igual;
  - sin `error` (`access_denied` da `consentimiento_rechazado`);
  - el canje responde bien y trae `refresh_token`;
  - `scope` es exactamente `gmail.readonly`; si hay más scopes, se rechaza y falla cerrado;
  - `getProfile.emailAddress` es igual a `--cuenta`, sin distinguir mayúsculas.
  Esto último evita autorizar por error una casilla personal, que `docs/decisiones.md` prohíbe leer. El prototipo hace el «navegador» con un `fetch` real a `127.0.0.1`, que es local y no sale a la red, y le inyecta el `fetch` de token.
- **D11 · Un solo dueño de «dentro del repo».** Las 6 líneas de `abrirStore` que comparan `realpath` con la raíz del repo pasan a `src/rutas.ts`, y las usan `store.ts` y `credenciales.ts`. El comportamiento de `store.ts` no cambia y lo cubren sus tests actuales (CA-S2, rutas dentro del repo y symlinks).
- **D12 · Reporte sin romper CA-S16.** Lo arma `recibir.ts`, que no está en la lista de CA-S16 (`intake.ts`, `cli.ts`, `reporte.ts` y `resumen.ts` no importan `store.ts`). Se arma así: `armarReporte({ mensajesLeidos: Σ pedido.mensajes.length, erroresLectura: store.leerErroresLectura(), resultado: store.leerResultado(), esperado: null })`. El resumen es del **estado acumulado**, coherente con los pedidos y errores, que también son acumulados. Que la suma de `pedido.mensajes` sea igual a los mensajes procesados está verificado: da 19 en la demo completa y 13 en la prueba de resincronización, porque `crearPedido` y `aplicarExistente` agregan cada mensaje a exactamente un pedido (`intake.ts:119`). Las cantidades de la tanda van en la línea de informe previa, por ejemplo:
  `gmail incremental: historyId 1000 -> 1012; 12 leídos (12 procesados, 0 ya procesados, 0 errores), 0 omitidos`.
  En el bucle, una corrida sin mensajes, sin errores y sin resincronización no imprime nada (sería ruido cada 60 s). Con `--una-vez` siempre imprime.
- **D13 · Equivalencia: solo correo, contra el lector de archivos.** `escenario.test.ts` mezcla chat y correo. Los pedidos P-0005, P-0006 y P-0009 nacen de chats y `m06` se fusiona con uno de ellos, así que con solo correo los IDs se corren: el prototipo da 10 pedidos contra 12. El test compara entonces dos cosas:
  1. Cada `MensajeEntrante` que sale de Gmail es `deepEqual` al de `leerBandeja(DEMO)` filtrado por `canal === 'correo'`. Eso cubre hilos, sha256 de adjuntos, fechas y `idOrigen`. El base64url de Node acepta el valor con y sin padding.
  2. `JSON.stringify(store.leerResultado())` es igual a `JSON.stringify(procesarBandeja(correos))`, en orden alfabético e inverso y con páginas de 1, 5 y 100.
  Los 12 tienen Message-ID, así que `archivo` no cambia el `idOrigen`.
- **D14 · Privacidad.** Fuera de `recibir.ts` no hay `console`, y ese archivo imprime solo cuatro cosas:
  - la línea de informe (modo, historyIds, cantidades);
  - el `resumen()`, que ya pasa CA-22;
  - los errores conocidos: `ErrorGmail`, `RutaBaseInvalida`, `BaseIncompatible`, `CredencialesInvalidas` y `AutorizacionFallida`, cuyos mensajes son códigos o rutas;
  - para cualquier otro error, solo `name` y `code`, nunca `message` ni `stack`.
  `privacidad.test.ts` suma dos casos:
  - `recibir --una-vez` en proceso, con `BuzonFalso` que sirve los 12 correos y un mail roto, sobre una base temporal. Captura stdout y stderr y verifica que no aparezcan las `cadenasSensibles` ni los valores ficticios de las credenciales y del access token.
  - `autorizar-gmail` con `fetch` falso: la salida no tiene el refresh token, el código ni el client secret.
  Un test aparte busca en `src/` y `test/` prefijos de secretos reales de Google (`ya29.`, `1//0`, `GOCSPX-`, `.apps.googleusercontent.com`).
- **D15 · Flags.**
  - `recibir`: `[--una-vez] [--intervalo <s>] [--base <ruta>] [--credenciales <ruta>] [--importar <n>]`, con `parseArgs` estricto como `cli.ts`. `--base` se resuelve con `resolverRutaBase` (o `INTAKE_BASE`). `--intervalo` es entero entre 10 y 3600, 60 por defecto, y combinado con `--una-vez` es un error de uso. Un uso inválido imprime el uso por stderr y sale con 1.
  - `autorizar-gmail`: `--cuenta <email>` obligatorio y `--credenciales <ruta>` (o `GMAIL_CREDENCIALES`).
  - Scripts nuevos en `package.json`: `"recibir": "node src/recibir.ts"` y `"autorizar-gmail": "node src/autorizar-gmail.ts"`.
- **D16 · Bucle, errores y señal.** La espera entre vueltas arranca cuando termina la tanda; no hay vueltas solapadas.
  - Un `ErrorGmail` transitorio (`red`, `cuota_o_servidor`, `cuota_diaria`) imprime una línea por stderr y se reintenta en la vuelta siguiente.
  - Cualquier otro error (`refresh_invalido`, `no_autorizado`, `permiso`, `BaseIncompatible`, `SQLITE_BUSY`, desconocidos) corta con código 1.
  - SIGINT o SIGTERM (`process.once`) abortan un `AbortController`. La señal llega al `fetch` (junto con el timeout, `AbortSignal.any`) y a `esperar` (`setTimeout` de `node:timers/promises` con `signal`). Una tanda en curso se aborta sin escribir, porque es atómica. Después se cierra el store, se imprime «Corte: se guardó hasta la última tanda completa» y se sale con 0. Una segunda señal mata el proceso con el comportamiento por defecto.
  - El store se abre una vez por proceso. El cliente se crea una vez y el access token queda en memoria.
- **D17 · Comandos testeables sin spawn y sin red.** `recibir(argv, deps)` y `autorizarGmail(argv, deps)` devuelven el código de salida y reciben inyectados `env`, `salida`, `error`, `crearCliente`, `esperar`, `señal` y `fetch`. Cada archivo termina con `if (import.meta.main) …`. Probado en Node 24.23.0: `import.meta.main` es `true` al ejecutar el archivo y `false` al importarlo, y `@types/node` 26.6.11 lo declara (`web-globals/importmeta.d.ts`). Los errores de uso y de credenciales faltantes se prueban además con `spawnSync`, como `cli.test.ts`; terminan antes de cualquier `fetch`.
- **D18 · Node y TS.** Solo sintaxis borrable: clases sin parameter properties y uniones de strings en vez de enums, como el resto de `src/`. `engines` no cambia y no hay dependencias nuevas.

## Design Questions

Ninguna abierta. El ticket fija scope, tipo de app, ubicación de las credenciales, `archivo`, cursor y primera corrida. Lo demás se resolvió con el prototipo o se deduce del ticket, de `docs/decisiones.md` y de #13. El valor más cercano a una decisión de producto es la cota de resincronización (500, D5). El ticket ya pide que sea acotada e informada, y el número es una constante fácil de cambiar.

## Resolved Design Questions

(vacío)

## Patterns to follow

**Comando.** Hoy (`intake/src/cli.ts:12-23, 58`): `parseArgs` estricto, `null` si el uso es inválido, y un `await main(...)` en el nivel superior. Propuesto: lo mismo, pero devolviendo el código de salida y con las dependencias inyectadas.
```ts
export async function recibir(argv: string[], deps: Partial<DependenciasRecibir> = {}): Promise<number> {
  const d = { ...depsReales(), ...deps };
  const args = leerArgumentos(argv);            // null => d.error(USO); return 1
  const store = abrirStore(resolverRutaBase(args.base, d.env));
  try {
    const cliente = d.crearCliente(leerCredenciales(args.credenciales, d.env), d.señal);
    do {
      const inf = await sincronizar(cliente, store, { importar: args.importar });
      if (args.unaVez || hayAlgo(inf)) { d.salida(lineaInforme(inf)); d.salida(resumen(reporteDe(store))); }
    } while (!args.unaVez && await esperarVuelta(d, args.intervalo));
    return 0;
  } finally { store.cerrar(); }
}
if (import.meta.main) process.exitCode = await recibir(process.argv.slice(2));
```

**Error de lectura sin cortar.** Hoy (`intake/src/bandeja.ts:113-120`):
```ts
try { mensajes.push(await leer()); }
catch (e) { if (!(e instanceof ErrorDeLectura)) throw e; errores.push({ archivo, motivo: e.motivo }); }
```
Propuesto en `sincronizar`, igual con `archivo = gmail:<id>`:
```ts
const archivo = `gmail:${m.id}`;
try { mensajes.push(await leerCorreo(archivo, Buffer.from(m.raw, 'base64url'))); }
catch (e) { if (!(e instanceof ErrorDeLectura)) throw e; errores.push({ archivo, motivo: e.motivo }); }
```

**Tanda con cursor.** README de #13: `store.procesarNuevos({ mensajes, errores, cursores: { gmail: nuevoCursor } })`, una sola llamada por corrida y nunca un cursor aparte.

**Tests.**
- `node:test` + `assert/strict`. Bases en `mkdtemp(join(tmpdir(), 'gmail-'))` con `try/finally store.cerrar()` (como `test/store.test.ts`).
- Datos ficticios `@empresa.test` con `eml()` de `test/ayudas.ts`.
- `BuzonFalso` en `test/buzon-falso.ts`, con:
  - `agregar(id, bytes, labelIds)`;
  - `historyId` creciente;
  - `porPagina`;
  - `minimoValido`, para provocar el 404;
  - `fallarEn`;
  - registro de llamadas.
- `fetch` falso como guion de `Response` (prototipo `test/http.proto.test.ts`) y `esperar` que solo anota los ms.
- Equivalencia con `JSON.stringify` igual, como CA-23 en `escenario.test.ts`.
