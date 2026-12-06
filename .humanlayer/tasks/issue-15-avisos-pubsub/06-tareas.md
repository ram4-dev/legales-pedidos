---
task: issue-15-avisos-pubsub
type: tareas
repo: legales-pedidos
revision: 2 (delta sobre lo ya implementado: Pub/Sub por OAuth con el refresh token de legales@)
fuentes: 04-spec-funcional-avisos-pubsub.md (CA-P1…CA-P24), 05-spec-tecnica-avisos-pubsub.md (§1–§10), 03-design-discussion-avisos-pubsub.md (decisiones 1–26)
---

# Tareas (delta): Pub/Sub por OAuth con el refresh token de `legales@` (#15)

Rutas relativas a `intake/` y comandos desde ahí. **Punto de partida:** lo commiteado (T1 a T9 de la primera versión, ya hechas y revisadas) implementa Pub/Sub con cuenta de servicio y JWT; `npm test` da **303** tests en verde. Estas tareas son solo el **delta**: no rehacen nada de lo que no cambia (`correrContinuo`, `gmail-http.ts` con `cuenta()`/`watch()`, `buzon-falso.ts`, `decodificarAviso`, etc.). El delta archivo por archivo está en §8 de la [spec técnica](05-spec-tecnica-avisos-pubsub.md).

**Reglas para todas las tareas:**
- Cada tarea termina con `npm run typecheck && npm test` en verde, además de su comando propio.
- Restricciones de tests de §9 de la spec técnica:
  - sin red y sin dormir: `fetch`, cliente, suscriptor, reloj y `esperar` inyectados;
  - sin claves ni credenciales reales: ya no hay claves privadas en el flujo; las credenciales de prueba son las de Gmail de #14 (`id-cliente-de-prueba`, `secreto-de-prueba-no-real`, `refresh-de-prueba-no-real`, `acceso-de-prueba-no-real`) y, para Pub/Sub, `acceso-pubsub-de-prueba-no-real`, `ack-de-prueba-<n>`, `id-mensaje-de-prueba`, `proyecto-de-prueba`, `topic-de-prueba`, `suscripcion-de-prueba`;
  - solo direcciones `@empresa.test` (`legales@empresa.test`, `sofia.paz@empresa.test`);
  - bases y archivos en `mkdtemp(join(tmpdir(), 'avisos-'))`, nunca dentro del repo.
- No se modifica ningún test de #14 ni anterior (los 260 anteriores a #15). Los tests de #15 que cambian se listan en cada tarea.
- No se tocan `src/cli.ts`, `src/intake.ts`, `src/reporte.ts`, `src/resumen.ts`, `src/tipos.ts`, `src/store.ts`, `src/rutas.ts`, `src/errores.ts`, `src/lectores/`, `src/fuentes/gmail.ts`, `src/fuentes/gmail-http.ts`, `test/ayudas.ts`, `test/buzon-falso.ts`, `test/gmail-http.test.ts`, `package.json`, `fixtures/`, `.gitignore`, `.github/workflows/` ni `docs/`.
- No hay dependencias nuevas. No se commitea. Sintaxis borrable: sin `enum` ni parameter properties; imports con `.ts` e `import type`; identificadores y mensajes en español; sin `console` en `src/fuentes/`; con `exactOptionalPropertyTypes` se arman los opcionales con `...(x === undefined ? {} : { x })`.
- Mensajes y salidas sin contenido: nunca refresh token, client secret, access token, cuerpo de respuesta, URL, `ackId` ni nombres de recursos.

## Agrupación por implementador

| Grupo | Tareas | Por qué |
|---|---|---|
| **A (acoplado: un solo implementador, en este orden)** | D2 → D3 | D2 cambia la firma de `crearSuscriptor` (`CuentaDeServicio` → `Credenciales`) y el tipo `DependenciasRecibir.crearSuscriptor`, que usan `recibir.ts` y todos los tests de avisos. D3 quita `credenciales` de `ConfigAvisos` (tipo que D2 usa) y borra `CuentaDeServicio`/`test/cuenta-de-servicio.ts` (que los tests de D2 todavía importan hasta que D2 los migra). Ambas escriben `test/recibir-avisos.test.ts` y `test/privacidad.test.ts`. |
| **B** | D1 | Solo `oauth.ts`, `autorizar-gmail.ts` y sus tests. No comparte archivos ni interfaces con A: el literal del scope de Pub/Sub está en los dos lados y lo fijan tests distintos (CA-P15 en D1, CA-P17 en D2). **Puede ir en paralelo con A y con C.** |
| **C** | D4 | Solo `README.md` y `test/docs.test.ts`. Documenta variables, comandos, salidas y códigos ya congelados en la spec técnica. **Puede ir en paralelo con A y B.** |
| Coordinador | D5 | Verificación integral, después de A, B y C. |

Cuenta de tests (para detectar tareas mal hechas): partida 303; D1 +3; D2 +1; D3 −1; D4 0. **Final: 306** (303 − 1 + 4). Cada tarea reporta su propia diferencia respecto del estado en que la encontró.

---

## D1 · Scopes en `oauth.ts` y opción `--con-avisos` (grupo B)

- **Archivos:** `src/fuentes/oauth.ts`, `src/autorizar-gmail.ts` (cambiar); `test/oauth.test.ts` (agregar 2 tests); `test/autorizar-gmail.test.ts` (agregar 1 test).
- **Estado que escribe:** ninguno propio. El archivo de credenciales que escribe `autorizar-gmail` conserva sus tres campos (`clientId`, `clientSecret`, `refreshToken`).
- **Lee:** spec técnica §2.7, §4.4 y §10 (detalle de «CA-P15 (oauth, unit)» y «CA-P15 (autorizar-gmail, E2E en proceso)»); spec funcional CA-P15 (punto «Reautorizar»); diseño decisión 21. En el repo: `src/fuentes/oauth.ts` entero, `src/autorizar-gmail.ts` entero y los tests existentes `test/oauth.test.ts` (patrón `fetchGoogle`, `navegador`) y `test/autorizar-gmail.test.ts` (helper `correr`).
- **Qué hacer:**
  1. `oauth.ts`: agregar `SCOPE_PUBSUB = 'https://www.googleapis.com/auth/pubsub'` y `SCOPES_AVISOS = [SCOPE, SCOPE_PUBSUB]`; `SCOPE` no cambia. `autorizar(o)` recibe `scopes?: readonly string[]` (por defecto `[SCOPE]`). La URL lleva `scope: scopes.join(' ')`. Reemplazar la comprobación `scopes.length !== 1 || scopes[0] !== SCOPE` por la comparación de conjuntos de §4.4 (mismo lugar, mismo código `scope_distinto`). Nada más cambia.
  2. `autorizar-gmail.ts`: `parseArgs` suma `'con-avisos': { type: 'boolean' }`; `leerArgumentos` devuelve `conAvisos`; con la opción se pasa `scopes: SCOPES_AVISOS` a `autorizar` (sin la opción, no se pasa `scopes`). `USO` pasa a `Uso: npm run autorizar-gmail -- --cuenta <email> [--credenciales <ruta>] [--con-avisos]`. El archivo guardado y los mensajes (incluido el de éxito) no cambian.
- **Tests nuevos:**
  - `test/oauth.test.ts`: `CA-P15: autorizar con los scopes de avisos pide gmail.readonly y pubsub en la URL y acepta exactamente ese conjunto, en cualquier orden` y `CA-P15: con los scopes de avisos, un acceso sin pubsub, con un scope de más, solo gmail o sin scope da scope_distinto; sin scopes sigue exigiendo solo gmail.readonly`. El canje con otro `scope` se arma con `fetchGoogle({ canje: { cuerpo: { access_token: 'acceso-de-prueba-no-real', refresh_token: 'refresh-de-prueba-no-real', scope: '…', token_type: 'Bearer' } } })`. Además fijar `SCOPE_PUBSUB === 'https://www.googleapis.com/auth/pubsub'`.
  - `test/autorizar-gmail.test.ts`: `CA-P15: --con-avisos guarda los mismos tres campos con 0600 y un acceso parcial no guarda nada` (con el `correr` local; incluye `USO` con la opción y `['--con-avisos', 'x']` → `USO`, código 1).
- **CA:** CA-P15 (reautorizar).
- **Verificación:** `node --test test/oauth.test.ts test/autorizar-gmail.test.ts && npm run typecheck && npm test` (+3 respecto de antes; `CA-G1` a `CA-G4` de #14 sin editar y en verde).
- **Depende de:** nada.

## D2 · Cliente de Pub/Sub con el refresh token y `recibir` (grupo A, primero; acoplada con D3)

- **Archivos:** `src/fuentes/pubsub-http.ts`, `src/recibir.ts` (cambiar); `test/suscriptor-falso.ts`, `test/pubsub-http.test.ts`, `test/recibir-avisos.test.ts`, `test/privacidad.test.ts` (adaptar).
- **Estado que escribe:** el access token de Pub/Sub, solo en memoria (closure de `crearSuscriptor`).
- **Lee:** spec técnica §2.2, §2.5, §4.5, §4.6, §9.1 y §10 (detalle de CA-P15 «recibir, credenciales compartidas» y «recibir, sin scope», CA-P17, CA-P18 y CA-P20); spec funcional CA-P15 (puntos 2 y 3), CA-P17, CA-P18; diseño decisiones 22 y 23. En el repo: `src/fuentes/pubsub-http.ts` (funciones `pedirToken`, `pedido`, `leerJson`, `soltar`) y los cuatro archivos de test; para encontrar todo lo que usa la cuenta de servicio: `grep -n "cuentaDePrueba\|EMAIL_SERVICIO\|escribirCuentaDeServicio\|CuentaDeServicio" src/*.ts src/fuentes/*.ts test/*.ts`.
- **Qué hacer:**
  1. `pubsub-http.ts`: `crearSuscriptor(config, cred: Credenciales, deps)`; `import type { Credenciales }` en lugar de `CuentaDeServicio`. `pedirToken` hace `POST` con `client_id`, `client_secret`, `refresh_token`, `grant_type=refresh_token` y `scope=https://www.googleapis.com/auth/pubsub` (§4.5); se van `createSign`, `b64url`, `iat`/`exp` y la firma. Mapeo de errores del token según §4.5: 429/5xx → `cuota_o_servidor`; 400/401 → leer el cuerpo **solo para el campo `error`**: `invalid_scope` o `invalid_grant` → `scope_faltante`, otro → `credencial_invalida`; otro no-2xx → `no_autorizado`; 2xx con `scope` sin pubsub → `ErrorPubSub('scope_faltante', null)`. `CodigoErrorPubSub` suma `scope_faltante`; el mensaje de ese código agrega `: volvé a correr npm run autorizar-gmail con --con-avisos` (como `refresh_invalido` en `gmail-http.ts`). `transitorio` sigue siendo solo `red` y `cuota_o_servidor`. El cuerpo de un error nunca se copia.
  2. `recibir.ts`: `DependenciasRecibir.crearSuscriptor: (config: ConfigAvisos, cred: Credenciales, señal) => Suscriptor` y su valor por defecto `(config, cred, señal) => crearSuscriptorHttp(config, cred, { señal })`; quitar el import de `leerCuentaDeServicio` y `CuentaDeServicio`, la constante `servicio` y la condición `servicio !== null`; `d.crearSuscriptor(avisos, cred, d.señal)`. **No tocar `gmail-avisos.ts` ni `credenciales.ts` en esta tarea** (siguen con las cuatro variables hasta D3: `leerConfigAvisos` todavía exige `GMAIL_PUBSUB_CREDENCIALES`, que `recibir` ya no lee).
  3. `test/suscriptor-falso.ts`: exportar `CRED_PRUEBA` (las credenciales de Gmail de #14, §9.1) e `import type { Credenciales }`; la respuesta del endpoint de token suma `scope: 'https://www.googleapis.com/auth/pubsub'`. No cambia nada más.
  4. `test/pubsub-http.test.ts`: reemplazar `cuentaDePrueba().cuenta` por `CRED_PRUEBA`; el test `CA-P17: el token se pide con un JWT RS256…` pasa a ser `CA-P17: el token se pide con grant_type=refresh_token, las credenciales de Gmail y scope pubsub, sin JWT` (formulario exacto, sin `assertion`); quitar toda referencia a `EMAIL_SERVICIO`, `createVerify`, la clave y `token_uri`; el test `CA-P18: los errores son códigos de una lista cerrada sin cuerpo, token, secreto ni nombres de recursos` suma las filas de `scope_faltante` y `credencial_invalida` de §10 y comprueba que ni el refresh token ni el client secret aparecen en `message` ni `stack`.
  5. `test/recibir-avisos.test.ts`: reemplazar `CA-P15: un archivo de cuenta de servicio inseguro hace salir a recibir con 1 antes de abrir la base` por `CA-P15: recibir usa las credenciales de Gmail del archivo también para Pub/Sub, con un token propio y scope acotado` y `CA-P15: un refresh token sin scope pubsub hace salir a recibir con 1 y la instrucción de reautorizar, después del watch y de la sincronización inicial y sin confirmar` (detalle en §10; el archivo `GMAIL_CREDENCIALES` se escribe en línea). Migrar a `CRED_PRUEBA`/`cred` los usos de `crearSuscriptorHttp` y quitar la aserción del PEM de `CA-P11`. `conPrueba` puede seguir escribiendo el archivo de cuenta de servicio y definiendo `GMAIL_PUBSUB_CREDENCIALES` hasta D3 (la variable aún es obligatoria para `leerConfigAvisos`).
  6. `test/privacidad.test.ts`, `CA-P20`: `crearSuscriptor = (config, cred, señal) => crearSuscriptor(config, cred, { … })`; quitar `cuentaDePrueba`, la clave del PEM y `cuenta-avisos@empresa.test` de las listas; agregar el refresh token y el client secret (ya están entre los valores de Gmail) y el access token de Pub/Sub si faltara. El entorno sigue definiendo `GMAIL_PUBSUB_CREDENCIALES` hasta D3.
- **CA:** CA-P15 (credenciales compartidas y sin scope), CA-P17, CA-P18, CA-P20 (adaptación).
- **Verificación:** `node --test test/pubsub-http.test.ts test/recibir-avisos.test.ts test/privacidad.test.ts && npm run typecheck && npm test` (+1 respecto de antes: un test de CA-P15 se reemplaza por dos).
- **Depende de:** nada en código (no necesita D1). Mismo implementador que D3.

## D3 · Retiro de la cuenta de servicio y de la cuarta variable (grupo A, después de D2)

- **Archivos:** `src/fuentes/gmail-avisos.ts` (cambiar); `src/fuentes/credenciales.ts` y `test/credenciales.test.ts` (volver a `main`); `test/cuenta-de-servicio.ts` (borrar); `test/gmail-avisos.test.ts`, `test/recibir-avisos.test.ts`, `test/privacidad.test.ts` (adaptar).
- **Estado que escribe:** ninguno.
- **Lee:** spec técnica §2.1, §2.4, §4.1, §8 y §10 (detalle de CA-P13, CA-P16, CA-P20, CA-P21); spec funcional CA-P13, CA-P16, CA-P21; diseño decisiones 24 y 25.
- **Qué hacer:**
  1. `gmail-avisos.ts`: `VARIABLES_AVISOS` pierde `credenciales` y `ConfigAvisos` también; el mensaje de faltantes pasa a `…: definí las tres o ninguna.`. Lo demás de `leerConfigAvisos` no cambia (itera sobre las claves de `VARIABLES_AVISOS`). `GMAIL_PUBSUB_CREDENCIALES` deja de ser una variable conocida: definida sola, no activa los avisos.
  2. `git checkout main -- intake/src/fuentes/credenciales.ts intake/test/credenciales.test.ts` (se van `CuentaDeServicio`, `leerCuentaDeServicio`, el refactor `leerJson` y el test `CA-P15` de la cuenta de servicio). Borrar `test/cuenta-de-servicio.ts`.
  3. `test/gmail-avisos.test.ts`: `ENV` sin `GMAIL_PUBSUB_CREDENCIALES` y sin `credenciales` en el resultado esperado; los casos de «vacías» sin esa variable; mensaje con `definí las tres o ninguna`; el test pasa a llamarse `CA-P13: leerConfigAvisos devuelve null sin variables, la config con las tres y lanza nombrando las que faltan o las inválidas`; sumar el caso «solo `GMAIL_PUBSUB_CREDENCIALES` (la retirada) → `null`».
  4. `test/recibir-avisos.test.ts`: `conPrueba` sin `rutaServicio`, sin `escribirCuentaDeServicio` y sin `GMAIL_PUBSUB_CREDENCIALES`; el test de CA-P13 recorre solo las tres variables; sacar imports que queden sin uso (`cuentaDePrueba`, `escribirCuentaDeServicio`, `chmodSync` si ya no se usa).
  5. `test/privacidad.test.ts`: `CA-P20` sin archivo de cuenta de servicio ni `GMAIL_PUBSUB_CREDENCIALES`; `CA-P21` sin `cuenta-de-servicio.ts` en la lista (`suscriptor-falso.ts` sigue) y «esos cuatro archivos»; `CA-P16` suma `ni oauth.ts` (los tres archivos no matchean `/from '[^']*oauth\.ts'/`) y el nombre pasa a `CA-P16: gmail-avisos.ts, pubsub-http.ts y recibir.ts no abren listeners, no importan módulos de servidor ni oauth.ts`.
- **CA:** CA-P13, CA-P16, CA-P20, CA-P21.
- **Verificación:** `git diff --exit-code main -- src/fuentes/credenciales.ts test/credenciales.test.ts` (vacío) `&& ! grep -rnE "CuentaDeServicio|createSign|private_key|cuenta-de-servicio|cuentaDePrueba|escribirCuentaDeServicio" src test && node --test test/gmail-avisos.test.ts test/recibir-avisos.test.ts test/privacidad.test.ts test/credenciales.test.ts && npm run typecheck && npm test` (−1 respecto de antes: se va el test de la cuenta de servicio de `credenciales.test.ts`).
- **Depende de:** D2 (mismo implementador).

## D4 · README y test de docs (grupo C, en paralelo)

- **Archivos:** `README.md`, `test/docs.test.ts` (cambiar el test `CA-P23`, que es de #15).
- **Estado que escribe:** ninguno.
- **Lee:** spec técnica §5 (salida y códigos), §7 (contenido de la subsección y «Además») y §10 (detalle de CA-P23); spec funcional CA-P23 y «Qué queda afuera»; diseño decisiones 2, 19, 21, 23, 26. En el README: la fila de `autorizar-gmail` de la tabla de comandos, «Qué pedirle a IT», «Autorizar» (paso 3) y la subsección «Avisos por Pub/Sub (modo continuo)» entera. Para ubicar lo que sobra: `grep -n -i "cuenta de servicio\|cuatro\|GMAIL_PUBSUB_CREDENCIALES\|pubsub.json\|service-accounts\|chmod 600" README.md`.
- **Qué hacer:**
  - fila de `autorizar-gmail` de la tabla de comandos: suma `[--con-avisos]`;
  - «Autorizar»: el paso 3 pasa a «solo `gmail.readonly` (o `gmail.readonly` y Pub/Sub con `--con-avisos`)» y se agrega, al final de la sección, qué hace `--con-avisos` y que es la reautorización para los avisos;
  - «Qué pedirle a IT» (la viñeta de delegación de dominio): decir que no hay cuenta de servicio ni **delegación de dominio** (conservar la cadena `delegación de dominio`, la fija `CA-G32`) y remitir a «Avisos por Pub/Sub»;
  - subsección «Avisos por Pub/Sub (modo continuo)»: reescribir según §7 de la spec técnica: «Qué hace» con tres variables; «Qué pedirle a IT» con `gcloud services enable pubsub.googleapis.com`, topic, permiso de publicación a `gmail-api-push@system.gserviceaccount.com`, suscripción y `add-iam-policy-binding … --member=user:legales@<dominio> --role=roles/pubsub.subscriber` solo sobre la suscripción; nuevo paso «Reautorizar `legales@` una vez» con `npm run autorizar-gmail -- --cuenta legales@<dominio> --credenciales /srv/intake/gmail.json --con-avisos` (revisar la sintaxis real en «Autorizar» y en `src/autorizar-gmail.ts`), qué hacer ante `sin_refresh_token` y que el consentimiento debe incluir Pub/Sub; tabla de variables con solo las tres y la aclaración de que las credenciales son las de Gmail; fila y explicación de `scope_faltante`, y `permiso` ahora apunta a `roles/pubsub.subscriber` de `legales@` o a la API sin habilitar; «Privacidad y red» y «Límites» sin cuenta de servicio y con el aviso del control de sesión de Google Cloud;
  - eliminar toda mención de la cuenta de servicio como mecanismo, `GMAIL_PUBSUB_CREDENCIALES`, el archivo de clave y «la política de la organización tiene que permitir crear claves»;
  - ejemplos solo con `<proyecto>`, `<topic>`, `<suscripcion>`, `<dominio>`, `legales@empresa.test` y rutas como `/srv/intake/gmail.json`; ningún valor con forma de credencial, ni `GOCSPX-`, `ya29.`, `googleusercontent` ni `PRIVATE KEY`.
- **Test (`test/docs.test.ts`, `CA-P23`):** actualizar la lista de cadenas según §10 (sin `GMAIL_PUBSUB_CREDENCIALES`; con `add-iam-policy-binding`, `--con-avisos`, `https://www.googleapis.com/auth/pubsub`, `scope_faltante`, `sin_refresh_token`) y comprobar que el README no contiene `GMAIL_PUBSUB_CREDENCIALES` ni `gcloud iam service-accounts`. No tocar `CA-S19` ni `CA-G32` (siguen pasando: no borrar `INTAKE_BASE`, `infraestructura aprobada`, `0600`, `delegación de dominio`, `Desktop app`, `Internal`, `refresh_invalido`, `chmod 600`, etc.).
- **CA:** CA-P23.
- **Verificación:** `node --test test/docs.test.ts && ! grep -nE 'GOCSPX-|ya29\.|googleusercontent|PRIVATE KEY|GMAIL_PUBSUB_CREDENCIALES|gcloud iam service-accounts' README.md && npm test`.
- **Depende de:** nada (lo que documenta está congelado en la spec técnica).

## D5 · Verificación final (coordinador)

- **Archivos:** ninguno.
- **Comandos** (después de D1 a D4):
  1. `cd intake && npm run typecheck && npm test`: **306** tests, todos en verde (303 − 1 + 4).
  2. `cd intake && npm start` sale con 0 (su salida no cambió; lo cubre `CA-S17` de `test/reporte.test.ts`).
  3. `git diff --exit-code main -- intake/src/cli.ts intake/src/intake.ts intake/src/reporte.ts intake/src/resumen.ts intake/src/tipos.ts intake/src/store.ts intake/src/rutas.ts intake/src/errores.ts intake/src/lectores intake/src/fuentes/gmail.ts intake/src/fuentes/credenciales.ts intake/package.json intake/fixtures intake/test/ayudas.ts intake/test/credenciales.test.ts .github docs .gitignore`.
  4. `git diff main -- intake/test/credenciales.test.ts intake/test/gmail-http.test.ts intake/test/oauth.test.ts intake/test/autorizar-gmail.test.ts intake/test/privacidad.test.ts intake/test/docs.test.ts intake/test/buzon-falso.ts | grep '^-[^-]'` vacío (respecto de `main` solo hay agregados).
  5. `git diff main -- intake/src/fuentes/oauth.ts intake/src/autorizar-gmail.ts`: solo el delta de §2.7 y §4.4 (`SCOPE_PUBSUB`, `SCOPES_AVISOS`, `scopes`, comparación por conjunto, `--con-avisos`, `USO`); `SCOPE` y el flujo de #14 sin cambios.
  6. `git status --porcelain` solo muestra los archivos de §8, `test/cuenta-de-servicio.ts` figura como borrado, y `git status --porcelain --ignored | grep -E '\.(sqlite|db)|gmail.*\.json|pubsub.*\.json'` sale vacío.
  7. `grep -rn "console\." intake/src/fuentes` sin resultados; `grep -rln "console\." intake/src` da solo `cli.ts`, `recibir.ts` y `autorizar-gmail.ts`; `grep -rn "node:sqlite" intake/src` solo da `src/store.ts`.
  8. `grep -rnE "CuentaDeServicio|createSign|private_key|cuenta-de-servicio|cuentaDePrueba|escribirCuentaDeServicio|GMAIL_PUBSUB_CREDENCIALES" intake/src intake/test` solo da las líneas del test de CA-P13 (variable retirada) y del de CA-P23 (README sin ella); `grep -rn "node:crypto" intake/src/fuentes/pubsub-http.ts` vacío; `grep -nE "from .*oauth" intake/src/fuentes/pubsub-http.ts intake/src/fuentes/gmail-avisos.ts intake/src/recibir.ts` vacío.
  9. Recorrer la tabla CA → test (spec técnica §10): cada nombre existe (`grep -rn "CA-P" intake/test`) y CA-P1 a CA-P24 aparecen en al menos un test o en la fila de existentes.
  10. Smoke sin red de los errores de configuración: `cd intake && INTAKE_BASE=$(mktemp -d)/b.sqlite GMAIL_CLIENT_ID=x GMAIL_CLIENT_SECRET=x GMAIL_REFRESH_TOKEN=x GMAIL_PUBSUB_TOPIC=t npm run recibir` sale con 1 nombrando `GMAIL_PUBSUB_PROYECTO, GMAIL_PUBSUB_SUSCRIPCION` y `definí las tres o ninguna`, sin crear la base.
- **CA:** CA-P24 y control de todos.
- **Depende de:** D1 a D4.

## Cobertura CA → tarea (delta)

| CA | Tareas | CA | Tareas |
|---|---|---|---|
| CA-P13 | D3 | CA-P20 | D2, D3 |
| CA-P15 | D1 (reautorizar), D2 (credenciales compartidas y sin scope) | CA-P21 | D3 |
| CA-P16 | D3 | CA-P23 | D4 |
| CA-P17 | D2 | CA-P24 | D5 |
| CA-P18 | D2 | CA-P1 a CA-P12, CA-P14, CA-P19, CA-P22 | sin cambios (ya cubiertos) |
