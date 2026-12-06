---
task: issue-15-avisos-pubsub
type: tareas
repo: legales-pedidos
revision: 3 (delta sobre lo ya implementado: recorte a lo simulado)
fuentes: 04-spec-funcional-avisos-pubsub.md (CA-P1…CA-P25), 05-spec-tecnica-avisos-pubsub.md (§1–§10, Apéndice), 03-design-discussion-avisos-pubsub.md (decisiones 27–32)
---

# Tareas (delta): dejar solo el ciclo de avisos simulado (#15)

Rutas relativas a `intake/` y comandos desde ahí, salvo los `git` (desde la raíz del repo). **Punto de partida:** lo commiteado (HEAD `87e9194`) tiene el ciclo, el cliente real de Pub/Sub, `cuenta()`/`watch()` HTTP y OAuth con `--con-avisos`; `npm test` da **307** tests en verde. Estas tareas son solo el **delta**: no rehacen `correrContinuo`, `leerConfigAvisos`, `decodificarAviso` ni los tests de `gmail-avisos.test.ts` que no cambian. El delta archivo por archivo está en §8 de la [spec técnica](05-spec-tecnica-avisos-pubsub.md). **Esta PR no cierra #15** (`Refs #15`).

**Reglas para todas las tareas:**
- Cada tarea termina con `npm run typecheck && npm test` en verde, además de su comando propio.
- Restricciones de tests de §9 de la spec técnica:
  - sin red y sin dormir: cliente, suscriptor, reloj y `esperar` inyectados;
  - sin credenciales de Pub/Sub, claves ni PEM; las credenciales de Gmail de prueba son las de `ENV_GMAIL` de `recibir-avisos.test.ts` (`id-cliente-de-prueba`, `secreto-de-prueba-no-real`, `refresh-de-prueba-no-real`, `acceso-de-prueba-no-real`) y los recursos `proyecto-de-prueba`, `topic-de-prueba`, `suscripcion-de-prueba`, `ack-de-prueba-<n>`;
  - solo direcciones `@empresa.test` (`legales@empresa.test`, `sofia.paz@empresa.test`);
  - bases y archivos en `mkdtemp(join(tmpdir(), 'avisos-'))`, nunca dentro del repo.
- No se modifica ningún test de #14 ni anterior (los 260 anteriores a #15).
- No hay dependencias nuevas. **No se commitea** (lo hace el coordinador). Sintaxis borrable: sin `enum` ni parameter properties; imports con `.ts` e `import type`; identificadores y mensajes en español; sin `console` en `src/fuentes/`; con `exactOptionalPropertyTypes` se arman los opcionales con `...(x === undefined ? {} : { x })`.
- Mensajes y salidas sin contenido: nunca refresh token, client secret, access token, cuerpo de respuesta, URL, `ackId` ni nombres de recursos.
- Para volver un archivo a `main` sin commitear: `git restore --source=main -- <ruta>` (desde la raíz; las rutas llevan el prefijo `intake/`).

## Agrupación por implementador

| Grupo | Tareas | Por qué |
|---|---|---|
| **A (acoplado: un solo implementador, en este orden)** | S1 → S2 | S1 crea `ErrorPubSub`, `AvisosNoConectados` y `ConexionAvisos` en `gmail-avisos.ts` y cambia `DependenciasRecibir` (`crearAvisos` reemplaza a `crearSuscriptor`); S2 borra el cliente real, que todavía tiene su propia `ErrorPubSub`, y limpia los dobles que S1 deja de usar. Ambas escriben `test/privacidad.test.ts` y comparten la interfaz `crearAvisos`/`ErrorPubSub`. |
| **B** | S3 | Solo `README.md` y `test/docs.test.ts`. Documenta variables, mensajes y comandos ya congelados en la spec técnica (§5, §7). **Puede ir en paralelo con A.** |
| Coordinador | S4 | Verificación integral, después de A y B. |

Cuenta de tests (para detectar tareas mal hechas): partida **307**; S1 **0** neto (−2 de CA-P15 en `recibir-avisos`, +1 CA-P18, +1 CA-P25); S2 **−12** (8 de `pubsub-http`, 1 de `gmail-http`, 2 de `oauth`, 1 de `autorizar-gmail`); S3 **0**. **Final: 295.** Cada tarea reporta su propia diferencia respecto del estado en que la encontró.

---

## S1 · Conexión de avisos inyectable y falla cerrada por defecto (grupo A, primero)

- **Archivos:** `src/fuentes/gmail-avisos.ts`, `src/recibir.ts` (cambiar); `test/gmail-avisos.test.ts`, `test/recibir-avisos.test.ts`, `test/privacidad.test.ts` (adaptar).
- **Estado que escribe:** ninguno (el ciclo no persiste nada; el cursor sigue siendo de #14).
- **Lee:** spec técnica §1 (límite 2), §2.1, §2.2, §4.3, §4.4, §5 y §10 (filas «cambia» y «nuevo» de `gmail-avisos`, `recibir-avisos` y CA-P20, y el detalle de CA-P11, CA-P13, CA-P14, CA-P18, CA-P20, CA-P25); spec funcional CA-P11, CA-P13, CA-P14, CA-P18 (parte «En esta PR»), CA-P20, CA-P25; diseño decisiones 27 a 30. En el repo: `src/fuentes/gmail-avisos.ts`, `src/recibir.ts` (el bloque de `recibir`), `src/fuentes/pubsub-http.ts` (solo la clase `ErrorPubSub`, para copiarla recortada), `test/suscriptor-falso.ts` (`SuscriptorFalso.pull`: cuenta `maximos` antes de fallar y lanza `fallas.pull.shift()` después de `antesDePull`) y los tres tests.
- **Qué hacer:**
  1. `gmail-avisos.ts`: agregar `CodigoErrorPubSub` (`red`, `cuota_o_servidor`, `no_autorizado`, `permiso`, `no_existe`, `http`), `ErrorPubSub` (mensaje `Pub/Sub: <código>[ (HTTP n)]`, `transitorio` solo para `red` y `cuota_o_servidor`, sin `cause`; sin los códigos `credencial_invalida` ni `scope_faltante` ni la cola `--con-avisos`), `AvisosNoConectados` (mensaje fijo de §2.1) y `ConexionAvisos`. **No tocar `pubsub-http.ts` en esta tarea** (conserva su propia clase hasta S2).
  2. `recibir.ts`: `DependenciasRecibir.crearAvisos` reemplaza a `crearSuscriptor`; default `() => { throw new AvisosNoConectados(); }`; se invoca en el paso 4 de §4.4, **antes de `abrirStore`** y solo si `config !== null`; `crearCliente` vuelve a `(cred, señal) => ClienteGmail` (el default `crearClienteGmail(cred, { señal })` sigue sirviendo); el modo continuo usa `conexion.suscriptor` y `conexion.watch`; sacar los imports de `pubsub-http.ts` y de `ClienteWatch`/`Suscriptor` que queden sin uso; `ErrorPubSub` se importa de `gmail-avisos.ts`; `mensajeDeError` suma `AvisosNoConectados`.
  3. `test/gmail-avisos.test.ts`: importar `ErrorPubSub` de `gmail-avisos.ts` (no de `pubsub-http.ts`); agregar `CA-P18: ErrorPubSub tiene un mensaje de código cerrado y solo red y cuota_o_servidor son transitorios` (§10).
  4. `test/recibir-avisos.test.ts`: adaptar el harness (`conexiones`, `Extra.crearAvisos`, `Extra.sinConexion`; el `crearAvisos` por defecto devuelve `{ suscriptor: sus, watch: buzon }`); `CA-P11` E2E con `p.sus.fallas.pull.push(new ErrorPubSub('permiso', 403))`; `CA-P13` y `CA-P14` con `conexiones` en lugar de `suscriptores`; **borrar** los dos tests `CA-P15`; agregar `CA-P25` (§10); sacar los imports sin uso (`crearClienteGmail`, `crearSuscriptorHttp`, `fetchDeBuzon`, `CRED_PRUEBA`, `fetchDePubSub`, `URL_TOKEN`, `writeFileSync` si ya no se usa). Los demás tests del archivo cambian solo por el harness.
  5. `test/privacidad.test.ts`, solo `CA-P20`: `crearAvisos: () => ({ suscriptor: sus, watch: buzon })`; el error de Pub/Sub pasa a `ErrorPubSub('cuota_o_servidor', 500)` empujado en `antesDePull(2)` y el corte a `antesDePull(3)` (detalle en §10); `crearCliente` sigue siendo el cliente real de Gmail sobre `fetchDeBuzon`; quitar `crearSuscriptor` y `fetchDePubSub` de los imports de ese test y, de las listas de cadenas prohibidas, el access token de Pub/Sub, `id-mensaje-de-prueba` y `linea500`. **No tocar** `CA-P16` ni `CA-P21` (siguen leyendo `pubsub-http.ts`, que se borra en S2).
- **CA:** CA-P11, CA-P13, CA-P14, CA-P18 (contrato), CA-P20, CA-P25 (y el resto de CA-P1 a CA-P12, que siguen pasando por el harness).
- **Verificación:** `node --test test/gmail-avisos.test.ts test/recibir-avisos.test.ts test/privacidad.test.ts && npm run typecheck && npm test` (**307** en total: 0 neto). Además `grep -n "pubsub-http" src/fuentes/gmail-avisos.ts src/recibir.ts` no da resultados.
- **Depende de:** nada. Mismo implementador que S2.

## S2 · Retirar lo que habla con Google y limpiar los dobles (grupo A, después de S1)

- **Archivos:** `src/fuentes/pubsub-http.ts`, `test/pubsub-http.test.ts` (borrar); `src/fuentes/gmail-http.ts`, `test/gmail-http.test.ts`, `src/fuentes/oauth.ts`, `src/autorizar-gmail.ts`, `test/oauth.test.ts`, `test/autorizar-gmail.test.ts` (volver a `main`); `test/suscriptor-falso.ts`, `test/buzon-falso.ts` (recortar); `test/privacidad.test.ts` (adaptar `CA-P16` y `CA-P21`).
- **Estado que escribe:** ninguno.
- **Lee:** spec técnica §2.3, §8, §9.1, §9.2 y §10 (detalle de CA-P16 y CA-P21, y las filas «se van»); spec funcional CA-P15, CA-P16, CA-P17, CA-P19, CA-P21, CA-P24; diseño decisión 31. En el repo: `git diff main -- intake/test/buzon-falso.ts intake/test/suscriptor-falso.ts`.
- **Qué hacer:**
  1. Desde la raíz: `git restore --source=main -- intake/src/fuentes/gmail-http.ts intake/test/gmail-http.test.ts intake/src/fuentes/oauth.ts intake/src/autorizar-gmail.ts intake/test/oauth.test.ts intake/test/autorizar-gmail.test.ts` y `rm intake/src/fuentes/pubsub-http.ts intake/test/pubsub-http.test.ts`.
  2. `test/suscriptor-falso.ts`: quitar `CRED_PRUEBA` (y `import type { Credenciales }`), `PedidoPubSub`, `Falla`, `API`, `URL_TOKEN`, `json` y `fetchDePubSub` (§9.1). `SuscriptorFalso`, `relojFalso`, `CONFIG_PRUEBA` y `TOPIC_PRUEBA` no cambian.
  3. `test/buzon-falso.ts`: en `fetchDeBuzon`, quitar el bloque `POST /watch` y volver a la línea de `/profile` de `main` (`emailAddress: 'legales@empresa.test'`). `BuzonFalso` queda como está (`cuenta()`/`watch()`).
  4. `test/privacidad.test.ts`: `CA-P16` pasa a llamarse `CA-P16: gmail-avisos.ts y recibir.ts no abren listeners, no importan módulos de servidor ni oauth.ts`, revisa solo esos dos archivos y se va la aserción de `pubsub.googleapis.com`; `CA-P21`: `nuevos = ['gmail-avisos.test.ts', 'recibir-avisos.test.ts', 'suscriptor-falso.ts']`; sacar del encabezado los imports sin uso (`crearSuscriptor`, `fetchDePubSub`) si S1 no los sacó.
- **CA:** CA-P15, CA-P17, CA-P18 (mapeo) y CA-P19 salen de la PR; CA-P16, CA-P21, CA-P24.
- **Verificación:** desde la raíz `git diff --exit-code main -- intake/src/fuentes/gmail-http.ts intake/src/fuentes/oauth.ts intake/src/autorizar-gmail.ts intake/test/gmail-http.test.ts intake/test/oauth.test.ts intake/test/autorizar-gmail.test.ts intake/src/fuentes/credenciales.ts intake/package.json && test ! -e intake/src/fuentes/pubsub-http.ts && test ! -e intake/test/pubsub-http.test.ts && ! grep -rnE "pubsub-http|fetchDePubSub|CRED_PRUEBA|SCOPE_PUBSUB|con-avisos" intake/src intake/test --include=*.ts`; luego `cd intake && npm run typecheck && npm test` (**295**: −12 respecto de antes de S2).
- **Depende de:** S1 (mismo implementador).

## S3 · README honesto y test de docs (grupo B, en paralelo con A)

- **Archivos:** `README.md`, `test/docs.test.ts` (cambiar el test `CA-P23`, que es de #15).
- **Estado que escribe:** ninguno.
- **Lee:** spec técnica §5 (salida y mensajes), §7 (contenido de la subsección y «Además») y §10 (detalle de CA-P23); spec funcional CA-P23, CA-P25 y «Alcance de esta PR»; diseño decisión 32. En el repo: `git diff main -- intake/README.md` (para saber qué revertir) y el `CA-P23` actual de `test/docs.test.ts`.
- **Qué hacer:**
  - **Volver a `main`:** la fila de `autorizar-gmail` de la tabla de comandos, la línea de «Qué hace» (solo `gmail.googleapis.com` y `oauth2.googleapis.com`), la viñeta de «Qué pedirle a IT» (`nada de cuenta de servicio ni delegación de dominio: …`, conservar `delegación de dominio`), el paso 3 de «Autorizar» y el párrafo sobre `--con-avisos`, y la frase de «Estado persistente» (`Quedan afuera: Pub/Sub (#15), …`). Lo más simple: `git diff main -- intake/README.md` y deshacer a mano esos hunks.
  - **Reescribir** «Avisos por Pub/Sub (modo continuo)» según §7: abre con **Estado** (ciclo implementado y probado con simulación; conexión real pendiente; #15 sigue abierto; con las tres variables `recibir` sale con 1 y `Los avisos de Pub/Sub todavía no están conectados a Google: …`); «Qué hace el ciclo»; «Cuando se conecte» con el bloque de `gcloud` (API, topic, publisher de `gmail-api-push@system.gserviceaccount.com`, suscripción con `--ack-deadline=60 --expiration-period=never`, `roles/pubsub.subscriber` solo sobre la suscripción a «la identidad que lea la suscripción», aclarando que cuál es no está decidido); «Variables» (las tres); salida y `--intervalo`; «Errores del ciclo»; «Límites». **Sin** `--con-avisos`, scope `pubsub`, `scope_faltante`, `sin_refresh_token`, `GMAIL_PUBSUB_CREDENCIALES`, `gcloud iam service-accounts` ni que `recibir` ya hable con `pubsub.googleapis.com`.
  - La tabla de «Códigos de salida y errores» conserva la fila del modo continuo y suma el caso «tres variables y sin conexión → stderr con el mensaje, código 1».
  - La línea `[#15]` de «Pendiente»: «avisos por Pub/Sub pull y renovación del watch (parcial: el ciclo está implementado y probado con simulación; la conexión real con Google sigue pendiente, ver «Avisos por Pub/Sub (modo continuo)»)». No dice «hecho».
  - Ejemplos solo con `<proyecto>`, `<topic>`, `<suscripcion>`, `<dominio>`, `legales@empresa.test` y rutas como `/srv/intake/gmail.json`; ningún valor con forma de credencial.
- **Test (`test/docs.test.ts`, `CA-P23`):** la lista de cadenas y las prohibidas de §10; la línea `[#15]` incluye `parcial` y `pendiente` y no incluye `hecho`; se quita la aserción sobre `Pub/Sub (#15)` en «Estado persistente». No tocar `CA-S19` ni `CA-G32`. Las cadenas prohibidas se arman con concatenación (`'--con' + '-avisos'`) para que el test no se encuentre a sí mismo.
- **CA:** CA-P23.
- **Verificación:** `node --test test/docs.test.ts && ! grep -nE 'GOCSPX-|ya29\.|googleusercontent|PRIVATE KEY|GMAIL_PUBSUB_CREDENCIALES|gcloud iam service-accounts|--con-avisos|scope_faltante|sin_refresh_token' README.md && npm test` (conteo sin cambios respecto del estado en que se encontró).
- **Depende de:** nada (el mensaje y las salidas están congelados en la spec técnica).

## S4 · Verificación final (coordinador)

- **Archivos:** ninguno.
- **Comandos** (después de S1 a S3), desde la raíz salvo indicación:
  1. `cd intake && npm run typecheck && npm test`: **295** tests, todos en verde (307 − 12 + 0 + 0).
  2. `cd intake && npm start` sale con 0 (su salida no cambió; lo cubre `CA-S17` de `test/reporte.test.ts`).
  3. Lo que tiene que ser idéntico a `main` (§10.1): `git diff --exit-code main -- intake/src/cli.ts intake/src/intake.ts intake/src/reporte.ts intake/src/resumen.ts intake/src/tipos.ts intake/src/store.ts intake/src/rutas.ts intake/src/errores.ts intake/src/lectores intake/src/fuentes/gmail.ts intake/src/fuentes/gmail-http.ts intake/src/fuentes/credenciales.ts intake/src/fuentes/oauth.ts intake/src/autorizar-gmail.ts intake/package.json intake/fixtures intake/test/ayudas.ts intake/test/credenciales.test.ts intake/test/gmail-http.test.ts intake/test/oauth.test.ts intake/test/autorizar-gmail.test.ts .github docs .gitignore`.
  4. `test ! -e intake/src/fuentes/pubsub-http.ts && test ! -e intake/test/pubsub-http.test.ts`; `git diff --stat main -- intake/src` solo muestra `recibir.ts` y `fuentes/gmail-avisos.ts`.
  5. `git diff main -- intake/test/privacidad.test.ts intake/test/docs.test.ts intake/test/buzon-falso.ts | grep '^-[^-]'` vacío (solo agregados).
  6. `grep -rn "console\." intake/src/fuentes` sin resultados; `grep -rln "console\." intake/src` da solo `cli.ts`, `recibir.ts` y `autorizar-gmail.ts`; `grep -rn "node:sqlite" intake/src` solo da `src/store.ts`.
  7. `grep -rnE "pubsub-http|con-avisos|scope_faltante|SCOPE_PUBSUB|SCOPES_AVISOS|fetchDePubSub|CRED_PRUEBA|CuentaDeServicio|createSign|private_key" intake/src intake/test` solo da líneas de `test/docs.test.ts`.
  8. `git status --porcelain --ignored | grep -E '\.(sqlite|db)|gmail.*\.json|pubsub.*\.json'` vacío.
  9. Recorrer la tabla CA → test (§10): cada nombre existe (`grep -rn "CA-P" intake/test`); CA-P15, CA-P17 y CA-P19 no tienen test (fuera de la PR) y lo dice la spec funcional; CA-P18 solo el contrato.
  10. Smoke sin red (`cd intake`):
      - `INTAKE_BASE=$(mktemp -d)/b.sqlite GMAIL_CLIENT_ID=x GMAIL_CLIENT_SECRET=x GMAIL_REFRESH_TOKEN=x GMAIL_PUBSUB_PROYECTO=p GMAIL_PUBSUB_TOPIC=t GMAIL_PUBSUB_SUSCRIPCION=s npm run recibir` sale con 1 con `Los avisos de Pub/Sub todavía no están conectados a Google: …`, stdout vacío y sin crear el archivo de la base;
      - lo mismo con solo `GMAIL_PUBSUB_TOPIC=t` sale con 1 nombrando `GMAIL_PUBSUB_PROYECTO, GMAIL_PUBSUB_SUSCRIPCION` y `definí las tres o ninguna`;
      - con las tres variables pero sin `GMAIL_CLIENT_*` sale con 1 con el mensaje de credenciales de #14 (no con el de avisos): las credenciales se chequean antes.
  11. Confirmar con el dueño que la PR queda como `Refs #15` (no `Closes`) y que #15 sigue abierto.
- **CA:** CA-P24 y control de todos.
- **Depende de:** S1 a S3.

## Cobertura CA → tarea (delta)

| CA | Tareas | CA | Tareas |
|---|---|---|---|
| CA-P11 (E2E) | S1 | CA-P20 | S1 |
| CA-P13, CA-P14 (E2E) | S1 | CA-P21 | S2 |
| CA-P16 | S2 | CA-P22 | sin cambios (ya cubierto) |
| CA-P18 (contrato de `ErrorPubSub`) | S1 | CA-P23 | S3 |
| CA-P25 | S1 | CA-P24 | S2 (retiro), S4 (control) |
| CA-P1 a CA-P10, CA-P12 | sin cambios de lógica; el harness cambia en S1 | CA-P15, CA-P17, CA-P19 y el mapeo de CA-P18 | **fuera de la PR** (S2 retira su código y tests) |
