---
task: issue-15-avisos-pubsub
type: tareas
repo: legales-pedidos
fuentes: 04-spec-funcional-avisos-pubsub.md (CA-P1…CA-P24), 05-spec-tecnica-avisos-pubsub.md (§1–§10), 03-design-discussion-avisos-pubsub.md (decisiones 1–20)
---

# Tareas: avisos de Gmail por Pub/Sub pull y renovación del watch (#15)

Rutas relativas a `intake/` y comandos desde ahí. Línea base: 260 tests en verde.

**Reglas para todas las tareas:**
- Cada tarea termina con `npm run typecheck && npm test` en verde, además de su comando propio.
- Aplican las restricciones de tests de §9 de la [spec técnica](05-spec-tecnica-avisos-pubsub.md):
  - sin red y sin dormir: `fetch`, cliente, suscriptor, reloj y `esperar` inyectados;
  - sin credenciales ni claves reales: la clave RSA se genera con `generateKeyPairSync` dentro del test, nunca se escribe en el repo;
  - solo direcciones `@empresa.test` y las constantes de prueba de §9 (`proyecto-de-prueba`, `topic-de-prueba`, `suscripcion-de-prueba`, `acceso-pubsub-de-prueba-no-real`, `ack-de-prueba-<n>`, `id-mensaje-de-prueba`, más las credenciales de Gmail de #14);
  - bases y archivos en `mkdtemp(join(tmpdir(), 'avisos-'))`, nunca dentro del repo; los mails salen de `demo()` (`fixtures/bandeja-demo/correo/`) o de `correo()` de `test/buzon-falso.ts`.
- No se tocan `src/cli.ts`, `src/intake.ts`, `src/reporte.ts`, `src/resumen.ts`, `src/tipos.ts`, `src/store.ts`, `src/rutas.ts`, `src/errores.ts`, `src/lectores/`, `src/fuentes/gmail.ts`, `src/fuentes/oauth.ts`, `src/autorizar-gmail.ts`, `test/ayudas.ts`, `package.json`, `fixtures/`, `.gitignore`, `.github/workflows/` ni `docs/`.
- No se modifica ningún test existente: solo se agregan tests nuevos (y código a `test/buzon-falso.ts`, sin tocar lo que hay).
- No hay dependencias nuevas. No se commitea.
- Sintaxis borrable: sin `enum` ni parameter properties; imports con `.ts` e `import type`; identificadores y mensajes en español; sin `console` en `src/fuentes/`.

**Qué debe poder hacer un test de ciclo** (se repite en T5 y T6): crear un `AbortController`, armar el reloj falso con `alEsperar` y/o el `antesDePull` del suscriptor falso para cortar con `ac.abort()`, y no esperar nunca más de 2000 llamadas a `esperar` (el reloj falso lanza si se pasa).

## Agrupación por implementador

| Grupo | Tareas | Por qué van juntas |
|---|---|---|
| **A (acoplado, un solo implementador, en orden)** | T1 → T2 → T3 → T4 → T5 → T6 → T7 | T1 crea las interfaces (`Suscriptor`, `ClienteWatch`, `Continuo`, `ConfigAvisos`) que usan T3 (`ClienteWatch`), T4 (`Suscriptor`, `ConfigAvisos`), T5 (`Continuo`) y T6. T2 crea `CuentaDeServicio`, que usan T4 y T6. T4 crea `ErrorPubSub` y los dobles `SuscriptorFalso`/`relojFalso`, que usan T5 y T6. T1 y T5 escriben el mismo archivo (`src/fuentes/gmail-avisos.ts`) y el mismo test (`test/gmail-avisos.test.ts`). T3 cambia el tipo de retorno de `crearClienteGmail` y agrega métodos a `BuzonFalso`, que T6 necesita para que `recibir.ts` (que pasa a exigir `ClienteGmail & ClienteWatch`) y `recibir.test.ts` sigan compilando. T6 cambia el contrato de `DependenciasRecibir`. T7 solo agrega tests a `privacidad.test.ts`, pero revisa archivos de T1 a T6. |
| **B** | T8 | Solo `README.md` y `test/docs.test.ts`. Documenta variables, comandos, salida y códigos ya congelados en §5 y §7 de la spec técnica; no importa código. **Puede ir en paralelo con A.** |
| Coordinador | T9 | Verificación integral, después de A y B. |

---

## T1 · Tipos, configuración y decodificación de avisos (grupo A)

- **Archivos:** `src/fuentes/gmail-avisos.ts` (crear) y `test/gmail-avisos.test.ts` (crear).
- **Estado que escribe:** ninguno.
- **Lee:** spec técnica §2.1, §4.1 y §10 (detalle de CA-P9 y CA-P13); spec funcional CA-P9 y CA-P13; diseño decisiones 9 y 18. Modelo de estilo: `src/fuentes/credenciales.ts`.
- **Qué hacer:** crear `gmail-avisos.ts` con exactamente las constantes, clases e interfaces de §2.1 (`PULL_MAX`, `RENOVACION_MS`, `PAUSA_VACIO_MS`, `PAUSA_FALLA_MS`, `TOPE_PULL_MS`, `VARIABLES_AVISOS`, `ConfigAvisosInvalida`, `ConfigAvisos`, `Aviso`, `MensajePubSub`, `Suscriptor`, `ClienteWatch`, `Continuo`) y las funciones `leerConfigAvisos`, `topicCompleto`, `decodificarAviso` y `topeDePull` según §4.1. **`correrContinuo` todavía no existe** (lo agrega T5 en el mismo archivo). En T1 el módulo no importa nada (el import de `errorInesperado` de `../errores.ts` lo suma T5) y nunca importa `gmail-http.ts` ni `pubsub-http.ts`. Sin `console`.
- **Tests nuevos (`test/gmail-avisos.test.ts`):**
  - `CA-P13: leerConfigAvisos devuelve null sin variables, la config con las cuatro y lanza nombrando las que faltan o las inválidas`: los casos de §10 (`{}`, todas `''`, las cuatro, solo `GMAIL_PUBSUB_TOPIC`, topic con `/`, topic de 256 caracteres, proyecto inválido antes que topic inválido) y `topicCompleto(config) === 'projects/proyecto-de-prueba/topics/topic-de-prueba'`. El mensaje de variable inválida no contiene el valor.
  - `CA-P9: decodificarAviso lee base64 estándar y URL, acepta historyId texto o numérico y rechaza lo ilegible`: los casos de §10. Para forzar el alfabeto URL, usar un `emailAddress` cuyo base64 contenga `+` o `/` si hace falta (por ejemplo con `historyId` y un campo extra de relleno).
- **CA:** CA-P13 (función) y CA-P9 (decodificación).
- **Verificación:** `node --test test/gmail-avisos.test.ts && npm run typecheck && npm test` (260 + 2).
- **Depende de:** nada.

## T2 · Cuenta de servicio: lectura y validación del archivo de clave (grupo A, acoplada con T4 y T6)

- **Archivos:** `src/fuentes/credenciales.ts` (cambiar), `test/cuenta-de-servicio.ts` (crear) y `test/credenciales.test.ts` (agregar 1 test).
- **Estado que escribe:** ninguno (solo lee un archivo).
- **Lee:** spec técnica §2.4, §4.4, §6 y §9.1 (`cuenta-de-servicio.ts`) y §10 (detalle de CA-P15); spec funcional CA-P15; diseño decisión 2. En `credenciales.ts`: la función `leerArchivo` y los textos de error que tiene hoy.
- **Qué hacer:**
  1. Extraer de `leerArchivo` la función interna `leerJson(ruta, { opcional, rotulo, forma, valido })` con los pasos 1 a 7 de #14 §4.3, armando los mensajes como `El archivo de ${rotulo} ${ruta} …`. `leerArchivo` la llama con `rotulo: 'credenciales'`, `forma: 'clientId, clientSecret y refreshToken'` y el chequeo de tipos de los tres campos. **No cambia ningún mensaje de #14:** los tests `CA-G5`, `CA-G6`, `CA-G7` de `test/credenciales.test.ts` y los de `autorizar-gmail`/`recibir` tienen que seguir pasando sin tocarlos.
  2. Agregar `CuentaDeServicio` y `leerCuentaDeServicio(ruta)` según §4.4 (`createPrivateKey` en un `try` que no propaga el error de OpenSSL; solo claves `rsa`).
  3. Crear `test/cuenta-de-servicio.ts` con `EMAIL_SERVICIO`, `CuentaDePrueba`, `cuentaDePrueba()` (memoizada; `generateKeyPairSync('rsa', { modulusLength: 2048 })`; `json` con `type`, `project_id`, `client_email`, `private_key` en PEM pkcs8 y `token_uri: 'https://ejemplo.empresa.test/token'`) y `escribirCuentaDeServicio(carpeta, nombre?, cambiar?)` (escribe con `{ mode: 0o600 }`) según §9.1. Sin ningún PEM escrito a mano.
- **Test nuevo (`test/credenciales.test.ts`):** `CA-P15: leerCuentaDeServicio devuelve email y clave de un archivo 0600 fuera del repo y rechaza lo inseguro o roto sin mostrar su contenido`, con los casos de §10 (incluido que el mensaje no contiene el PEM ni `cuenta-avisos@empresa.test`, y que el archivo del repo `intake/pubsub-prueba.json` no se crea).
- **CA:** CA-P15 (función).
- **Verificación:** `node --test test/credenciales.test.ts && npm run typecheck && npm test` (el conteo anterior + 1).
- **Depende de:** nada en código. Mismo implementador que T4 y T6 (`CuentaDeServicio`).

## T3 · Cliente de Gmail: `cuenta()` y `watch()`, y el buzón falso (grupo A, acoplada con T1, T5 y T6)

- **Archivos:** `src/fuentes/gmail-http.ts` (cambiar), `test/buzon-falso.ts` (agregar) y `test/gmail-http.test.ts` (agregar 1 test).
- **Estado que escribe:** el access token, solo en memoria (closure, igual que hoy).
- **Lee:** spec técnica §2.3, §4.3, §9.2 y §10 (detalle de CA-P19); spec funcional CA-P19; #14 §4.2 (política de reintentos que se reusa). En `gmail-http.ts`: la función local `get` y `crearClienteGmail`. En `test/buzon-falso.ts`: la clase `BuzonFalso` y `fetchDeBuzon`.
- **Qué hacer:**
  1. Generalizar el pedido autenticado (`get`) a `pedir(metodo, ruta, params, cuerpo?)`: con `POST`, agrega `content-type: application/json` y `body: JSON.stringify(cuerpo)`; todo lo demás (token en el closure, 401 una vez, reintentos, `cuota_diaria`, `permiso`, timeout, señal) queda igual. Los cuatro métodos existentes llaman `pedir('GET', …)`. Ningún test de #14 cambia.
  2. Agregar `cuenta()` y `watch(topic)` según §4.3 y cambiar el tipo de retorno de `crearClienteGmail` a `ClienteGmail & ClienteWatch` (`import type { ClienteWatch } from './gmail-avisos.ts'`).
  3. `BuzonFalso`: `implements ClienteGmail, ClienteWatch`, con `cuentaPropia`, `expiracion`, `watches`, `cuentas`, `falloWatch`, `cuenta()` y `watch()` de §9.2. **No** escriben en `llamadas`. `fetchDeBuzon`: atender `POST …/watch` (antes del chequeo de método) y usar `b.cuentaPropia` en el perfil; sin cambiar ninguna otra respuesta.
- **Test nuevo (`test/gmail-http.test.ts`):** `CA-P19: cuenta() y watch() arman los pedidos, reusan token y reintentos y dan errores de código cerrado`, con los casos de §10. Usar `fetchDeBuzon` y, para los casos de error, un `fetch` falso propio o `fallas`.
- **CA:** CA-P19.
- **Verificación:** `node --test test/gmail-http.test.ts test/recibir.test.ts test/privacidad.test.ts && npm run typecheck && npm test`.
- **Depende de:** T1 (`ClienteWatch`).

## T4 · Cliente de Pub/Sub y los dobles de prueba (grupo A, acoplada con T1, T2, T5 y T6)

- **Archivos:** `src/fuentes/pubsub-http.ts` (crear), `test/suscriptor-falso.ts` (crear) y `test/pubsub-http.test.ts` (crear).
- **Estado que escribe:** el access token de Pub/Sub, solo en memoria (closure).
- **Lee:** spec técnica §2.2, §4.5, §6, §9 y §9.1 (`suscriptor-falso.ts`) y §10 (detalle de CA-P17 y CA-P18); spec funcional CA-P17 y CA-P18; diseño decisiones 1, 2 y 15. Modelo de estilo: `src/fuentes/gmail-http.ts` y `test/gmail-http.test.ts`.
- **Qué hacer:**
  1. `pubsub-http.ts`: `ErrorPubSub`, `CodigoErrorPubSub`, `TIEMPO_MAXIMO_MS`, `DependenciasPubSub` y `crearSuscriptor(config, cuenta, deps)` según §2.2 y §4.5: token por JWT RS256 con `createSign('RSA-SHA256')`, `pull` y `ack` por `fetch`, sin reintentos internos, sin SDK, sin `console`. De `gmail-avisos.ts` y `credenciales.ts` solo se importan tipos (`import type`).
  2. `test/suscriptor-falso.ts`: `CONFIG_PRUEBA`, `TOPIC_PRUEBA`, `AvisoPrueba`, `SuscriptorFalso`, `RelojFalso`/`relojFalso` y `fetchDePubSub` según §9.1. Los `data` de los avisos se arman con `Buffer.from(JSON.stringify({ emailAddress, historyId })).toString('base64')` (un `crudo` se entrega tal cual). `relojFalso().esperar` lanza `señal.reason` si la señal ya está abortada y `Error('bucle sin fin')` pasadas 2000 esperas. `fetchDePubSub` traduce token, `:pull` y `:acknowledge` (con `fallas.token`, `fallas.pull` y `fallas.ack` mutables) y anota `pedidos`.
- **Tests nuevos (`test/pubsub-http.test.ts`):** los seis de §10 para CA-P17 y CA-P18 (nombres exactos en la tabla), con `cuentaDePrueba()` de T2 y `fetchDePubSub` (para token con fallas y pedidos que necesiten un `fetch` propio, definir uno local).
  - `CA-P17: pull y ack arman los pedidos REST, escapan los nombres y reusan el token hasta 60 s antes de vencer`
  - `CA-P17: el token se pide con un JWT RS256 firmado con la clave de la cuenta de servicio`
  - `CA-P17: pull devuelve [] con {} y solo ackId y data; ack sin ids no hace pedidos`
  - `CA-P17: un 401 renueva el token una vez`
  - `CA-P18: los errores son códigos de una lista cerrada sin cuerpo, token, clave ni nombres de recursos`
  - `CA-P18: una señal abortada relanza su motivo y no es error de red`
- **CA:** CA-P17 y CA-P18.
- **Verificación:** `node --test test/pubsub-http.test.ts && npm run typecheck && npm test`.
- **Depende de:** T1 (`ConfigAvisos`, `MensajePubSub`, `Suscriptor`) y T2 (`CuentaDeServicio`, `cuentaDePrueba`).

## T5 · El ciclo `correrContinuo` (grupo A, acoplada con T1, T3 y T4)

- **Archivos:** `src/fuentes/gmail-avisos.ts` (agregar `correrContinuo`) y `test/gmail-avisos.test.ts` (agregar 12 tests).
- **Estado que escribe:** ninguno persistente. Variables locales: `proximaRenovacion`, `proximoRespaldo`, `cuentaPropia`.
- **Lee:** spec técnica §1, §2.1, §4.2, §5 y §10 (detalle de CA-P1 a CA-P12); spec funcional CA-P1 a CA-P12; diseño decisiones 3 a 12 y el flujo del ciclo. En el repo: `test/recibir.test.ts` (patrón de `esperar` espía y señal) y `test/suscriptor-falso.ts` (T4).
- **Qué hacer:** implementar `correrContinuo` exactamente como §4.2 (renovar, `sync`, `confirmar`, ciclo) con los textos de §5, y agregar `import { errorInesperado } from '../errores.ts'`. Es un solo ciclo secuencial: no hay temporizadores propios (solo `AbortSignal.timeout(topeDePull(…))` para el `pull`), ni candados, ni colas. Devuelve solo al abortar la señal; lanza ante un error fatal.
- **Tests nuevos (`test/gmail-avisos.test.ts`, con `SuscriptorFalso`, `relojFalso`, `BuzonFalso` como `ClienteWatch` y una `sincronizar` espía que no usa store):** los 12 de la tabla de §10 que son «unit» de `gmail-avisos.test.ts` y no están en T1:
  - `CA-P1: al arrancar lee la cuenta, llama a watch con el topic, imprime el vencimiento y sincroniza antes del primer pull`
  - `CA-P2: renueva el watch a las 24 h y no antes`
  - `CA-P3: un error no transitorio al arrancar corta; los transitorios y las renovaciones fallidas se informan y se reintentan en el intervalo`
  - `CA-P4: un aviso propio dispara una sincronización y se confirma después de ella`
  - `CA-P5: si la sincronización devuelve false o lanza no se confirma nada`
  - `CA-P7: una ráfaga de avisos hace una sola sincronización y se confirman todos`
  - `CA-P8: lo que llega durante la sincronización se atiende en una segunda y nunca hay dos a la vez`
  - `CA-P9: los avisos de otra cuenta o ilegibles no sincronizan, se confirman y se informan con cantidad y código`
  - `CA-P10: sin avisos sincroniza cada intervalo contado desde el fin de la última sincronización y un pull vacío espera 1 s`
  - `CA-P10: topeDePull acota el pull entre 1 s y 30 s y un pull vencido por tiempo cuenta como vacío`
  - `CA-P11: un error transitorio de pull o de ack se informa y sigue; uno no transitorio corta`
  - `CA-P12: la señal corta el ciclo en el pull, durante la sincronización, en el watch y en las pausas sin confirmar`
- **CA:** CA-P1 a CA-P5, CA-P7 a CA-P12 (unit).
- **Verificación:** `node --test test/gmail-avisos.test.ts && npm run typecheck && npm test`.
- **Depende de:** T1 (mismo archivo), T3 (`BuzonFalso.cuenta/watch`) y T4 (`SuscriptorFalso`, `relojFalso`, `ErrorPubSub`).

## T6 · `recibir` en modo continuo con avisos (grupo A, acoplada con T1 a T5)

- **Archivos:** `src/recibir.ts` (cambiar) y `test/recibir-avisos.test.ts` (crear).
- **Estado que escribe:** el cursor y la tanda, solo vía `sincronizar` de #14 (sin cambios). Ningún estado propio.
- **Lee:** spec técnica §2.5, §4.6, §5 y §10 (detalle de CA-P1/P4, CA-P3, CA-P5, CA-P6, CA-P10 a CA-P15); spec funcional CA-P1 a CA-P6, CA-P10 a CA-P15; diseño decisiones 6, 11 y 14. En el repo: todo `src/recibir.ts` y `test/recibir.test.ts` (copiar el patrón de `conPrueba` al archivo nuevo, no exportarlo desde ahí).
- **Qué hacer:**
  1. `DependenciasRecibir`: `crearCliente` devuelve `ClienteGmail & ClienteWatch`; agregar `crearSuscriptor` y `ahora` con los valores por defecto de §2.5.
  2. En `recibir`, tras `leerCredenciales`: `leerConfigAvisos` (solo sin `--una-vez`) y `leerCuentaDeServicio`, ambas **antes** de `abrirStore` (§4.6). Mover el cuerpo de la vuelta a la función local `vuelta` y usarla en el modo continuo y en el bucle de siempre, con las líneas del bucle exactamente como en §4.6 (`if (!guardada && d.señal.aborted) return corte();`). El bucle clásico no cambia de comportamiento: `test/recibir.test.ts` sigue pasando sin tocarlo.
  3. Sumar `ConfigAvisosInvalida` y `ErrorPubSub` a `mensajeDeError`.
  4. `test/recibir-avisos.test.ts`: helper local `conPrueba` que arma `tmp`, `base`, `buzon` (`BuzonFalso`), `sus` (`SuscriptorFalso`), `reloj` (`relojFalso`), `ac`, el archivo de cuenta de servicio (`escribirCuentaDeServicio`) y el `env` con las cuatro `GMAIL_PUBSUB_*` más las `GMAIL_*` de #14; y `correr(argv, extra)` que llama a `recibir` con `crearCliente: () => buzon`, `crearSuscriptor: () => sus`, `ahora: reloj.ahora`, `esperar: reloj.esperar` y un `abrirStore` envuelto que cuenta aperturas y cierres y deja anotar `procesarNuevos` en la bitácora.
- **Tests nuevos (`test/recibir-avisos.test.ts`):** los 11 de la tabla de §10:
  - `CA-P1, CA-P4: recibir hace el watch, la sincronización inicial y, ante un aviso, guarda los 12 correos de la demo y recién después confirma`
  - `CA-P3: un error no transitorio del watch al arrancar sale con 1 sin sincronizar ni pedir avisos`
  - `CA-P5: si guardar la tanda falla sale con 1 sin confirmar y al volver a arrancar el aviso reentregado se guarda`
  - `CA-P5: un fallo transitorio de la sincronización no confirma, se informa y la reentrega guarda y confirma`
  - `CA-P6: avisos repetidos, reentregados y con historyId menor no duplican pedidos`
  - `CA-P10: el respaldo corre cada --intervalo (60 por defecto) sin avisos y --intervalo lo cambia`
  - `CA-P11: un error no transitorio de Pub/Sub sale con 1 con su mensaje cerrado` (con `crearSuscriptor` real sobre `fetchDePubSub`)
  - `CA-P12: una señal en modo continuo cierra la base, imprime CORTE y sale con 0`
  - `CA-P13: con variables GMAIL_PUBSUB_* incompletas o inválidas sale con 1 antes de abrir la base; con --una-vez no se leen`
  - `CA-P14: sin variables GMAIL_PUBSUB_* o con --una-vez recibir no usa avisos ni watch`
  - `CA-P15: un archivo de cuenta de servicio inseguro hace salir a recibir con 1 antes de abrir la base`
- **CA:** CA-P1, CA-P3, CA-P4, CA-P5, CA-P6, CA-P10 a CA-P15 (E2E en proceso).
- **Verificación:** `node --test test/recibir-avisos.test.ts test/recibir.test.ts && npm run typecheck && npm test`.
- **Depende de:** T1, T2, T3, T4 y T5.

## T7 · Privacidad y verificaciones estáticas (grupo A, acoplada con T6)

- **Archivos:** `test/privacidad.test.ts` (agregar 4 tests).
- **Estado que escribe:** ninguno.
- **Lee:** spec técnica §6 y §10 (detalle de CA-P16, CA-P20, CA-P21 y CA-P22); spec funcional CA-P16, CA-P20, CA-P21 y CA-P22; diseño decisión 16. En el repo: los tests `CA-G28`, `CA-G30` y `CA-G31` de `test/privacidad.test.ts` y la función `cadenasSensibles` (no se modifican: solo se reutiliza).
- **Qué hacer:** agregar los imports que falten (`SuscriptorFalso`, `relojFalso`, `fetchDePubSub`, `escribirCuentaDeServicio`, `crearSuscriptor` de `pubsub-http.ts`) sin cambiar los existentes, y los 4 tests:
  - `CA-P16: gmail-avisos.ts, pubsub-http.ts y recibir.ts no abren listeners ni importan módulos de servidor`
  - `CA-P20: la salida y los errores del modo continuo no contienen contenido, direcciones, ackId, nombres de recursos ni credenciales` (con `crearClienteGmail` y `crearSuscriptor` reales sobre `fetchDeBuzon` y `fetchDePubSub`, guion de §10)
  - `CA-P21: los tests de avisos usan solo direcciones @empresa.test, no escriben claves privadas y no usan red`
  - `CA-P22: package.json no suma dependencias y src/ no importa SDK de Google ni @google-cloud`
  Si algún test falla por una cadena sensible real en la salida, se corrige el código (`gmail-avisos.ts`, `pubsub-http.ts`, `recibir.ts`), no el test.
- **CA:** CA-P16, CA-P20, CA-P21 y CA-P22.
- **Verificación:** `node --test test/privacidad.test.ts && npm run typecheck && npm test`.
- **Depende de:** T1 a T6.

## T8 · README del modo continuo con avisos (grupo B, en paralelo con A)

- **Archivos:** `README.md` y `test/docs.test.ts` (agregar 1 test).
- **Estado que escribe:** ninguno.
- **Lee:** spec técnica §5 (salida y códigos), §6 y §7 (estructura de la subsección); spec funcional CA-P23 y «Qué queda afuera»; diseño decisiones 2, 7, 11, 12, 13, 15, 16, 19 y 20. En el README: «Estado persistente (para conectores)» (última línea, «Quedan afuera…»), «Recepción desde Gmail (`legales@`)» (subsecciones «Qué hace», «Qué pedirle a IT», «Correr» y «Códigos de salida y errores») y «Pendiente».
- **Qué hacer:**
  - escribir la subsección `### Avisos por Pub/Sub (modo continuo)` con los 7 puntos de §7, entre «Correr» y «Códigos de salida y errores»;
  - corregir la línea de «Qué hace» que dice que solo habla con `gmail.googleapis.com` y `oauth2.googleapis.com`;
  - en «Qué pedirle a IT» aclarar la cuenta de servicio de Pub/Sub **conservando la cadena `delegación de dominio`** (la usa `CA-G32`);
  - sacar «Pub/Sub (#15)» de la lista de «Quedan afuera» de «Estado persistente»;
  - agregar las filas del modo continuo a «Códigos de salida y errores» (o referirse a la subsección);
  - marcar #15 como hecho en «Pendiente» (la línea con `[#15]` incluye `hecho`);
  - ejemplos solo con `<proyecto>`, `<topic>`, `<suscripcion>`, `legales@empresa.test` y rutas como `/srv/intake/pubsub.json`; ningún valor con forma de credencial, ni `GOCSPX-`, `ya29.`, `googleusercontent` ni `PRIVATE KEY`.
- **Test nuevo (`test/docs.test.ts`):** `CA-P23: el README explica topic, suscripción, permisos, variables y el modo continuo con avisos`. La lista de cadenas está en spec técnica §10. Los tests existentes `CA-S19` y `CA-G32` tienen que seguir pasando: no borrar `INTAKE_BASE`, `infraestructura aprobada`, `0600`, `delegación de dominio`, `Desktop app`, `Internal`, `refresh_invalido`, etc.
- **CA:** CA-P23.
- **Verificación:** `node --test test/docs.test.ts && grep -nE 'GOCSPX-|ya29\.|googleusercontent|PRIVATE KEY' README.md` (tiene que salir vacío) `&& npm test`.
- **Depende de:** nada. Las variables, comandos, salidas y códigos que documenta están congelados en la spec técnica.

## T9 · Verificación integral (coordinador)

- **Archivos:** ninguno.
- **Comandos:**
  1. `cd intake && npm run typecheck && npm test`: los 260 tests de antes y los 38 nuevos (298), todos en verde.
  2. `cd intake && npm start` sale con 0 (su salida no cambió: no se tocó ningún archivo que use; lo cubre `CA-S17` de `test/reporte.test.ts`).
  3. `git diff --exit-code -- intake/src/cli.ts intake/src/intake.ts intake/src/reporte.ts intake/src/resumen.ts intake/src/tipos.ts intake/src/store.ts intake/src/rutas.ts intake/src/errores.ts intake/src/lectores intake/src/fuentes/gmail.ts intake/src/fuentes/oauth.ts intake/src/autorizar-gmail.ts intake/package.json intake/fixtures intake/test/ayudas.ts .github docs .gitignore`.
  4. `git diff -- intake/test/credenciales.test.ts intake/test/gmail-http.test.ts intake/test/privacidad.test.ts intake/test/docs.test.ts intake/test/buzon-falso.ts | grep '^-[^-]'` vacío (solo agregados).
  5. `git diff -- intake/src/fuentes/credenciales.ts` y `git diff -- intake/src/fuentes/gmail-http.ts`: solo el refactor descrito (los mensajes de #14 no cambian: `CA-G5` a `CA-G7` y `CA-G17` a `CA-G20` en verde).
  6. `git status --porcelain` solo muestra los archivos de §8 y `git status --porcelain --ignored | grep -E '\.(sqlite|db)|gmail.*\.json|pubsub.*\.json'` sale vacío.
  7. `grep -rn "console\." intake/src/fuentes` sin resultados; `grep -rln "console\." intake/src` da solo `cli.ts`, `recibir.ts` y `autorizar-gmail.ts`; `grep -rn "node:sqlite" intake/src` solo da `src/store.ts`.
  8. Recorrer la tabla CA → test (spec técnica §10): cada nombre existe (`grep -rn "CA-P" intake/test`) y CA-P1 a CA-P24 aparecen en al menos un test o en la fila de existentes.
- **CA:** CA-P24 y control de todos.
- **Depende de:** T1 a T8.

## Cobertura CA → tarea

| CA | Tareas | CA | Tareas |
|---|---|---|---|
| CA-P1 | T5, T6 | CA-P13 | T1, T6 |
| CA-P2 | T5 | CA-P14 | T6 |
| CA-P3 | T5, T6 | CA-P15 | T2, T6 |
| CA-P4 | T5, T6 | CA-P16 | T7 |
| CA-P5 | T5, T6 | CA-P17 | T4 |
| CA-P6 | T6 | CA-P18 | T4 |
| CA-P7 | T5 | CA-P19 | T3 |
| CA-P8 | T5 | CA-P20 | T7 |
| CA-P9 | T1, T5 | CA-P21 | T7 (y reglas de todas) |
| CA-P10 | T5, T6 | CA-P22 | T7 |
| CA-P11 | T4, T5, T6 | CA-P23 | T8 |
| CA-P12 | T5, T6 | CA-P24 | T9 |
