---
task: issue-14-recepcion-gmail
type: tareas
repo: legales-pedidos
fuentes: 04-spec-funcional-recepcion-gmail.md (CA-G1…CA-G34), 05-spec-tecnica-recepcion-gmail.md (§1–§10), 03-design-discussion-recepcion-gmail.md (D1–D18)
---

# Tareas: recepción real desde Gmail (#14)

Rutas relativas a `intake/` y comandos desde ahí.

**Reglas para todas las tareas:**
- Cada tarea termina con `npm run typecheck && npm test` en verde, además de su comando propio.
- Aplican las restricciones de tests de §9 de la [spec técnica](05-spec-tecnica-recepcion-gmail.md):
  - sin red, salvo el loopback `127.0.0.1` del flujo de autorización;
  - sin credenciales reales;
  - solo direcciones `@empresa.test` y las credenciales de prueba `id-cliente-de-prueba`, `secreto-de-prueba-no-real`, `refresh-de-prueba-no-real`, `acceso-de-prueba-no-real` y `codigo-de-prueba`;
  - bases y archivos en `mkdtemp(join(tmpdir(), 'gmail-'))`, nunca dentro del repo.
- No se tocan `src/cli.ts`, `src/intake.ts`, `src/reporte.ts`, `src/resumen.ts`, `src/tipos.ts`, `src/lectores/`, `test/ayudas.ts`, `fixtures/`, `.gitignore`, `.github/workflows/` ni `docs/`.
- No se modifican los 213 tests existentes. Solo se agregan tests nuevos, también en `privacidad.test.ts` y `docs.test.ts`.
- No hay dependencias nuevas. No se commitea.

**Mails de prueba.** Se arman con `eml()` de `test/ayudas.ts`, con cabeceras y cuerpo en ASCII y sin `Content-Type`. Ejemplo:
```ts
const correo = (id: string, hora = '10:00', de = 'laura.gomez@empresa.test') => eml(
  [`From: ${de}`, 'To: legales@empresa.test', `Date: Mon, 16 Nov 2026 ${hora}:00 +0000`, `Message-ID: <${id}@empresa.test>`, 'Subject: NDA con Acme Logistica S.A.'],
  'Necesito un NDA con Acme Logistica S.A. para evaluar la integracion del sistema de envios.');
const roto = eml(['To: legales@empresa.test', 'Date: Mon, 16 Nov 2026 11:00:00 +0000', 'Message-ID: <roto@empresa.test>', 'Subject: Clausula reservada de prueba'],
  'Texto reservado del mail ilegible de prueba');   // sin From => sin_remitente
```

## Agrupación por implementador

| Grupo | Tareas | Por qué van juntas |
|---|---|---|
| **A (acoplado, un solo implementador, en orden)** | T1 → T2 → T3 → T4 → T5 → T6 → T7 → T8 | Cada tarea usa una interfaz que crea una anterior: T2 usa `dentroDelRepo` (T1); T4 implementa `ClienteGmail` y lanza `HistorialVencido` (T3) e importa `Credenciales` (T2); T5 usa `sincronizar` (T3), `crearClienteGmail`/`ErrorGmail` (T4), `leerCredenciales` (T2) y `BuzonFalso` (T3); T6 usa todo eso y extiende `test/buzon-falso.ts`; T8 usa `autorizar` (T7) y `comprobarDestino`/`leerCliente`/`guardarCredenciales` (T2). T5 y T8 escriben `package.json`; T6 y T8 escriben `test/privacidad.test.ts`. T7 no depende de nadie, pero va en A porque T8 la une con T2. |
| **B** | T9 | Solo `README.md` y `test/docs.test.ts`. Documenta flags, variables, salida y códigos ya congelados en §5 y §7 de la spec técnica; no importa código. **Puede ir en paralelo con A.** |
| Coordinador | T10 | Verificación integral, después de A y B. |

---

## T1 · `dentroDelRepo` en un solo lugar (grupo A)

- **Archivos:** `src/rutas.ts` (crear), `src/store.ts` y `test/rutas.test.ts` (crear).
- **Estado que escribe:** ninguno. Es una refactorización sin cambio de comportamiento.
- **Lee:** spec técnica §2.1; spec funcional CA-G8; diseño D11. En `src/store.ts`, la función `abrirStore`: la línea `const raiz = realpathSync(fileURLToPath(new URL('../../', import.meta.url)))` y la condición `destino === raiz || destino.startsWith(raiz + sep)`.
- **Qué hacer:**
  1. Crear `dentroDelRepo(rutaReal)` en `src/rutas.ts`, que calcula la raíz en cada llamada igual que hoy `store.ts`.
  2. En `store.ts`, reemplazar la condición por `dentroDelRepo(destino)` y borrar `raiz` y los imports sin uso.
  3. El mensaje `La base ${ruta} queda dentro del repo; usá una ruta fuera de él.` y el orden de los chequeos no cambian.
- **Tests nuevos (`test/rutas.test.ts`):**
  - `CA-G8: dentroDelRepo reconoce la raíz y sus subcarpetas y rechaza rutas de afuera, también con prefijo parecido`. Con `raiz = realpathSync(fileURLToPath(new URL('../../', import.meta.url)))`: `raiz` y `join(raiz, 'intake', 'x.json')` dan `true`; `realpathSync(tmpdir())` y `raiz + '-otro'` dan `false`.
- **CA:** CA-G8 (unit) y CA-G34 (CA-S2 existentes siguen en verde).
- **Verificación:** `node --test test/rutas.test.ts test/store.test.ts test/store.e2e.test.ts && npm run typecheck && npm test` (213 + 1).
- **Depende de:** nada.

## T2 · Credenciales: lectura, validación y escritura atómica (grupo A, acoplada con T1)

- **Archivos:** `src/fuentes/credenciales.ts` (crear), `test/credenciales.test.ts` (crear) y `test/rutas.test.ts` (agregar 1 test).
- **Estado que escribe:** el archivo de credenciales (temporal `wx` `0600` + `rename`).
- **Lee:** spec técnica §2.2, §4.3 y §6; spec funcional CA-G5, CA-G6, CA-G7 y CA-G8; diseño D8 y D9.
- **Qué hacer:** implementar `Credenciales`, `VARIABLES`, `CredencialesInvalidas`, `rutaCredenciales`, `leerCredenciales`, `leerCliente`, `comprobarDestino` y `guardarCredenciales` exactamente como §4.3, con los mensajes literales de ahí. `JSON.parse` dentro de un `try` que nunca propaga el mensaje original. Sin `console`.
- **Tests nuevos (`test/credenciales.test.ts`):**
  - `CA-G5: cada valor sale de su variable y, si falta, del archivo de --credenciales o GMAIL_CREDENCIALES; sin ruta ni variables lanza CredencialesInvalidas`. Casos:
    - las tres variables definidas y una ruta inexistente: devuelve las variables;
    - solo `GMAIL_CLIENT_ID` definida y el archivo con los tres valores: `clientId` sale de la variable y el resto del archivo;
    - `GMAIL_CREDENCIALES` en lugar del argumento;
    - el argumento gana sobre `GMAIL_CREDENCIALES`;
    - una variable `''` cuenta como faltante;
    - sin nada: el mensaje contiene los tres nombres de variable y `sin archivo`;
    - el archivo sin `refreshToken`: el mensaje nombra `GMAIL_REFRESH_TOKEN` y la ruta, y no contiene `secreto-de-prueba-no-real`.
  - `CA-G5: leerCliente acepta un archivo inexistente si las variables alcanzan`. Además, con un archivo inexistente y sin variables, lanza nombrando `GMAIL_CLIENT_ID` y `GMAIL_CLIENT_SECRET`.
  - `CA-G6: un archivo dentro del repo, que no es regular, con permisos abiertos o con JSON inválido se rechaza sin mostrar su contenido`. Casos:
    - `fileURLToPath(new URL('../credenciales-prueba.json', import.meta.url))`, que no se crea;
    - un `symlinkSync` en tmp hacia `intake/package.json`;
    - una carpeta;
    - `chmodSync(…, 0o644)`: el mensaje contiene `0644` y `chmod 600`;
    - el texto `{"clientId": "secreto-de-prueba-no-real",` (JSON roto): el mensaje no contiene `secreto-de-prueba-no-real`;
    - `[]`;
    - `{"clientId": 5}`.
  - `CA-G7: guardarCredenciales escribe 0600 por temporal y rename, reemplaza el anterior y rechaza destinos dentro del repo o en carpetas inexistentes`. Casos:
    - `statSync(...).mode & 0o777 === 0o600`, el JSON tiene los tres valores y `readdirSync(dir)` tiene un solo archivo;
    - guardar dos veces reemplaza el anterior;
    - un destino dentro del repo o `join(tmp, 'no-existe', 'g.json')` lanza `CredencialesInvalidas` y no aparece ningún archivo;
    - `comprobarDestino` sobre una carpeta lanza «no es un archivo regular».
- **Test nuevo (`test/rutas.test.ts`):** `CA-G8: store.ts y credenciales.ts usan dentroDelRepo y no calculan la raíz del repo por su cuenta`. Los dos archivos contienen `dentroDelRepo` y `from '../rutas.ts'` o `from './rutas.ts'`, y ninguno contiene `new URL('../../'` ni `raiz + sep`.
- **CA:** CA-G5, CA-G6, CA-G7 y CA-G8 (estático).
- **Verificación:** `node --test test/credenciales.test.ts test/rutas.test.ts && npm run typecheck && npm test`.
- **Depende de:** T1.

## T3 · `sincronizar` y el buzón falso (grupo A)

- **Archivos:** `src/fuentes/gmail.ts` (crear), `test/buzon-falso.ts` (crear, solo `BuzonFalso`) y `test/gmail.test.ts` (crear).
- **Estado que escribe:** el cursor `gmail` y la tanda, solo vía `procesarNuevos` del store.
- **Lee:** spec técnica §1, §2.3, §4.1 y §9.1 (la parte de `BuzonFalso`); spec funcional, reglas 1 a 3 y CA-G9 a CA-G16; diseño D2 a D6. En el prototipo, si existe: `proto/src/fuentes/gmail.ts` y `proto/test/buzon-falso.ts`. Diferencias: el prototipo tiene `leidos` en el informe (acá no), no tiene `ImportacionConCursor`, no evita la escritura vacía y su `BuzonFalso` no tiene `etiquetar`, `borrar` ni `padding`.
- **Qué hacer:** implementar `gmail.ts` según §2.3 y §4.1. De `store.ts` solo se importan tipos (`import type`). Implementar `BuzonFalso` según §9.1.
- **Tests nuevos (`test/gmail.test.ts`, con un store real en `mkdtemp` como destino):**
  - `CA-G9: primera corrida sin cursor guarda el historyId actual y no lee mensajes`: 2 mails agregados antes da cursor `'1002'`, ninguna llamada `get …` e informe `{ modo: 'inicial', desde: null, hasta: '1002', omitidos: 0, hayMas: false, entradas: [] }`.
  - `CA-G10: con cursor recorre todas las páginas y guarda mensajes y cursor en una sola tanda`: con `porPagina = 2` y 3 mails nuevos hay 2 llamadas `history`, el espía de destino de §10 ve `tandas.length === 1`, el cursor queda en el último `historyId` y hay 3 `procesado`.
  - `CA-G10: sin novedades no escribe; si solo avanzó el historyId guarda el cursor`: una tercera corrida sin nada da 0 tandas y `desde === hasta`. Después de `agregar('env', correo('env'), ['SENT'])`, 1 tanda con `mensajes: []`, el cursor avanzado y `omitidos: 1`.
  - `CA-G11: solo se leen mensajes con INBOX; enviados, spam, papelera y borrados cuentan como omitidos y un id repetido se pide una vez`: un mail con cada una de `['SENT']`, `['SPAM']` y `['TRASH']`, uno borrado con `borrar`, y uno en `INBOX` con `etiquetar` sobre ese mismo id. Resultado: `omitidos: 4`, 1 `procesado` y un solo `get` para el etiquetado.
  - `CA-G12: con el historyId vencido resincroniza los 500 más recientes con el historyId tomado antes de listar`: los 12 correos de la demo (`fixtures/bandeja-demo/correo/*.eml`) ya guardados, más un mail nuevo, `roto` y `minimoValido = 99999`. Resultado: `modo: 'resincronizacion'`, 12 `ya_procesado`, 1 `procesado` y 1 `error`; en `llamadas`, `'profile'` está antes de `'list 500'`; `hayMas: false`.
  - `CA-G13: --importar sin cursor lee los n más recientes e informa el tope; con cursor lanza ImportacionConCursor sin llamar a Gmail`: con 3 mails e `importar: 2` se leen los 2 últimos agregados, `modo: 'importacion'`, `hayMas: true` y el cursor es el `historyId` del `profile`. Con cursor: `assert.rejects(…, ImportacionConCursor)` y `llamadas` vacío.
  - `CA-G14: un mail ilegible queda como error gmail:<id> y el cursor avanza; sin Message-ID el idOrigen es eml:gmail:<id>`: `roto` da `leerErroresLectura()` igual a `[{ archivo: 'gmail:roto', motivo: 'sin_remitente' }]` y el cursor avanza. Un mail sin `Message-ID` con id `sinid` da `idOrigen === 'eml:gmail:sinid'`. Un mail agregado con `padding: true` se procesa.
  - `CA-G15: un mail que vuelve a aparecer da ya_procesado y no cambia el resultado`: después de procesar `a`, `etiquetar('a', ['INBOX'])` da una entrada `ya_procesado` y el mismo `JSON.stringify(leerResultado())`.
  - `CA-G16: un fallo a mitad de la tanda no guarda nada ni mueve el cursor y la corrida siguiente guarda todo`: detalle en spec técnica §10.
- **CA:** CA-G9, CA-G10, CA-G11 (filtro), CA-G12, CA-G13 (núcleo), CA-G14, CA-G15 y CA-G16.
- **Verificación:** `node --test test/gmail.test.ts && npm run typecheck && npm test`.
- **Depende de:** T1 (el store usa `rutas.ts`). Es del mismo implementador que T2.

## T4 · Cliente HTTP de Gmail con reintentos (grupo A, acoplada con T2 y T3)

- **Archivos:** `src/fuentes/gmail-http.ts` (crear) y `test/gmail-http.test.ts` (crear).
- **Estado que escribe:** el access token, solo en memoria (closure).
- **Lee:** spec técnica §2.4, §4.2 y §6; spec funcional CA-G17 a CA-G20; diseño D1 y D7. Referencia, si existe: `proto/src/fuentes/http.ts` y `proto/test/http.proto.test.ts`. Diferencias con el prototipo:
  - el código sale de la lista cerrada (el prototipo copia el reason);
  - 403 `dailyLimitExceeded` da `cuota_diaria`;
  - solo se reintentan 500, 502, 503 y 504, no todo ≥ 500;
  - `labelAdded`;
  - señal de corte;
  - el refresh también reintenta;
  - el sufijo de `refresh_invalido`.
- **Qué hacer:** implementar `ErrorGmail`, `crearClienteGmail` y las constantes de §2.4, con la tabla de decisión de §4.2. `import type { Credenciales } from './credenciales.ts'`. Sin `console`.
- **Tests nuevos (`test/gmail-http.test.ts`).** Ayuda local `guion(pasos)`: un `fetch` falso que devuelve el paso `n` y anota `método`, URL completa, cabeceras y cuerpo. Con `esperar` que anota `(ms, señal)` y `azar: () => 0` salvo que se indique otra cosa.
  - `CA-G17: arma los pedidos a Gmail y al endpoint de token, reusa el access token y no propaga snippet`:
    - el primer pedido es `POST https://oauth2.googleapis.com/token` con `grant_type=refresh_token` y los tres valores de prueba;
    - `historyIdActual()` y `historial('1000', 'p2')` hacen un solo canje;
    - la URL de `history` tiene `startHistoryId=1000`, `labelId=INBOX`, `historyTypes` dos veces (`messageAdded` y `labelAdded`), `maxResults=500` y `pageToken=p2`;
    - `authorization: Bearer acceso-de-prueba-no-real`;
    - los ids salen de `messagesAdded` y de los `labelsAdded` con `INBOX` (los que no tienen `INBOX` no aparecen);
    - `recientes(500)` pide `labelIds=INBOX&maxResults=500` y `hayMas` sale de `nextPageToken`;
    - `mensajeRaw('a/b')` pide `/messages/a%2Fb?format=raw` y, con una respuesta que trae `snippet`, devuelve exactamente `{ id, labelIds, raw }`.
  - `CA-G18: 429, 5xx, 403 por tasa y errores de red se reintentan con backoff 1, 2, 4 y 8 s más jitter, hasta 5 intentos`: detalle en spec técnica §10. Incluye 403 `rateLimitExceeded` → 200, y un refresh que recibe 503 y después 200.
  - `CA-G18: una señal abortada corta sin reintentar`:
    - con la señal ya abortada, el pedido rechaza sin esperas;
    - con un `fetch` que aborta el controller y lanza `AbortError`, rechaza sin esperas;
    - `esperar` recibe la misma señal.
  - `CA-G19: 401 refresca una vez; invalid_grant da refresh_invalido; cuota diaria, permiso y otros 4xx no se reintentan; 404 según el método`. Casos:
    - 401 → canje → 200 da ok;
    - 401, canje, 401 da `no_autorizado`;
    - canje 400 `{ error: 'invalid_grant' }` da `refresh_invalido`;
    - canje 401 `{ error: 'invalid_client' }` da `no_autorizado`;
    - 403 `dailyLimitExceeded` da `cuota_diaria` sin esperas;
    - 403 `insufficientPermissions` da `permiso`;
    - 400 da `http`;
    - 404 en `historial` da `HistorialVencido`, en `mensajeRaw` da `null`, y en `historyIdActual` y `recientes` da `http`;
    - una respuesta 200 que no es JSON da `http`.
  - `CA-G20: los mensajes de ErrorGmail son códigos de una lista cerrada sin cuerpo, token ni credenciales`. Mensajes exactos: `Gmail: red`, `Gmail: cuota_o_servidor (HTTP 500)`, `Gmail: refresh_invalido (HTTP 400): volvé a correr npm run autorizar-gmail` y `Gmail: http (HTTP 409)` para un 409 con reason `motivoRaro`. `transitorio` es `true` solo para `red`, `cuota_o_servidor` y `cuota_diaria`. Lo que no puede aparecer, en spec técnica §10.
- **CA:** CA-G11 (parámetros), CA-G17, CA-G18, CA-G19 y CA-G20.
- **Verificación:** `node --test test/gmail-http.test.ts && npm run typecheck && npm test`.
- **Depende de:** T2 (tipo `Credenciales`) y T3 (`ClienteGmail`, `HistorialVencido`).

## T5 · Comando `recibir` (grupo A, acoplada con T2, T3 y T4)

- **Archivos:** `src/recibir.ts` (crear), `package.json` (script `recibir`), `test/recibir.test.ts` (crear) y `test/buzon-falso.ts` (agregar `envSinGmail`).
- **Estado que escribe:** ninguno propio. Abre la base una vez, y escribe stdout y stderr.
- **Lee:** spec técnica §2.6, §4.5, §5 y §9; spec funcional CA-G13 (bucle) y CA-G21 a CA-G26; diseño D12, D15, D16 y D17. Patrón de comando: `src/cli.ts` (`parseArgs` estricto, uso por stderr).
- **Qué hacer:**
  - implementar `USO`, `CORTE`, `leerArgumentos`, `lineaInforme`, `recibir` y el bloque `import.meta.main` de §2.6 y §4.5;
  - el orden es: argumentos → `resolverRutaBase` → `leerCredenciales` → `abrirStore` → `crearCliente` → bucle;
  - `console` solo en los valores por defecto de `salida` y `error`;
  - agregar `"recibir": "node src/recibir.ts"` a `scripts`.
- **Tests nuevos (`test/recibir.test.ts`).** Ayuda local `correr(argv, extra)`: llama a `recibir` en proceso con `env = { INTAKE_BASE: <tmp>/b.sqlite, GMAIL_CLIENT_ID: 'id-cliente-de-prueba', GMAIL_CLIENT_SECRET: 'secreto-de-prueba-no-real', GMAIL_REFRESH_TOKEN: 'refresh-de-prueba-no-real' }`, `crearCliente: () => buzon`, `esperar` espía y `salida`/`error` que juntan líneas.
  - `CA-G21: argumentos inválidos imprimen el uso y salen con 1 sin crear la base`. Con `spawnSync(process.execPath, ['src/recibir.ts', ...a], { cwd: INTAKE, encoding: 'utf8', env: envSinGmail({ INTAKE_BASE: <tmp>/b.sqlite }) })`, para:
    - `['--x']`, `['pos']`;
    - `['--intervalo', '5']`, `['--intervalo', '3601']`, `['--intervalo', '1.5']`;
    - `['--una-vez', '--intervalo', '60']`;
    - `['--importar', '0']`, `['--importar', '501']`;
    - `['--base', '']`.

    Cada caso da código 1, stderr con `USO`, stdout vacío y `b.sqlite` inexistente.
  - `CA-G22: sin base o sin credenciales sale con 1, nombra las variables y no crea la base`:
    - spawn de `['--una-vez']` con `envSinGmail()`: código 1 y stderr con `INTAKE_BASE`;
    - spawn con `envSinGmail({ INTAKE_BASE })`: código 1, stderr con los tres `GMAIL_…` y sin `b.sqlite`;
    - en proceso, con el archivo de credenciales en `0644`: código 1, mensaje con `chmod 600`, `crearCliente` no llamado y la base no creada.
  - `CA-G23: --una-vez imprime la línea de informe y el resumen del estado acumulado`: base nueva da `salida[0] === 'gmail inicial: historyId - -> 1000; 0 leídos (0 procesados, 0 ya procesados, 0 errores), 0 omitidos'` y `salida[1]` empieza con `0 mensajes, 0 pedidos`. Después, los 12 correos de la demo más `roto` dan la línea `gmail incremental: historyId 1000 -> 1013; 13 leídos (12 procesados, 0 ya procesados, 1 errores), 0 omitidos` y el resumen acumulado de §10.
  - `CA-G23: lineaInforme da el formato exacto para los cuatro modos y el tope`: los cuatro ejemplos de spec técnica §5.
  - `CA-G24: en bucle espera el intervalo, calla las vueltas sin novedades, reintenta errores transitorios y corta con los demás`: guion de spec técnica §10.
  - `CA-G25: una señal durante la tanda o la espera corta con 0 sin guardar la tanda a medias`: spec técnica §10.
  - `CA-G26: con --una-vez un error sale con 1 y solo muestra códigos; --importar con cursor es error de uso`: spec técnica §10. Además, un `BaseIncompatible` (base de texto plano) da su mensaje y 1.
  - `CA-G13: --importar vale solo en la primera vuelta del bucle`: `['--importar', '2']` con 3 mails, y `esperar` que aborta en la llamada 2. La vuelta 1 es `importacion` y la 2 es `incremental`, sin error en stderr.
- **CA:** CA-G13 (bucle), CA-G21, CA-G22, CA-G23, CA-G24, CA-G25 y CA-G26.
- **Verificación:** `node --test test/recibir.test.ts && npm run typecheck && npm test`. Manual, sin credenciales: `INTAKE_BASE=$(mktemp -d)/b.sqlite npm run recibir -- --una-vez` sale con 1, nombra las tres variables y no crea la base.
- **Depende de:** T2, T3 y T4.

## T6 · Equivalencia con la demo y privacidad de `recibir` (grupo A)

- **Archivos:** `test/buzon-falso.ts` (agregar `fetchDeBuzon`), `test/gmail.e2e.test.ts` (crear) y `test/privacidad.test.ts` (agregar 2 tests, sin tocar los existentes ni `cadenasSensibles`).
- **Estado que escribe:** ninguno del producto. Solo bases temporales.
- **Lee:** spec técnica §9.1 (`fetchDeBuzon`) y §10 (detalles de CA-G27, CA-G28 y CA-G30); spec funcional CA-G27, CA-G28 y CA-G30; diseño D13 y D14. En `test/privacidad.test.ts`, la función `cadenasSensibles(mensajes, resultado)`. En `test/escenario.test.ts`, `DEMO`.
- **Tests nuevos:**
  - `test/gmail.e2e.test.ts`:
    - `CA-G27: cada correo de la demo servido como raw da el mismo MensajeEntrante que leerBandeja, con y sin padding`:
      - destino espía `{ leerCursor: () => '1000', procesarNuevos: (t) => { capturada = t; return []; } }`;
      - `BuzonFalso` con los 12 `.eml` en orden alfabético, agregados con `historyId > 1000`;
      - `capturada.mensajes` es `deepEqual` a `(await leerBandeja(DEMO)).mensajes.filter((m) => m.canal === 'correo')`;
      - se repite con `padding: true`.
    - `CA-G27: los 12 correos en orden alfabético o inverso y en páginas de 1, 5 o 100 dan el mismo resultado que procesarBandeja y releer da 0 entradas`: por cada combinación, base nueva:
      1. corrida inicial;
      2. se agregan los 12 y se fija `porPagina`;
      3. corrida: 12 `procesado` y `JSON.stringify(store.leerResultado()) === JSON.stringify(procesarBandeja(correos))`, con `pedidos.length === 10`;
      4. otra corrida: 0 entradas y el mismo cursor.
  - `test/privacidad.test.ts`:
    - `CA-G28: la salida y los errores de recibir no contienen cadenas sensibles, credenciales ni el access token`: spec técnica §10. Importa `recibir` de `../src/recibir.ts`, `crearClienteGmail` de `../src/fuentes/gmail-http.ts`, y `BuzonFalso`/`fetchDeBuzon` de `./buzon-falso.ts`. La tercera corrida tiene que salir con 1 y stderr `Gmail: cuota_o_servidor (HTTP 500)`.
    - `CA-G30: src/ y test/ no tienen prefijos de secretos reales de Google, fuentes/ y rutas.ts no usan console y gmail.ts no carga node:sqlite`: spec técnica §10. Los prefijos se arman por concatenación.
- **CA:** CA-G27, CA-G28 y CA-G30.
- **Verificación:** `node --test test/gmail.e2e.test.ts test/privacidad.test.ts test/escenario.test.ts && npm run typecheck && npm test`.
- **Depende de:** T5.

## T7 · Flujo OAuth con PKCE en loopback (grupo A)

- **Archivos:** `src/fuentes/oauth.ts` (crear) y `test/oauth.test.ts` (crear).
- **Estado que escribe:** ninguno. Devuelve el refresh token; no escribe archivos ni imprime nada.
- **Lee:** spec técnica §2.5, §4.4 y §6; spec funcional CA-G1, CA-G2 y CA-G3; diseño D10. Referencia, si existe: `proto/src/fuentes/autorizar.ts` y `proto/test/autorizar.proto.test.ts`. Diferencias con el prototipo:
  - acá no escribe el archivo, sino que devuelve el token;
  - agrega `login_hint`, la validación de cuenta por perfil y el scope **exacto**;
  - responde 404 a los pedidos sin parámetros;
  - la página tiene otro texto;
  - usa `closeAllConnections`.
- **Qué hacer:** implementar `SCOPE`, `ESPERA_MS`, `AutorizacionFallida` y `autorizar` según §4.4. Sin `console`.
- **Tests nuevos (`test/oauth.test.ts`).**
  - Ayudas locales:
    - `navegador(url, cambiar?)`: lee `redirect_uri` y `state` de la URL, aplica `cambiar` a los parámetros (por defecto `state` y `code=codigo-de-prueba`) y hace un `fetch` real a `${redirect_uri}/?${params}`;
    - `fetchGoogle({ canje?, perfil? })`: responde al `POST` de token (por defecto `200 { access_token: 'acceso-de-prueba-no-real', refresh_token: 'refresh-de-prueba-no-real', scope: SCOPE, token_type: 'Bearer' }`) y al `GET` de perfil (por defecto `{ emailAddress: 'Legales@Empresa.test', historyId: '1' }`), y anota cada pedido.
  - `mostrarUrl` llama a `navegador` sin `await` (con `void`).
  - `CA-G1: la URL lleva PKCE S256, state, login_hint, scope gmail.readonly y redirect a 127.0.0.1, y se ignoran pedidos sin parámetros`: detalle en spec técnica §10. Verifica el host `accounts.google.com`, el path `/o/oauth2/v2/auth`, `response_type=code`, `login_hint=legales@empresa.test` y `redirect_uri` con la forma `^http://127\.0\.0\.1:\d+$`.
  - `CA-G2: con consentimiento, scope y cuenta correctos devuelve el refresh token y la página no repite parámetros`:
    - devuelve `'refresh-de-prueba-no-real'`;
    - el canje tiene `code=codigo-de-prueba`, `grant_type=authorization_code` y el mismo `redirect_uri`;
    - el perfil se pidió con `Bearer acceso-de-prueba-no-real`;
    - el texto de la página no contiene `codigo-de-prueba` ni el `state`.
  - `CA-G3: state distinto, rechazo, error de canje, sin refresh token, scope extra, cuenta distinta o tiempo agotado lanzan AutorizacionFallida`: una fila por cada caso de la tabla de CA-G3:
    - scope extra: `` scope: `${SCOPE} https://www.googleapis.com/auth/gmail.send` ``;
    - cuenta distinta: `emailAddress: 'sofia.paz@empresa.test'`, y el mensaje no la contiene;
    - `red`: `fetchGoogle` lanza en el canje;
    - el resto según spec técnica §10.
- **CA:** CA-G1, CA-G2 y CA-G3 (función).
- **Verificación:** `node --test test/oauth.test.ts && npm run typecheck && npm test`.
- **Depende de:** nada en código. Va antes de T8, con el mismo implementador.

## T8 · Comando `autorizar-gmail`, privacidad, datos de prueba y paquete (grupo A, acoplada con T2 y T7)

- **Archivos:**
  - `src/autorizar-gmail.ts` (crear);
  - `package.json` (script `autorizar-gmail`);
  - `test/autorizar-gmail.test.ts` (crear);
  - `test/privacidad.test.ts` (agregar 2 tests).
- **Estado que escribe:** el archivo de credenciales, vía `guardarCredenciales` (T2).
- **Lee:** spec técnica §2.7, §2.8, §4.6, §5 y §10 (detalles de CA-G4, CA-G31 y CA-G33); spec funcional CA-G2, CA-G3, CA-G4, CA-G29, CA-G31 y CA-G33; diseño D9, D10, D15 y D17.
- **Qué hacer:**
  - implementar `USO`, `autorizarGmail` y el bloque `import.meta.main` según §2.7 y §4.6;
  - `comprobarDestino` y `leerCliente` corren antes de `autorizar`;
  - `console` solo en los valores por defecto;
  - agregar `"autorizar-gmail": "node src/autorizar-gmail.ts"` a `scripts`.
- **Tests nuevos (`test/autorizar-gmail.test.ts`).** En proceso con `deps = { env, salida, error, fetch: fetchGoogle(...), espera: 2000 }`. La `salida` espía, al recibir la línea que empieza con `https://accounts.google.com/`, dispara `navegador`. Las ayudas se copian de `test/oauth.test.ts` o se exportan desde ahí.
  - `CA-G2: autorizar-gmail guarda clientId, clientSecret y refreshToken con modo 0600 e imprime solo la URL y la ruta`:
    - con `GMAIL_CLIENT_ID` y `GMAIL_CLIENT_SECRET` en `env` y `--credenciales <tmp>/gmail.json` inexistente, da código 0;
    - el archivo tiene modo `0600` y el JSON tiene los tres valores de prueba;
    - `readdirSync(tmp)` es `['gmail.json']`;
    - `salida` tiene 3 líneas: el aviso, la URL y `Autorización guardada en <ruta> (permisos 0600). Ya podés correr npm run recibir.`
  - `CA-G3: si la autorización falla no se crea ni cambia el archivo de credenciales`:
    - con un archivo previo `0600` `{ clientId, clientSecret }` y el canje en 400: código 1, `error` es `['Autorización fallida: canje_rechazado']` y los bytes y el listado de la carpeta quedan iguales;
    - con `state` distinto y sin archivo previo: no se crea nada.
  - `CA-G4: sin --cuenta, con opciones desconocidas o sin ruta de credenciales sale con 1; un destino inválido o sin client id falla antes de abrir el servidor`: spec técnica §10. Spawn con `envSinGmail()`.
  - `CA-G33: package.json define recibir y autorizar-gmail y no suma dependencias`: spec técnica §10.
- **Tests nuevos (`test/privacidad.test.ts`):**
  - `CA-G29: la salida de autorizar-gmail no contiene el refresh token, el código, el client secret ni el access token`: una corrida con éxito y una con el canje en 400. Se juntan `salida` y `error` y se verifica que no contengan `refresh-de-prueba-no-real`, `codigo-de-prueba`, `secreto-de-prueba-no-real` ni `acceso-de-prueba-no-real`.
  - `CA-G31: los tests de Gmail usan solo direcciones @empresa.test y los spawn no heredan variables GMAIL_`: spec técnica §10.
- **CA:** CA-G2 y CA-G3 (comando), CA-G4, CA-G29, CA-G31 y CA-G33.
- **Verificación:** `node --test test/autorizar-gmail.test.ts test/privacidad.test.ts && npm run typecheck && npm test`. Manual: `npm run autorizar-gmail` sale con 1 y muestra el uso.
- **Depende de:** T2, T5 (`envSinGmail` y el script `recibir` en `package.json`), T6 (`test/privacidad.test.ts`) y T7.

## T9 · README de la recepción desde Gmail (grupo B, en paralelo con A)

- **Archivos:** `README.md` y `test/docs.test.ts` (agregar 1 test).
- **Estado que escribe:** ninguno.
- **Lee:** spec técnica §5 (salida y códigos), §6 y §7 (estructura de la sección); spec funcional CA-G32 y «Qué queda afuera»; diseño D4 a D10, D15 y D16. En el README: «Requisitos y comandos», «Estado persistente (para conectores)» (última línea, «Quedan afuera…») y «Pendiente».
- **Qué hacer:**
  - escribir la sección `## Recepción desde Gmail (\`legales@\`)` con las 7 subsecciones de §7, con ejemplos que usen solo `legales@<dominio>` o `legales@empresa.test` y rutas como `/srv/intake/gmail.json`;
  - no poner valores de credenciales, ni siquiera de ejemplo con forma real: nada de `GOCSPX-`, `ya29.` ni `.apps.googleusercontent.com`;
  - agregar las dos filas a la tabla de comandos;
  - reemplazar la línea «Quedan afuera…» de «Estado persistente» y marcar #14 como hecho en «Pendiente».
- **Test nuevo (`test/docs.test.ts`):** `CA-G32: el README explica la app interna, qué pedirle a IT, cómo autorizar, las variables y cómo correr recibir`. La lista de cadenas está en spec técnica §10. El test existente `CA-S19` tiene que seguir pasando: no borrar `INTAKE_BASE`, `abrirStore`, `procesarNuevos`, `leerCursor`, `infraestructura aprobada`, `0600`, `contenido` ni `fuera de orden`.
- **CA:** CA-G32.
- **Verificación:** `node --test test/docs.test.ts && grep -nE 'GOCSPX-|ya29\.|googleusercontent' README.md` (tiene que salir vacío) `&& npm test`.
- **Depende de:** nada. Las firmas, flags y textos que documenta están congelados en la spec técnica.

## T10 · Verificación integral (coordinador)

- **Archivos:** ninguno.
- **Comandos:**
  1. `cd intake && npm run typecheck && npm test`: los 213 tests de antes y los nuevos, todos en verde.
  2. `cd intake && npm start` sale con 0. Que su salida no cambió lo cubren el paso 3 (no cambia ningún archivo que use) y `CA-S17` de `test/reporte.test.ts`, que compara el stdout de `npm start` con `resumen(armarReporte(demo))`.
  3. `git diff --exit-code -- intake/src/cli.ts intake/src/intake.ts intake/src/reporte.ts intake/src/resumen.ts intake/src/tipos.ts intake/src/lectores intake/fixtures intake/test/ayudas.ts .github docs .gitignore`.
  4. `git diff -- intake/test/privacidad.test.ts intake/test/docs.test.ts | grep '^-[^-]'` vacío (solo agregados).
  5. `git diff -- intake/src/store.ts`: solo el import de `rutas.ts`, la llamada a `dentroDelRepo` y la limpieza de imports.
  6. `git status --porcelain --ignored | grep -E '\.(sqlite|db)|gmail.*\.json'` vacío.
  7. `grep -rn "node:sqlite" intake/src` solo da `src/store.ts`. `grep -rln "console\." intake/src` da solo `cli.ts`, `recibir.ts` y `autorizar-gmail.ts`.
  8. Recorrer la tabla CA → test (spec técnica §10): cada nombre existe (`grep -rn "CA-G" intake/test`), y los CA-G1 a CA-G34 aparecen en al menos un test o en la fila de existentes.
- **CA:** CA-G34 y control de todos.
- **Depende de:** T1 a T9.

## Cobertura CA → tarea

| CA | Tareas | CA | Tareas |
|---|---|---|---|
| CA-G1 | T7 | CA-G18 | T4 |
| CA-G2 | T7, T8 | CA-G19 | T4 |
| CA-G3 | T7, T8 | CA-G20 | T4 |
| CA-G4 | T8 | CA-G21 | T5 |
| CA-G5 | T2 | CA-G22 | T5 |
| CA-G6 | T2 | CA-G23 | T5 |
| CA-G7 | T2 | CA-G24 | T5 |
| CA-G8 | T1, T2 | CA-G25 | T5 |
| CA-G9 | T3 | CA-G26 | T5 |
| CA-G10 | T3 | CA-G27 | T6 |
| CA-G11 | T3, T4 | CA-G28 | T6 |
| CA-G12 | T3 | CA-G29 | T8 |
| CA-G13 | T3, T5 | CA-G30 | T6 |
| CA-G14 | T3 | CA-G31 | T8 |
| CA-G15 | T3 | CA-G32 | T9 |
| CA-G16 | T3 | CA-G33 | T8 |
| CA-G17 | T4 | CA-G34 | T1, T10 |
