---
task: issue-14-recepcion-gmail
type: spec-funcional
repo: legales-pedidos
fuentes: ticket.md, 02-research-recepcion-gmail.md, 03-design-discussion-recepcion-gmail.md (D1–D18, sin preguntas abiertas)
---

# Spec funcional: recepción real desde Gmail (`legales@`) por historial (#14)

Comportamiento observable de dos comandos nuevos de `intake/`: `npm run autorizar-gmail` y `npm run recibir`. Son de consola y no tienen UI, así que no aplican anchos de pantalla.

**Numeración.** Los CA de este issue usan el prefijo `CA-G`. Siguen vigentes `CA-1…CA-24` de #6 y `CA-S1…CA-S19` de #13, que nombran tests existentes. Si algo no coincide, la precedencia es: [03-design-discussion](03-design-discussion-recepcion-gmail.md) > [02-research](02-research-recepcion-gmail.md) > [ticket](ticket.md).

**Datos.** Todos ficticios, con dominio `@empresa.test`: buzón `legales@empresa.test`, Laura Gómez `laura.gomez@empresa.test`, Martín Ruiz `martin.ruiz@empresa.test`, Sofía Paz `sofia.paz@empresa.test`. Empresas: Acme Logística S.A., Beta Transportes S.A. y Limpiezas Sur S.R.L. Credenciales de prueba con valores que no se parecen a los reales: client id `id-cliente-de-prueba`, client secret `secreto-de-prueba-no-real`, refresh token `refresh-de-prueba-no-real`, access token `acceso-de-prueba-no-real`, código de autorización `codigo-de-prueba`. Las bases y los archivos de credenciales de los tests viven en carpetas `mkdtemp` del sistema, nunca dentro del repo. Ningún test usa la red (salvo el loopback del flujo de autorización en `127.0.0.1` y el test de bind, que intenta conectar a `127.0.0.2`, también loopback), credenciales reales ni mails reales.

## Vocabulario

- **Buzón:** la casilla `legales@` en Google Workspace. **Recibidos:** su etiqueta `INBOX`.
- **Cursor:** el `historyId` de Gmail guardado en la base del Intake con la fuente `gmail` (`store.leerCursor('gmail')`).
- **Corrida:** una llamada a la sincronización. Lee de Gmail todo lo nuevo y lo guarda en **una** tanda de #13 (mensajes, errores de lectura y cursor, todo o nada).
- **Vuelta:** en modo bucle, una corrida más la espera del intervalo.
- **Omitido:** un id que aparece en el historial pero cuyo mensaje ya no está en Recibidos (enviado, spam, papelera, otra etiqueta) o fue borrado antes de bajarlo.
- **Archivo de credenciales:** JSON `{ "clientId", "clientSecret", "refreshToken" }` fuera del repo, con permisos `0600`.

## Reglas

1. **Una corrida, una tanda.** Todo lo leído en una corrida (de todas las páginas del historial) se guarda junto con el nuevo cursor en una sola llamada a `procesarNuevos`. Si la corrida falla antes de guardar, no se guarda nada y el cursor queda donde estaba.
2. **Cursor.** El cursor que se guarda es el `historyId` de la última página del historial (incremental) o el `historyId` actual tomado **antes** de listar (primera corrida, importación, resincronización).
3. **Mismo parser.** Cada mensaje pasa por el `leerCorreo` de los `.eml` con `archivo = gmail:<id del mensaje>`. Un mail ilegible queda como error de lectura y no frena el cursor.
4. **Sin contenido ni secretos en la salida.** Consola, errores y resumen llevan solo IDs, `historyId`, cantidades, códigos, rutas y nombres de variables. Nunca asuntos, cuerpos, nombres de adjuntos, valores de campos, `snippet`, tokens ni el client secret.

## Criterios de aceptación

### Autorización (`npm run autorizar-gmail`)

**CA-G1 · La autorización usa PKCE en loopback y no abre el navegador.**
Dado `autorizar-gmail --cuenta legales@empresa.test --credenciales <tmp>/gmail.json` con client id y secret disponibles, cuando arranca, entonces:
- imprime por stdout una línea que nombra la cuenta y la espera máxima de 5 minutos, y en la línea siguiente una URL `https://accounts.google.com/o/oauth2/v2/auth` con `client_id`, `redirect_uri=http://127.0.0.1:<puerto>`, `response_type=code`, `scope=https://www.googleapis.com/auth/gmail.readonly`, `code_challenge` (SHA-256 en base64url de un verifier de 64 caracteres), `code_challenge_method=S256`, `state` aleatorio y `login_hint=legales@empresa.test`;
- no abre ningún navegador;
- el servidor local escucha solo en `127.0.0.1`. Un pedido al servidor sin `state`, `code` ni `error` (por ejemplo `/favicon.ico`) recibe 404 y no corta la espera.

**CA-G2 · Autorización correcta: guarda el archivo `0600` sin mostrar secretos.**
Dado que el navegador vuelve al loopback con el `state` correcto y `code=codigo-de-prueba`, y que Google responde al canje con `refresh_token`, `scope` exactamente igual a `gmail.readonly` y un perfil cuyo `emailAddress` es `Legales@Empresa.test` (las mayúsculas no importan), cuando termina, entonces:
- el canje se pidió con `code`, `code_verifier` (el verifier cuyo SHA-256 es el `code_challenge` de la URL), `grant_type=authorization_code` y el mismo `redirect_uri`;
- el archivo de credenciales queda con modo `0600` y contiene `clientId`, `clientSecret` y `refreshToken`. Si ya existía, se reemplaza entero. En la carpeta no queda ningún temporal;
- la página que ve el navegador es un texto fijo que no repite ningún parámetro de la URL;
- stdout termina con `Autorización guardada en <ruta> (permisos 0600). Ya podés correr npm run recibir.` y el código de salida es 0.

**CA-G3 · Autorización rechazada: no guarda nada.**
En cada uno de estos casos el comando imprime por stderr `Autorización fallida: <código>`, sale con 1 y el archivo de credenciales queda como estaba (no se crea, o conserva sus bytes):

| Caso | Código | Además |
|---|---|---|
| el loopback recibe otro `state` | `state_distinto` | no se llama al endpoint de token |
| `error=access_denied` | `consentimiento_rechazado` | no se llama al endpoint de token |
| otro `error` | `error_de_google` | |
| sin `code` | `sin_codigo` | |
| el canje responde no-2xx | `canje_rechazado` | |
| el canje no se puede pedir (error de red) | `red` | |
| el canje no trae `refresh_token` | `sin_refresh_token` | |
| `scope` distinto de `gmail.readonly` o con scopes de más | `scope_distinto` | |
| el perfil responde no-2xx | `perfil_fallido` | |
| `emailAddress` distinto de `--cuenta` | `cuenta_distinta` | el mensaje no muestra la dirección autorizada |
| pasan 5 minutos sin respuesta | `tiempo_agotado` | |

**CA-G4 · Uso y destino de `autorizar-gmail`.**
- Dado `autorizar-gmail` sin `--cuenta`, con `--cuenta` sin `@`, con una opción desconocida o con un argumento posicional, cuando se ejecuta, entonces imprime `Uso: npm run autorizar-gmail -- --cuenta <email> [--credenciales <ruta>]` por stderr, nada por stdout y sale con 1.
- Dado que no hay `--credenciales` ni `GMAIL_CREDENCIALES`, entonces sale con 1 y stderr nombra `--credenciales` y `GMAIL_CREDENCIALES`.
- Dado un destino dentro del repo, en una carpeta que no existe o que existe y no es un archivo regular, entonces sale con 1 con la ruta en el mensaje, **antes** de imprimir la URL o abrir el servidor, y no crea nada.
- Dado que faltan client id o client secret en las variables y en el archivo, entonces sale con 1 y stderr nombra `GMAIL_CLIENT_ID` y/o `GMAIL_CLIENT_SECRET` y la ruta, sin abrir el servidor.

### Credenciales

**CA-G5 · De dónde salen las credenciales.**
- Dado `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET` y `GMAIL_REFRESH_TOKEN` definidas, cuando se leen las credenciales, entonces se usan esas y el archivo no se lee (aunque la ruta no exista).
- Dada una variable que falta o vale `''`, entonces ese valor sale del archivo indicado por `--credenciales` o, si no hay, por `GMAIL_CREDENCIALES`. Cada variable definida gana sobre el archivo.
- Dado que falta algún valor y no hay ruta, o el archivo tampoco lo trae, entonces lanza `CredencialesInvalidas` con un mensaje que nombra las variables que faltan y la ruta (o `sin archivo`), nunca un valor. No hay ruta por defecto.
- Para `autorizar-gmail` solo hacen falta client id y secret, y un archivo de credenciales que todavía no existe no es un error.

**CA-G6 · Un archivo de credenciales inseguro o roto se rechaza sin mostrar su contenido.**
Dado un archivo de credenciales que:
- queda dentro del repo (por ruta o porque es un enlace simbólico a un archivo del repo),
- no es un archivo regular (por ejemplo, una carpeta),
- tiene permisos para grupo u otros (`0640`, `0644`), o
- no es un objeto JSON, o trae `clientId`, `clientSecret` o `refreshToken` con un valor que no es texto (un campo ausente no es este error: cuenta como faltante, CA-G5),

cuando se leen las credenciales, entonces lanza `CredencialesInvalidas` con la ruta y, según el caso, «queda dentro del repo», «no es un archivo regular», «permisos demasiado abiertos … usá chmod 600» o «no es un JSON válido». El mensaje no contiene ningún fragmento del archivo.

**CA-G7 · El archivo se escribe de forma atómica con `0600`.**
- Dado un destino fuera del repo, cuando se guardan las credenciales, entonces el archivo queda con modo `0600`, con el JSON de los tres valores, y no queda ningún temporal en la carpeta. Si había un archivo, se reemplaza.
- Dado un destino dentro del repo o en una carpeta inexistente, entonces lanza `CredencialesInvalidas` con la ruta y no crea nada.

**CA-G8 · Un solo dueño de «dentro del repo».**
- Dada la raíz del repo, una subcarpeta del repo, una carpeta temporal del sistema y una carpeta hermana cuyo nombre empieza igual que la raíz (`<raíz>-otro`), cuando se pregunta `dentroDelRepo`, entonces da `true`, `true`, `false` y `false`.
- `store.ts` y `credenciales.ts` usan esa función y ninguno calcula la raíz por su cuenta. Los tests CA-S2 de #13 siguen pasando sin cambios.

### Sincronización

**CA-G9 · Primera corrida: guarda el `historyId` actual y no importa el histórico.**
Dada una base sin cursor de `gmail` y un buzón con mensajes, cuando corre la sincronización sin `--importar`, entonces el cursor queda en el `historyId` actual del buzón, no se baja ningún mensaje y el informe es `modo: 'inicial'`, `desde: null`, sin entradas.

**CA-G10 · Corrida incremental en una sola tanda.**
- Dado un cursor y 3 mensajes nuevos en Recibidos que el historial devuelve en 2 páginas, cuando corre la sincronización, entonces se recorren las 2 páginas, los 3 mensajes se guardan en **una** llamada a `procesarNuevos` junto con el cursor, y el cursor nuevo es el `historyId` de la última página. El informe es `modo: 'incremental'` con 3 entradas `procesado`.
- Dado que no hay nada nuevo y el `historyId` no cambió, entonces no se escribe nada en la base y el informe tiene 0 entradas y `desde === hasta`.
- Dado que el `historyId` avanzó sin mensajes de Recibidos (por ejemplo, un enviado), entonces se guarda solo el cursor y el informe cuenta 1 omitido.

**CA-G11 · Solo se leen los mensajes de Recibidos.**
Dados mensajes nuevos con etiquetas `SENT`, `SPAM`, `TRASH` y uno borrado entre el historial y la bajada (Gmail da 404), cuando corre la sincronización, entonces ninguno se procesa, no son errores y cada uno cuenta como omitido. Un id que aparece dos veces en el historial (llegó y después se le agregó `INBOX`) se baja una sola vez. El historial se pide filtrado por `INBOX` con los tipos `messageAdded` y `labelAdded`.

**CA-G12 · Cursor vencido: resincronización acotada e informada.**
Dada una base con los 12 correos de la demo guardados y un cursor que Gmail ya no acepta (404), y en el buzón 1 mail nuevo y 1 ilegible, cuando corre la sincronización, entonces:
- primero se toma el `historyId` actual y después se listan los 500 mensajes más recientes de Recibidos (en ese orden);
- todo se guarda en una tanda con ese `historyId` como cursor: 12 `ya_procesado`, 1 `procesado` y 1 `error`;
- el informe es `modo: 'resincronizacion'`, con `desde` = el cursor vencido, y `hayMas` dice si había más mensajes que el tope. No contiene contenido.

**CA-G13 · Importación explícita del histórico (`--importar <n>`).**
- Dada una base sin cursor y 3 mensajes en Recibidos, cuando corre con `importar: 2`, entonces lee los 2 más recientes, guarda como cursor el `historyId` tomado antes de listar, y el informe es `modo: 'importacion'` con `hayMas: true`.
- Dada una base con cursor, cuando corre con `importar`, entonces lanza `ImportacionConCursor` sin hacer ningún pedido a Gmail y sin escribir.
- En modo bucle, `--importar` se aplica solo a la primera vuelta: las siguientes son incrementales y no dan error.

**CA-G14 · Lectura con el mismo parser que los `.eml`.**
- Dado un mail nuevo sin remitente, cuando corre la sincronización, entonces queda como error de lectura `{ archivo: 'gmail:<id>', motivo: 'sin_remitente' }`, el cursor avanza igual y el resumen lo muestra como `gmail:<id>: sin_remitente`.
- Dado un mail sin `Message-ID`, entonces su `idOrigen` es `eml:gmail:<id>`.
- El `raw` de Gmail (base64url) se decodifica con o sin padding.

**CA-G15 · Idempotencia por `idOrigen`.**
Dado un mail ya procesado que vuelve a aparecer en el historial (por ejemplo, se le saca y se le vuelve a poner `INBOX`), cuando corre la sincronización, entonces da `ya_procesado` y el resultado acumulado no cambia.

**CA-G16 · Un error a mitad de la corrida no guarda nada.**
Dado un cursor y 12 mensajes nuevos, y que bajar el séptimo falla después de agotar los reintentos, cuando corre la sincronización, entonces lanza ese error, el cursor sigue igual y la base no tiene pedidos ni errores de lectura nuevos. Cuando se corrige el fallo, la corrida siguiente guarda los 12 y mueve el cursor.

### Transporte (Gmail API sobre `fetch`)

**CA-G17 · Pedidos a Gmail y al endpoint de token.**
- El cliente pide el perfil, el historial, la lista de recientes y cada mensaje con `format=raw` a `https://gmail.googleapis.com/gmail/v1/users/me/…`, con `authorization: Bearer <access token>`.
- El access token se obtiene con `grant_type=refresh_token` en `https://oauth2.googleapis.com/token` en el primer pedido y se reusa en los siguientes: dos pedidos seguidos hacen un solo canje.
- De `messages.get` solo se toman `id`, `labelIds` y `raw`: el `snippet` de la respuesta no aparece en lo que devuelve el cliente.

**CA-G18 · Reintentos con backoff.**
- Dadas respuestas 429, 500, 502, 503, 504, 403 con reason `rateLimitExceeded` o `userRateLimitExceeded`, un `fetch` que lanza o un timeout de 30 s, cuando se repiten, entonces se reintenta con esperas de 1, 2, 4 y 8 s más un jitter de 0 a 1 s, hasta 5 intentos en total. Si después responde bien, el pedido devuelve eso.
- Agotados los intentos, lanza `ErrorGmail` con código `red` (fallo de red o timeout) o `cuota_o_servidor` (respuestas HTTP).
- Dada una señal de corte ya abortada, o que se aborta durante un pedido o una espera, entonces no se reintenta y el pedido falla enseguida.

**CA-G19 · Errores que no se reintentan.**
- 401: se pide un access token nuevo una vez y se repite el pedido. Un segundo 401 da `no_autorizado`.
- El canje del refresh token responde `invalid_grant`: `refresh_invalido`, con el mensaje que pide volver a correr `npm run autorizar-gmail`. Otro rechazo del canje: `no_autorizado`.
- 403 `dailyLimitExceeded`: `cuota_diaria`, sin esperar. Otros 403: `permiso`. Otro 4xx o una respuesta 2xx sin los campos esperados: `http`.
- 404: en el historial lanza `HistorialVencido`; en `messages.get` devuelve «sin mensaje»; en el perfil o la lista da `http`.

**CA-G20 · Los errores de Gmail son códigos.**
Dado cualquier `ErrorGmail`, cuando se lee su `message`, entonces es exactamente `Gmail: <código>` seguido de ` (HTTP <estado>)` si hubo respuesta (y, para `refresh_invalido`, de `: volvé a correr npm run autorizar-gmail`). El código sale de una lista cerrada: un reason desconocido de Google no se copia. Ni `message` ni `stack` contienen el cuerpo de la respuesta, la URL, el access token ni ningún valor de las credenciales. `transitorio` es `true` solo para `red`, `cuota_o_servidor` y `cuota_diaria`.

### Comando `npm run recibir`

**CA-G21 · Uso inválido.**
Dado `recibir` con una opción desconocida, un argumento posicional, `--intervalo` fuera de 10–3600 o no entero, `--intervalo` junto con `--una-vez`, `--importar` fuera de 1–500 o no entero, o una opción con valor vacío, cuando se ejecuta, entonces imprime `Uso: npm run recibir -- [--una-vez] [--intervalo <segundos>] [--base <ruta>] [--credenciales <ruta>] [--importar <n>]` por stderr, nada por stdout, sale con 1, no crea la base y no hace ningún pedido HTTP.

**CA-G22 · Base o credenciales faltantes.**
- Dado `recibir --una-vez` sin `--base` ni `INTAKE_BASE`, entonces sale con 1 con el mensaje de `RutaBaseInvalida` (nombra `INTAKE_BASE`).
- Dada una ruta de base válida y ninguna credencial de Gmail, entonces sale con 1, stderr nombra `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET` y `GMAIL_REFRESH_TOKEN`, el archivo de la base **no** se crea y no se crea el cliente de Gmail.
- Dado un archivo de credenciales con permisos abiertos, entonces sale con 1 con el mensaje de CA-G6.

**CA-G23 · `--una-vez`: línea de informe y resumen del estado acumulado.**
- Dada una base nueva, cuando corre `recibir --una-vez`, entonces stdout tiene exactamente:
  `gmail inicial: historyId - -> <hasta>; 0 leídos (0 procesados, 0 ya procesados, 0 errores), 0 omitidos`
  seguido del resumen, que empieza con `0 mensajes, 0 pedidos`. Sale con 0.
- Dados después 12 mails nuevos y 1 ilegible, cuando corre otra vez, entonces la línea es
  `gmail incremental: historyId <desde> -> <hasta>; 13 leídos (12 procesados, 0 ya procesados, 1 errores), 0 omitidos`
  y el resumen es `resumen(armarReporte(…))` del **estado acumulado** de la base: `mensajesLeidos` = suma de los mensajes de todos los pedidos, errores de lectura acumulados (incluye `gmail:<id>: sin_remitente`), sin `esperado.json`.
- Si la resincronización o la importación llegaron al tope, la línea termina con `; tope alcanzado: puede haber más mensajes sin leer`.

**CA-G24 · Bucle.**
Dado `recibir` sin `--una-vez`, cuando corre, entonces:
- después de cada vuelta espera `--intervalo` segundos (60 por defecto) contados desde que terminó la tanda, sin vueltas solapadas;
- una vuelta incremental sin entradas no imprime nada; la primera corrida, una resincronización, una importación o una vuelta con entradas imprimen la línea de informe y el resumen;
- un error transitorio (`red`, `cuota_o_servidor`, `cuota_diaria`) imprime por stderr `<mensaje del error>; se reintenta en <intervalo> s` y sigue en la vuelta siguiente;
- cualquier otro error corta con 1;
- la base se abre una sola vez y el cliente de Gmail se crea una sola vez por proceso.

**CA-G25 · Corte por señal.**
Dado `recibir` en bucle, cuando llega SIGINT o SIGTERM (en los tests, la señal de corte inyectada) durante la espera o en medio de una corrida, entonces la corrida en curso no guarda nada (el cursor queda en la última tanda completa), se cierra la base, stdout termina con `Corte: se guardó hasta la última tanda completa` y sale con 0. Una segunda señal termina el proceso con el comportamiento por defecto de Node.

**CA-G26 · Errores y códigos de salida.**
- Dado `recibir --una-vez` y un error transitorio de Gmail que agotó los reintentos, entonces stderr tiene el mensaje del `ErrorGmail` (por ejemplo `Gmail: red`), sale con 1 y el cursor no cambia.
- Dado `--importar` con una base que ya tiene cursor, entonces sale con 1 y stderr dice que `--importar` solo vale en la primera corrida.
- `RutaBaseInvalida`, `BaseIncompatible`, `CredencialesInvalidas` y `ErrorGmail` se muestran con su mensaje. Cualquier otro error se muestra como `Error inesperado: <name>` más ` (<code>)` si tiene un `code` de texto, nunca con su `message` ni su `stack`, y sale con 1.

### Equivalencia con la demo

**CA-G27 · Los 12 correos servidos por Gmail dan lo mismo que leídos de disco.**
Dado un Gmail falso que sirve como `raw` los 12 `.eml` de `fixtures/bandeja-demo/correo/`, cuando se sincroniza, entonces:
- cada `MensajeEntrante` es `deepEqual` al de `leerBandeja(DEMO)` con `canal === 'correo'` (hilos, sha256 de adjuntos, fechas e `idOrigen`), con `raw` con y sin padding;
- con los correos agregados en orden alfabético o inverso y páginas de 1, 5 o 100, `JSON.stringify(store.leerResultado())` es igual a `JSON.stringify(procesarBandeja(correos))` (10 pedidos) y hay 12 entradas `procesado`;
- volver a sincronizar da 0 entradas y deja el cursor igual.

Se compara contra los correos solos, no contra `test/escenario.test.ts` completo: ese escenario mezcla chats que corren los IDs de los pedidos (D13).

### Privacidad y repo

**CA-G28 · La salida de `recibir` no tiene contenido ni secretos.**
Dado `recibir --una-vez` corrido de punta a punta (comando, cliente HTTP real con `fetch` falso, base temporal) sobre los 12 correos de la demo y un mail ilegible, con las credenciales de prueba en variables, más una corrida con un 500 cuyo cuerpo tiene texto de la demo, cuando se juntan stdout y stderr, entonces no contienen ninguna de las cadenas sensibles de `test/privacidad.test.ts` (asuntos, líneas de cuerpo de más de 12 caracteres, nombres de adjuntos, base64, valores de campos), ni las líneas del mail ilegible, ni el `snippet`, ni el client secret, el refresh token o el access token de prueba.

**CA-G29 · La salida de `autorizar-gmail` no tiene secretos.**
Dado `autorizar-gmail` con éxito y con un fallo de canje, cuando se juntan stdout y stderr, entonces no contienen el refresh token, el código de autorización, el client secret ni el access token de prueba.

**CA-G30 · El código no guarda ni imprime secretos por su cuenta.**
- `src/` y `test/` no contienen prefijos de secretos reales de Google: `ya29.`, `1//0`, `GOCSPX-` ni `.apps.googleusercontent.com`.
- `src/fuentes/*.ts` y `src/rutas.ts` no usan `console`.
- `src/fuentes/gmail.ts` no importa `node:sqlite` y de `store.ts` solo importa tipos.
- `intake.ts`, `cli.ts`, `reporte.ts` y `resumen.ts` siguen sin importar `store.ts` (CA-S16).

**CA-G31 · Los tests no usan red ni datos reales.**
- Los archivos de test nuevos de este issue solo tienen direcciones de correo `@empresa.test`.
- Los tests que ejecutan los comandos como proceso (`spawnSync`) pasan un entorno sin ninguna variable `GMAIL_*`, y esos casos terminan antes de cualquier pedido HTTP.
- Los demás tests inyectan el cliente o el `fetch`. Los escenarios del ticket quedan cubiertos: primera corrida (CA-G9), mensajes nuevos (CA-G10), cursor vencido (CA-G12), error a mitad (CA-G16) e idempotencia (CA-G15).

### Documentación, paquete y compatibilidad

**CA-G32 · El README explica la puesta en marcha.**
Dado `intake/README.md`, cuando se lee, entonces tiene una sección «Recepción desde Gmail (`legales@`)» que explica:
- qué pedirle a IT: proyecto de Google Cloud del Workspace, Gmail API habilitada, pantalla de consentimiento **Internal**, cliente OAuth de tipo **Desktop app**, scope `gmail.readonly` y que la cuenta `legales@` pueda autorizar apps internas (Admin console, API controls). Sin cuenta de servicio ni delegación de dominio;
- cómo crear el archivo de credenciales fuera del repo con `chmod 600` y cómo autorizar con `npm run autorizar-gmail -- --cuenta … --credenciales …`;
- las variables `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, `GMAIL_CREDENCIALES` e `INTAKE_BASE`, y que las variables ganan sobre el archivo;
- cómo correr `npm run recibir` con `--una-vez`, `--intervalo`, `--base`, `--credenciales` e `--importar`, la primera corrida, que solo lee Recibidos, la resincronización con tope de 500, la línea de informe, los códigos de salida y el corte con Ctrl+C;
- qué hacer con `refresh_invalido` y cómo revocar el acceso desde la consola de Google;
- que la salida no muestra contenido y que el archivo de credenciales es un secreto.

La sección «Pendiente» marca #14 como hecho y «Estado persistente» deja de decir que la lectura de Gmail queda afuera.

**CA-G33 · Paquete sin dependencias nuevas.**
Dado `intake/package.json`, cuando se lee, entonces tiene los scripts `"recibir": "node src/recibir.ts"` y `"autorizar-gmail": "node src/autorizar-gmail.ts"`, `dependencies` sigue siendo solo `postal-mime`, `devDependencies` y `engines` no cambian, y ningún archivo de `src/` importa `googleapis` ni `google-auth-library`.

**CA-G34 · Lo existente no cambia.**
- Los 213 tests existentes pasan sin modificarse (los únicos archivos de test existentes que se tocan, `privacidad.test.ts` y `docs.test.ts`, solo reciben tests nuevos).
- `npm start` imprime lo mismo que antes.
- No cambian `src/cli.ts`, `src/reporte.ts`, `src/resumen.ts`, `src/intake.ts`, `src/lectores/`, `fixtures/bandeja-demo/esperado.json` ni `.github/workflows/`. `src/store.ts` solo cambia para usar `dentroDelRepo` (CA-G8), sin cambio de comportamiento.
- `npm run typecheck` pasa (sintaxis borrable: sin `enum` ni parameter properties).

## Qué queda afuera

- Avisos push por Pub/Sub (#15). El bucle con intervalo es el respaldo.
- Leer otras carpetas que no sean Recibidos, o mails que un filtro saca de Recibidos al llegar.
- Revocar tokens desde el sistema, rotar el client secret o manejar más de una cuenta. El README indica cómo revocar desde Google.
- Cuenta de servicio o delegación de dominio.
- Abrir el navegador automáticamente.
- Paralelizar `messages.get` o usar pedidos batch.
- Varios procesos `recibir` sobre la misma base: el segundo falla al escribir con `SQLITE_BUSY` (#13 D7) y no corrompe nada, pero no hay lock propio.
- Retención o cifrado de la base.
- Cambiar `docs/decisiones.md` (la validación con IT sigue pendiente).
