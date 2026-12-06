---
task: issue-15-avisos-pubsub
type: tareas
repo: legales-pedidos
revision: 4 (delta sobre lo ya implementado: sin ninguna conexión)
fuentes: 04-spec-funcional-avisos-pubsub.md (CA-P1…CA-P25), 05-spec-tecnica-avisos-pubsub.md (§1–§10, Apéndice), 03-design-discussion-avisos-pubsub.md (decisiones 33–38)
---

# Tareas (delta): dejar solo el ciclo de avisos, sin cableado ni configuración (#15)

Rutas relativas a `intake/` y comandos desde ahí, salvo los `git` (desde la raíz del repo). **Punto de partida:** HEAD `f510a67`; `npm test` da **297** tests en verde. Ese árbol tiene el ciclo más el cableado en `recibir` (variables `GMAIL_PUBSUB_*`, `leerConfigAvisos`, `crearAvisos`, `AvisosNoConectados`, falla cerrada) y la subsección de README. Estas tareas son solo el **delta**: no tocan `correrContinuo`, `decodificarAviso`, `topeDePull`, `ErrorPubSub` ni los tests de `gmail-avisos.test.ts` que no se mencionan. El delta archivo por archivo está en §8 de la [spec técnica](05-spec-tecnica-avisos-pubsub.md). **Esta PR no cierra #15** (`Refs #15`).

**Reglas para todas las tareas:**
- Cada tarea termina con `npm run typecheck && npm test` en verde, además de su comando propio.
- Restricciones de tests de §9 de la spec técnica:
  - sin red y sin dormir: suscriptor, watch, reloj y `esperar` inyectados;
  - sin variables de entorno de Pub/Sub, sin credenciales de Pub/Sub, sin claves ni PEM; los recursos de prueba son `TOPIC_PRUEBA` y `ack-de-prueba-<n>`; las credenciales de Gmail de prueba (solo en CA-P20) son `id-cliente-de-prueba`, `secreto-de-prueba-no-real`, `refresh-de-prueba-no-real` y `acceso-de-prueba-no-real`;
  - solo direcciones `@empresa.test` (`legales@empresa.test`, `sofia.paz@empresa.test`);
  - bases y archivos en `mkdtemp(join(tmpdir(), 'avisos-'))`, nunca dentro del repo.
- No se modifica ningún test de #14 ni anterior (los 260 anteriores a #15) ni `test/recibir.test.ts`.
- No hay dependencias nuevas. **No se commitea** (lo hace el coordinador). Sintaxis borrable: sin `enum` ni parameter properties; imports con `.ts` e `import type`; identificadores y mensajes en español; sin `console` en `src/fuentes/`; con `exactOptionalPropertyTypes` se arman los opcionales con `...(x === undefined ? {} : { x })`.
- Mensajes y salidas sin contenido: nunca refresh token, client secret, access token, cuerpo de respuesta, URL, `ackId` ni nombres de recursos.
- Para volver un archivo a `main` sin commitear: `git restore --source=main -- <ruta>` (desde la raíz; las rutas llevan el prefijo `intake/`).
- Los tests nuevos copian el estilo de `test/gmail-avisos.test.ts` y del viejo `test/recibir-avisos.test.ts` (que se borra en T3: **leerlo antes**, o con `git show HEAD:intake/test/recibir-avisos.test.ts`).

## Agrupación por implementador

| Grupo | Tareas | Por qué |
|---|---|---|
| **A (acoplado: un solo implementador, en este orden)** | T1 → T2 → T3 | T1 crea `test/vuelta-de-prueba.ts` (`crearVuelta`), que usan T1 y T2. T2 y T3 escriben el mismo archivo (`test/privacidad.test.ts`). T3 borra símbolos de `gmail-avisos.ts` y el archivo `recibir-avisos.test.ts`, de cuyo contenido salen los tests de T1 y T2. |
| **B** | T4 | Solo `README.md` y `test/docs.test.ts`. No usa ninguna interfaz de A. **Puede ir en paralelo con A.** |
| Coordinador | T5 | Verificación integral, después de A y B. |

Cuenta de tests (para detectar tareas mal hechas): partida **297**; T1 **+6** (303); T2 **0** (303); T3 **−12** (291: −11 de `recibir-avisos.test.ts`, −1 de `CA-P13` en `gmail-avisos.test.ts`); T4 **0**. **Final: 291.** Cada tarea reporta su propia diferencia respecto del estado en que la encontró.

---

## T1 · Test de integración del ciclo con la base real (grupo A, primero)

- **Archivos:** `test/vuelta-de-prueba.ts` (nuevo), `test/gmail-avisos.e2e.test.ts` (nuevo).
- **Estado que escribe:** ninguno propio. Los tests escriben en bases temporales (`mkdtemp`) a través de `abrirStore` y `sincronizar` de #14.
- **Lee:** spec técnica §9, §9.2, §9.3 y §10 (detalle E1 a E6); spec funcional CA-P1, CA-P4, CA-P5, CA-P6, CA-P10, CA-P12, CA-P21; diseño decisión 35. En el repo: `src/fuentes/gmail-avisos.ts` (`Continuo`), `src/fuentes/gmail.ts` (`sincronizar`, `Destino`), `src/recibir.ts` (`lineaInforme`, y la `vuelta` interna que `crearVuelta` copia), `test/suscriptor-falso.ts`, `test/buzon-falso.ts` (`BuzonFalso`, `correo`, `demo`) y el viejo `test/recibir-avisos.test.ts` (harness `conPrueba` y los 5 tests que se reubican).
- **Qué hacer:**
  1. `test/vuelta-de-prueba.ts`: exportar `OpcionesVuelta` y `crearVuelta(o)` tal como están en §9.3 (sincroniza con `sincronizar(o.cliente, o.destino)`, imprime `lineaInforme(inf)` si el modo no es incremental o hay entradas, `ErrorGmail` transitorio → `error('<mensaje>; se reintenta en N s')` y `false`, señal abortada → `false`, cualquier otro error se relanza).
  2. `test/gmail-avisos.e2e.test.ts`: harness `conCiclo` de §9.2 (sin `recibir`: llama a `correrContinuo` directo, con `abrirStore(base)` abierto y cerrado en cada `correr`, `procesarNuevos` envuelto para dejar `'guardar'` en la bitácora y llamar a `alGuardar`, `ac` reasignable) y los seis tests E1 a E6 de §10 con los **nombres exactos** de la tabla: `CA-P1, CA-P4: …`, `CA-P5: si guardar la tanda falla el ciclo rechaza …`, `CA-P5: un fallo transitorio de la sincronización …`, `CA-P6: avisos repetidos …`, `CA-P10: sin avisos, el respaldo guarda un mail …` y `CA-P5, CA-P12: si la señal llega durante la sincronización que guarda …`. Cada uno con las aserciones de su detalle en §10 (E1 compara `resultado(base)` con `procesarBandeja(correos)` de `leerBandeja(DEMO)`; E4 compara `resultado(base)` antes y después).
  3. No tocar `recibir-avisos.test.ts` ni `src/` en esta tarea: el ciclo y `lineaInforme` ya existen.
- **CA:** CA-P1, CA-P4, CA-P5, CA-P6, CA-P10, CA-P12 (integración con base real).
- **Verificación:** `node --test test/gmail-avisos.e2e.test.ts` (6 en verde) y `npm run typecheck && npm test` (**303**: +6).
- **Depende de:** nada. Mismo implementador que T2 y T3.

## T2 · CA-P20 (privacidad) sobre `correrContinuo` directo (grupo A, después de T1)

- **Archivos:** `test/privacidad.test.ts`.
- **Estado que escribe:** ninguno (base temporal en `mkdtemp`).
- **Lee:** spec técnica §9.3 y §10 (detalle de CA-P20); spec funcional CA-P20; diseño decisión 36. En el repo: el test `CA-P20` actual de `test/privacidad.test.ts` (llama a `recibir`) y `test/vuelta-de-prueba.ts` de T1.
- **Qué hacer:** reescribir **solo** el cuerpo del test `CA-P20` (renombrarlo a `CA-P20: la salida y los errores del ciclo no contienen contenido, direcciones, ackId, nombres de recursos ni credenciales`):
  1. En lugar de `recibir(...)`: abrir `abrirStore(base)` y llamar a `correrContinuo({ topic: TOPIC_PRUEBA, intervaloMs: 10_000, suscriptor: sus, watch: buzon, sincronizar, ahora: reloj.ahora, esperar: reloj.esperar, salida, error, señal: ac.signal })`, donde `sincronizar = crearVuelta({ cliente: crearClienteGmail({ clientId, clientSecret, refreshToken }, { fetch: fetchDeBuzon(buzon, { snippet }), esperar: async () => {}, señal: ac.signal }), destino: store, salida, error, señal: ac.signal, segundos: 10 })`. Cerrar el store en `finally` antes de releer la base para `cadenasSensibles`.
  2. Los ganchos de `sus.antesDePull`, la lista de líneas esperadas y `sus.acks` quedan como están; `error` = `['Pub/Sub: cuota_o_servidor (HTTP 500); se reintenta en 10 s']`; ya no hay código de salida (la promesa vuelve).
  3. `recursos` = `['proyecto-de-prueba', 'topic-de-prueba']`; sacar `GMAIL_PUBSUB_*` del entorno (ya no hay `env`); `credenciales` = las tres de Gmail más `acceso-de-prueba-no-real`.
  4. No tocar `CA-P16`, `CA-P21` ni `CA-P22` (son de T3 los dos primeros). Importar `correrContinuo` y `TOPIC_PRUEBA`; agregar `import { crearVuelta } from './vuelta-de-prueba.ts'`.
- **CA:** CA-P20.
- **Verificación:** `node --test test/privacidad.test.ts && npm run typecheck && npm test` (**303**: 0 neto).
- **Depende de:** T1 (`crearVuelta`). Mismo implementador que T1 y T3.

## T3 · Retirar el cableado y la configuración (grupo A, después de T2)

- **Archivos:** `src/recibir.ts` (volver a `main`); `src/fuentes/gmail-avisos.ts` (recortar); `test/recibir-avisos.test.ts` (borrar); `test/gmail-avisos.test.ts`, `test/suscriptor-falso.ts`, `test/privacidad.test.ts` (adaptar).
- **Estado que escribe:** ninguno.
- **Lee:** spec técnica §2.1, §2.2, §2.3, §8 y §10 (filas CA-P13, CA-P14, CA-P16, CA-P21, CA-P25 y el detalle de CA-P16 y CA-P21); spec funcional CA-P13, CA-P14, CA-P16, CA-P21, CA-P24, CA-P25; diseño decisiones 33 y 34. En el repo: `git diff main -- intake/src/recibir.ts` (lo que se descarta), `src/fuentes/gmail-avisos.ts`, y los tres tests.
- **Qué hacer:**
  1. Desde la raíz: `git restore --source=main -- intake/src/recibir.ts` y `git rm -f intake/test/recibir-avisos.test.ts` (o `rm`).
  2. `src/fuentes/gmail-avisos.ts`: borrar `VARIABLES_AVISOS`, `ConfigAvisosInvalida`, `ConfigAvisos`, `NOMBRE_VALIDO`, `leerConfigAvisos`, `topicCompleto`, `AvisosNoConectados` y `ConexionAvisos`. Dejar un comentario en `Continuo.topic`: `// opaco: se pasa tal cual a watch.watch`. No tocar el resto (§2.1).
  3. `test/gmail-avisos.test.ts`: borrar `ENV`, `rechaza` y el test `CA-P13: leerConfigAvisos …`; sacar `ConfigAvisosInvalida`, `leerConfigAvisos` y `topicCompleto` del import.
  4. `test/suscriptor-falso.ts`: borrar `CONFIG_PRUEBA` (queda `TOPIC_PRUEBA`).
  5. `test/privacidad.test.ts`: `CA-P16` pasa a llamarse `CA-P16: gmail-avisos.ts no abre listeners, no importa módulos de servidor ni oauth.ts` y revisa solo `src/fuentes/gmail-avisos.ts`; `CA-P21`: `nuevos = ['gmail-avisos.test.ts', 'gmail-avisos.e2e.test.ts', 'suscriptor-falso.ts', 'vuelta-de-prueba.ts']` y la aserción de `demo(` y `buzon-falso.ts` se hace sobre `gmail-avisos.e2e.test.ts`; sacar los imports que queden sin uso.
- **CA:** CA-P13, CA-P14, CA-P25 salen de la PR; CA-P16, CA-P21, CA-P24.
- **Verificación:** desde la raíz `git diff --exit-code main -- intake/src/recibir.ts intake/test/recibir.test.ts && test ! -e intake/test/recibir-avisos.test.ts && ! grep -rnE "leerConfigAvisos|topicCompleto|VARIABLES_AVISOS|ConfigAvisos|AvisosNoConectados|ConexionAvisos|crearAvisos|CONFIG_PRUEBA" intake/src intake/test`; luego `cd intake && npm run typecheck && npm test` (**291**: −12 respecto de antes de T3). `git diff --stat main -- intake/src` solo muestra `intake/src/fuentes/gmail-avisos.ts`.
- **Depende de:** T2 (mismo implementador; T3 borra `recibir-avisos.test.ts`, que T1 y T2 usan como referencia).

## T4 · README mínimo y test de docs (grupo B, en paralelo con A)

- **Archivos:** `README.md`, `test/docs.test.ts` (cambiar solo el test `CA-P23`, que es de #15).
- **Estado que escribe:** ninguno.
- **Lee:** spec técnica §7 (la línea exacta) y §10 (detalle de CA-P23); spec funcional CA-P23 y «Alcance de esta PR»; diseño decisión 37. En el repo: `git diff main -- intake/README.md` y el `CA-P23` actual de `test/docs.test.ts`.
- **Qué hacer:**
  1. Desde la raíz: `git restore --source=main -- intake/README.md`; después reemplazar en «Pendiente» la línea de `[#15]` por la de §7 (`… avisos por Pub/Sub pull y renovación del watch (parcial: ciclo de avisos simulado en \`src/fuentes/gmail-avisos.ts\`, sin conexión a Google ni integración en \`recibir\`; sigue abierto). La bandeja de demo sigue siendo la base de los tests: ningún test usa mails reales.`). No agregar nada más al README.
  2. `test/docs.test.ts`: reescribir `CA-P23` con el nombre `CA-P23: el README solo marca #15 como parcial y simulado, y no promete variables ni comandos de una conexión que no existe`: la línea de `[#15]` en «Pendiente» (buscada como en `CA-G32`, con `indexOf('## Pendiente')`) incluye `parcial`, `simulado`, `gmail-avisos.ts`, `sin conexión`, `recibir` y `abierto`, y no incluye `hecho`; el README no contiene ninguna de: `'GMAIL_' + 'PUBSUB'`, `'gcloud ' + 'pubsub'`, `'--con' + '-avisos'`, `'scope' + '_faltante'`, `'sin_refresh' + '_token'`, `'todavía no están ' + 'conectados'`, `'Avisos por ' + 'Pub/Sub'`, `'GOCSPX' + '-'`, `'ya29' + '.'`, `'google' + 'usercontent'`, `'PRIVATE' + ' KEY'`. No tocar `CA-S5`, `CA-S19` ni `CA-G32`. Respecto de `main` el archivo solo debe tener líneas agregadas.
- **CA:** CA-P23.
- **Verificación:** `node --test test/docs.test.ts && ! grep -nE 'GMAIL_PUBSUB|gcloud pubsub|con-avisos|scope_faltante|sin_refresh_token|GOCSPX-|ya29\.|googleusercontent|PRIVATE KEY' README.md && npm test` (conteo sin cambios respecto del estado en que se encontró); desde la raíz `git diff --stat main -- intake/README.md` da `1 insertion(+), 1 deletion(-)`.
- **Depende de:** nada.

## T5 · Verificación final (coordinador)

- **Archivos:** ninguno.
- **Comandos** (después de T1 a T4), desde la raíz salvo indicación:
  1. `cd intake && npm run typecheck && npm test`: **291** tests, todos en verde (297 + 6 + 0 − 12 + 0).
  2. `cd intake && npm start` sale con 0 (su salida no cambió; lo cubre `CA-S17` de `test/reporte.test.ts`).
  3. **Idénticos a `main`** (§10.1): `git diff --exit-code main -- intake/src/recibir.ts intake/test/recibir.test.ts intake/src/cli.ts intake/src/intake.ts intake/src/reporte.ts intake/src/resumen.ts intake/src/tipos.ts intake/src/store.ts intake/src/rutas.ts intake/src/errores.ts intake/src/lectores intake/src/fuentes/gmail.ts intake/src/fuentes/gmail-http.ts intake/src/fuentes/credenciales.ts intake/src/fuentes/oauth.ts intake/src/autorizar-gmail.ts intake/package.json intake/fixtures intake/test/ayudas.ts intake/test/credenciales.test.ts intake/test/gmail-http.test.ts intake/test/oauth.test.ts intake/test/autorizar-gmail.test.ts .github docs .gitignore`: salida vacía, **incluido `intake/src/recibir.ts`**.
  4. `git diff --name-only main -- intake` da exactamente: `intake/README.md`, `intake/src/fuentes/gmail-avisos.ts`, `intake/test/buzon-falso.ts`, `intake/test/docs.test.ts`, `intake/test/gmail-avisos.e2e.test.ts`, `intake/test/gmail-avisos.test.ts`, `intake/test/privacidad.test.ts`, `intake/test/suscriptor-falso.ts`, `intake/test/vuelta-de-prueba.ts`. `git diff --stat main -- intake/src` solo muestra `gmail-avisos.ts`.
  5. `test ! -e intake/src/fuentes/pubsub-http.ts && test ! -e intake/test/pubsub-http.test.ts && test ! -e intake/test/recibir-avisos.test.ts`.
  6. `git diff main -- intake/test/privacidad.test.ts intake/test/docs.test.ts intake/test/buzon-falso.ts | grep '^-[^-]'` vacío (solo agregados).
  7. `grep -rln "GMAIL_PUBSUB" intake --exclude-dir=node_modules` vacío; `grep -rnE "leerConfigAvisos|topicCompleto|VARIABLES_AVISOS|ConfigAvisos|AvisosNoConectados|ConexionAvisos|crearAvisos|CONFIG_PRUEBA" intake/src intake/test` vacío; `grep -rnE "pubsub-http|con-avisos|scope_faltante|SCOPE_PUBSUB|SCOPES_AVISOS|fetchDePubSub|CRED_PRUEBA|CuentaDeServicio|createSign|private_key" intake/src intake/test` vacío.
  8. `grep -rn "console\." intake/src/fuentes` sin resultados; `grep -rln "console\." intake/src` da solo `cli.ts`, `recibir.ts` y `autorizar-gmail.ts`; `grep -rn "node:sqlite" intake/src` solo da `src/store.ts`.
  9. `git status --porcelain --ignored | grep -E '\.(sqlite|db)|gmail.*\.json|pubsub.*\.json'` vacío.
  10. Recorrer la tabla CA → test (§10): cada nombre existe (`grep -rn "CA-P" intake/test`); CA-P13, CA-P14 (propio), CA-P15, CA-P17, CA-P19 y CA-P25 no tienen test y la spec funcional los marca fuera de la PR; CA-P18 solo el contrato.
  11. Smoke sin red (`cd intake`): `INTAKE_BASE=$(mktemp -d)/b.sqlite npm run recibir` sale con 1 con el mensaje de credenciales de #14 sin crear la base, y agregando `GMAIL_PUBSUB_PROYECTO=p GMAIL_PUBSUB_TOPIC=t GMAIL_PUBSUB_SUSCRIPCION=s` da el mismo mensaje.
  12. Confirmar que la PR queda como `Refs #15` (no `Closes`), que #15 sigue abierto y que su descripción cuenta el estado real: ciclo simulado en `gmail-avisos.ts`, sin conexión a Google ni integración en `recibir`.
- **CA:** CA-P24 y control de todos.
- **Depende de:** T1 a T4.

## Cobertura CA → tarea (delta)

| CA | Tareas | CA | Tareas |
|---|---|---|---|
| CA-P1, CA-P4, CA-P5, CA-P6, CA-P10, CA-P12 (integración) | T1 | CA-P20 | T2 |
| CA-P16, CA-P21 | T3 | CA-P22 | sin cambios (ya cubierto) |
| CA-P23 | T4 | CA-P24 | T3 (retiro), T5 (control) |
| CA-P1 a CA-P12 (unit), CA-P18 | sin cambios | CA-P13, CA-P14 (propio), CA-P15, CA-P17, CA-P19, CA-P25 | **fuera de la PR** (T3 retira su código y tests) |
