---
task: issue-13-estado-sqlite
type: tareas
repo: legales-pedidos
fuentes: 04-spec-funcional-estado-sqlite.md (CA-S1…CA-S19), 05-spec-tecnica-estado-sqlite.md (§1–§9), 03-design-discussion-estado-sqlite.md (D1–D16)
---

# Tareas: estado persistente en SQLite (#13)

Rutas relativas a `intake/` y comandos desde ahí. Cada tarea termina con `npm run typecheck && npm test` en verde, además de su comando propio. Aplican las restricciones de §8 de la [spec técnica](05-spec-tecnica-estado-sqlite.md). No se tocan `src/lectores/`, `fixtures/bandeja-demo/esperado.json`, `.github/workflows/`, `src/tipos.ts`, `test/ayudas.ts` ni `package.json`. No se modifican los 182 tests existentes (solo se agregan tests y, en T6, se extrae una función local). Solo datos `@empresa.test`. Las bases van en `mkdtemp(join(tmpdir(), 'store-'))`, nunca dentro del repo. No se commitea.

## Agrupación por implementador

| Grupo | Tareas | Por qué van juntas |
|---|---|---|
| **A (acoplado, un solo implementador)** | T1 → T3 → T4 → T5 → T6 | T1 crea `estadoInicial`/`avanzar`/`resultadoDe`/`PasoMensaje`, que usa T4. T3 y T4 escriben el mismo archivo y el mismo estado (`src/store.ts`, esquema, `#db`). T5 y T6 usan `abrirStore`/`procesarNuevos`, que crean T3 y T4. |
| **B** | T2 | Solo `src/reporte.ts`, `src/cli.ts` y sus tests. Usa `procesarBandeja`, cuya firma no cambia. Se puede hacer en paralelo con A. |
| **C** | T7 | `.gitignore`, `README.md` y `test/docs.test.ts`. Documenta las firmas congeladas en §2. Se puede hacer en paralelo. |
| Coordinador | T8 | Verificación integral, después de A, B y C. |

Referencias para los tests (spec técnica §8):
```ts
const L = 'laura.gomez@empresa.test', MR = 'martin.ruiz@empresa.test';
const M01 = 'NDA con Acme Logística S.A. para evaluar la integración del sistema de envíos';
const C01 = 'Necesito un NDA con Acme Logística para evaluar la integración de envíos, también lo mandé por mail';
const ordenDemo = (ms: MensajeEntrante[]) => [...ms].sort((a, b) =>
  a.recibidoEn !== b.recibidoEn ? (a.recibidoEn < b.recibidoEn ? -1 : 1) : a.idOrigen < b.idOrigen ? -1 : a.idOrigen > b.idOrigen ? 1 : 0);
```

---

## T1 · Partir el núcleo (grupo A)

- **Archivos:** `src/intake.ts` y `test/intake.test.ts` (solo agregar tests).
- **Estado que escribe:** `Estado` en memoria (dueño: `intake.ts`). Nada en disco.
- **Lee:** spec técnica §2.1 y D1, D3 y D5 del diseño. El diff de referencia está en el prototipo, en `proto/src/intake.ts`, contra `intake/src/intake.ts`. En el prototipo `avanzar` devuelve `void` y la función se llama `estadoDesde`. Acá tiene que devolver `PasoMensaje[]` y llamarse `estadoInicial(previo?)`.
- **Qué hacer:** exportar `interface Estado` y `type PasoMensaje`, y crear `estadoInicial`, `avanzar` y `resultadoDe` según §2.1, moviendo el cuerpo actual sin cambiar ninguna regla. `procesarBandeja` queda en tres líneas. `intake.ts` no importa `node:sqlite` ni `store.ts`.
- **Tests nuevos (`test/intake.test.ts`):**
  1. `CA-S6: avanzar devuelve un paso por mensaje en orden cronológico, con pedidoId o ya_procesado`: tres mensajes desordenados (dos sin relación y un repetido). Los pasos salen ordenados por fecha, `pedidoId` es `P-0001`/`P-0002` y el repetido es `ya_procesado`.
  2. `CA-S8: estadoInicial con un resultado previo continúa la numeración y no vuelve a derivar`: `procesarBandeja([m01 completo])` da `P-0001` derivado. Con `estadoInicial({ resultado, mensajes: [m01] })`, avanzar con un mensaje sin relación crea `P-0002`, y una respuesta en el hilo de m01 no agrega derivaciones.
  3. `CA-S16: procesarBandeja equivale a estadoInicial + avanzar + resultadoDe y no modifica la entrada`: con la entrada congelada (`Object.freeze`), el `JSON.stringify` de las dos vías es igual.
- **CA:** CA-S6, CA-S8 y CA-S16 (unit).
- **Verificación:** `node --test test/intake.test.ts test/escenario.test.ts && npm run typecheck && npm test` (182 + 3).
- **Depende de:** nada.

## T2 · `armarReporte` y el CLI sin base (grupo B)

- **Archivos:** `src/reporte.ts` (crear), `src/cli.ts`, `test/reporte.test.ts` (crear) y `test/cli.test.ts` (solo agregar tests).
- **Estado que escribe:** ninguno.
- **Lee:** spec técnica §2.3; spec funcional CA-S16 y CA-S17.
- **Qué hacer:**
  1. **Antes de editar**, guardar la referencia: `npm start -- --salida "$TMP/antes.json" > "$TMP/antes.txt"`, con `TMP=$(mktemp -d)`.
  2. Crear `armarReporte` (§2.3) y reemplazar `cli.ts:35-42` por la llamada. Ni `reporte.ts` ni `cli.ts` importan `node:sqlite` ni `store.ts`.
- **Tests nuevos:**
  - `test/reporte.test.ts`:
    - `CA-S17: armarReporte devuelve las claves en orden y evaluacion solo si hay esperado`: con un resultado chico, `Object.keys` es igual a la lista de CA-S17, y con `esperado: null` da `evaluacion: null`. Con la demo y su `esperado`, `evaluacion` es igual a `evaluar(...)`.
    - `CA-S17: resumen(armarReporte(demo)) es igual al stdout de npm start`: `spawnSync(process.execPath, ['src/cli.ts', 'fixtures/bandeja-demo'], { cwd: INTAKE })`, stdout igual a `resumen(...) + '\n'`.
  - `test/cli.test.ts`:
    - `CA-S16: el CLI con --salida no crea ninguna base aunque INTAKE_BASE esté definida`: `cwd` = carpeta `mkdtemp`, ruta absoluta a `src/cli.ts` y a la demo, `--salida reporte.json` y `env: { ...process.env, INTAKE_BASE: join(tmp, 'base.sqlite') }`. Código 0, la carpeta solo tiene `reporte.json` y `base.sqlite` no existe.
    - `CA-S16: intake.ts, cli.ts, reporte.ts y resumen.ts no importan node:sqlite ni store.ts`: lee los cuatro archivos y comprueba que no aparezcan `node:sqlite` ni `store.ts`.
- **CA:** CA-S16 (E2E y estático) y CA-S17.
- **Verificación:** `node --test test/reporte.test.ts test/cli.test.ts && npm start -- --salida "$TMP/despues.json" > "$TMP/despues.txt" && diff "$TMP/antes.txt" "$TMP/despues.txt" && diff "$TMP/antes.json" "$TMP/despues.json" && npm run typecheck && npm test`.
- **Depende de:** nada (puede ir en paralelo con T1).

## T3 · Store: ruta, apertura, esquema y lecturas (grupo A, acoplada con T4)

- **Archivos:** `src/store.ts` (crear) y `test/store.test.ts` (crear).
- **Estado que escribe:** el archivo SQLite (creación con `0600`, esquema v1, `user_version`).
- **Lee:** spec técnica §2.2, §3, §4.1, §4.2, §4.4 y §5; spec funcional CA-S1 a CA-S4 y CA-S13 (lectura); diseño D10 a D13.
- **Qué hacer:** `VARIABLE_BASE`, `RutaBaseInvalida`, `BaseIncompatible`, `resolverRutaBase`, `abrirStore` y la clase `Store`, exportada solo como tipo, con `#db`, `#ruta`, `leerResultado`, `leerErroresLectura`, `leerCursor` y `cerrar`. `procesarNuevos` lanza `Error('pendiente')` hasta T4. Ayuda local `texto(v, tabla)` (§3).
- **Tests nuevos (`test/store.test.ts`):**
  - `CA-S1: resolverRutaBase usa el argumento, después INTAKE_BASE, y sin ruta, vacía o :memory: lanza RutaBaseInvalida` (pasa `env` explícito; el mensaje contiene `INTAKE_BASE`).
  - `CA-S2: abrirStore rechaza rutas dentro del repo (también por enlace) o con carpeta inexistente, sin crear el archivo`: casos `fileURLToPath(new URL('../estado.sqlite', import.meta.url))`, la raíz del repo, un `symlinkSync` en tmp hacia `intake/test` y `join(tmp, 'no-existe', 'b.sqlite')`. En cada caso se comprueba con `existsSync` que no se creó el archivo.
  - `CA-S2: una ruta relativa se resuelve contra el cwd`: `process.chdir(tmp)`, `abrirStore('rel.sqlite')`, existe `join(tmp, 'rel.sqlite')`, y se restaura el cwd en `finally`.
  - `CA-S3: …` (parte de creación): `statSync(ruta).mode & 0o777 === 0o600`, y desde una segunda `DatabaseSync`, `user_version` 1 y los 9 nombres en `sqlite_schema`. `leerResultado` da los seis arreglos vacíos, `leerErroresLectura` da `[]` y `leerCursor('gmail')` da `null`. La parte de reapertura se completa en T4, en el mismo test.
  - `CA-S4: user_version desconocida, tablas ajenas o archivo que no es SQLite lanzan BaseIncompatible sin modificar el archivo`: se preparan tres archivos (con una `DatabaseSync` aparte: `PRAGMA user_version = 2`; `CREATE TABLE otra(x)`; texto plano), se guardan sus bytes con `readFileSync` y, después de `assert.throws(..., BaseIncompatible)`, los bytes son iguales.
- **CA:** CA-S1, CA-S2, CA-S3 (creación) y CA-S4 (apertura).
- **Verificación:** `node --test test/store.test.ts && npm run typecheck && npm test`.
- **Depende de:** nada para compilar. Lo hace el mismo implementador que T1 y T4.

## T4 · Store: `procesarNuevos` con transacción, diferencia, errores y cursores (grupo A, acoplada con T1 y T3)

- **Archivos:** `src/store.ts` y `test/store.test.ts`.
- **Estado que escribe:** todas las tablas (§3) dentro de una transacción por tanda.
- **Lee:** spec técnica §4.3 y §5; spec funcional, reglas 1 a 5 y CA-S3 a CA-S15; diseño D4 a D9. Referencia: `proto/src/store.ts` (`procesarNuevos`), que devuelve un número. Acá tiene que devolver `ResultadoEntrada[]`, usar `PasoMensaje`, verificar los IDs y proteger el `ROLLBACK` con `isTransaction`.
- **Qué hacer:** `procesarNuevos` y `#aplicar` según §4.3, usando `estadoInicial`, `avanzar`, `resultadoDe` y `formatearId` de T1.
- **Tests nuevos (`test/store.test.ts`, con `mensaje()` de `test/ayudas.ts`):**
  - `CA-S3: …`: completar la reapertura. Después de una tanda con un error y un cursor, `cerrar` + `abrirStore` dan el mismo `leerResultado`, `leerErroresLectura` y `leerCursor`.
  - `CA-S4: pedidos con IDs no contiguos lanzan BaseIncompatible al procesar y la base no cambia`: con dos pedidos y una segunda conexión, `UPDATE pedidos SET id = 'P-0009' WHERE id = 'P-0002'`. Después, `assert.throws(() => s.procesarNuevos({ mensajes: [nuevo] }), BaseIncompatible)`, `mensajes` sigue con 2 filas y `leerResultado()` funciona.
  - `CA-S7: un idOrigen repetido en la tanda o ya guardado da ya_procesado y no agrega filas`.
  - `CA-S8: después de reabrir, el próximo pedido es P-0003 y un pedido derivado no se vuelve a derivar`.
  - `CA-S9: hilo, ID en asunto y duplicado se asocian contra pedidos de una tanda anterior`: tres subcasos con base nueva cada uno. Tanda 1: m01 de Laura (`idOrigen: 'nda-acme@empresa.test'`, 13:00). Tanda 2: respuesta en el hilo, asunto «Consulta P-0001» de Laura, o chat de Martín con C01 a las 14:00. Se comprueba `fusiones.at(-1).motivo` y `pedidoId: 'P-0001'`.
  - `CA-S11: un mensaje con fecha anterior al último procesado se fusiona por duplicado con un pedido guardado y sus eventos llevan su recibidoEn`: tanda 1 con m01 a las 13:00. Tanda 2 con un chat de Martín, C01, a las 12:30. Fusión `duplicado` con `P-0001`, eventos `mensaje_asociado` y `solicitante_agregado` con `en` 12:30, y `P-0001.mensajes` con los dos `idOrigen` en orden de procesamiento.
  - `CA-S11: el original de un hilo que llega después de su respuesta no se asocia hacia atrás`.
  - `CA-S12: los errores de lectura se registran una vez, salen como error después de los mensajes y una tanda solo con errores guarda el cursor`.
  - `CA-S13: leerCursor da null sin valor; los cursores se guardan con la tanda, se sobrescriben, son por fuente y persisten al reabrir`.
  - `CA-S14: una excepción del núcleo deja la base sin cambios, se relanza y el store sigue usable`: un mensaje con `adjuntos: null as never` después de dos válidos. `assert.throws`, 0 filas en `mensajes`, y la tanda válida después se procesa bien.
  - `CA-S15: con otro escritor activo procesarNuevos falla sin escribir y después funciona`: otra `DatabaseSync` hace `BEGIN IMMEDIATE`, `assert.throws(..., { errcode: 5 })` y `ROLLBACK` en la otra. Después la misma tanda da `procesado`.
- **CA:** CA-S3 (reapertura), CA-S4 (IDs), CA-S7, CA-S8, CA-S9, CA-S11 (unit), CA-S12, CA-S13, CA-S14 (núcleo) y CA-S15.
- **Verificación:** `node --test test/store.test.ts && npm run typecheck && npm test`.
- **Depende de:** T1 y T3.

## T5 · E2E de la demo sobre la base (grupo A)

- **Archivos:** `test/store.e2e.test.ts` (crear).
- **Estado que escribe:** ninguno del producto. Solo bases temporales.
- **Lee:** spec funcional CA-S6, CA-S7, CA-S10, CA-S11 (tercer punto) y CA-S14 (primer punto); spec técnica §8. Referencia: `proto/run.ts`.
- **Tests:**
  - `CA-S6: la demo en una tanda da el mismo ResultadoIntake que procesarBandeja, 19 procesados y el error de c08`: compara `JSON.stringify`; las entradas `procesado` siguen `ordenDemo(mensajes)`; la última es `{ clase: 'error', archivo: 'chat/c08.json', motivo: 'autor_desconocido' }`.
  - `CA-S7: reprocesar la demo da 19 ya_procesado, el mismo resultado y una sola fila de error; [...demo, ...demo] da 19 procesados`.
  - `CA-S10: la demo ordenada partida en k = 0…19, y en tres tandas con reapertura, da el mismo resultado`: una base por k.
  - `CA-S11: la demo en el orden de leerBandeja cortada en k = 12 da 13 pedidos (m06 llega antes que chat:c04)`: `pedidos.length === 13` y los pedidos de la tanda 1 conservan sus IDs (`P-0001…` en el mismo orden que una base con solo la tanda 1).
  - `CA-S14: un fallo a mitad de la escritura deja las 9 tablas idénticas, el cursor anterior y el store usable`:
    1. Tanda 1: `ordenDemo(...).slice(0, 5)` con el cursor `{ demo: 'a' }`.
    2. Desde otra conexión, crear el trigger de §8 con `>= 10` y volcar las 9 tablas (`SELECT *` de cada una).
    3. Procesar el resto con `errores` y el cursor `{ demo: 'b' }`: `assert.throws`.
    4. El volcado es igual al de antes y `leerCursor('demo') === 'a'`.
    5. Hacer `DROP TRIGGER` desde otra conexión, reprocesar la misma tanda en el mismo store: funciona, y el resultado es igual a `procesarBandeja(demo)`.
- **CA:** CA-S6, CA-S7, CA-S10, CA-S11 y CA-S14 (E2E).
- **Verificación:** `node --test test/store.e2e.test.ts && npm test`.
- **Depende de:** T4.

## T6 · Privacidad de lo persistido (grupo A)

- **Archivos:** `test/privacidad.test.ts`.
- **Estado que escribe:** ninguno del producto.
- **Lee:** spec funcional CA-S18; diseño D15.
- **Qué hacer:**
  1. Extraer la recolección de asuntos, líneas, adjuntos, base64 y valores del test existente a una función local `async function cadenasSensibles(mensajes, resultado)` que devuelva `listas`. El test CA-22 conserva su nombre y sus aserciones.
  2. Agregar `CA-S18: las filas de eventos, avisos y errores_lectura de la base no contienen cadenas sensibles`:
     - procesar la demo con `errores` en una base `mkdtemp`;
     - abrir una segunda `DatabaseSync` sobre el archivo y, para cada tabla (`eventos`, `avisos`, `errores_lectura`), comprobar que `JSON.stringify(db.prepare('SELECT * FROM <t> ORDER BY orden').all())` no esté vacío y no contenga ninguna cadena de `listas`;
     - además, `JSON.stringify(store.leerErroresLectura())` cumple lo mismo.
- **CA:** CA-S18.
- **Verificación:** `node --test test/privacidad.test.ts && npm test`.
- **Depende de:** T4.

## T7 · `.gitignore`, README y test de documentación (grupo C)

- **Archivos:** `../.gitignore`, `README.md` y `test/docs.test.ts` (crear).
- **Estado que escribe:** ninguno.
- **Lee:** spec funcional CA-S5 y CA-S19, reglas 1 a 5 y «Qué queda afuera»; spec técnica §2.2, §5 y §6.
- **Qué hacer:**
  - Agregar al `.gitignore` raíz, en un bloque comentado («bases del Intake: tienen contenido»), las líneas `*.sqlite`, `*.sqlite-*`, `*.db` y `*.db-*`.
  - En el README, reemplazar la frase de la línea 31 por: el CLI de demo lee archivos locales, no usa la red y no guarda nada; el estado de la corrida vive en memoria.
  - Agregar una sección «Estado persistente (para conectores)» con:
    - un ejemplo de 6 a 8 líneas (`resolverRutaBase(arg)` o `INTAKE_BASE`, `abrirStore`, `procesarNuevos({ mensajes, errores, cursores })`, `leerCursor`, `cerrar`);
    - qué devuelve cada entrada;
    - la regla de idempotencia y la de mensajes fuera de orden, con su límite;
    - que no hay ruta por defecto y que rechaza rutas dentro del repo;
    - el permiso `0600`;
    - en negrita, que **el archivo SQLite contiene el contenido de los mensajes y de los pedidos y tiene que vivir en infraestructura aprobada**.
  - En «Pendiente», marcar #13 como hecho o ajustar el texto.
- **Tests (`test/docs.test.ts`):**
  - `CA-S5: el .gitignore raíz ignora *.sqlite, *.sqlite-*, *.db y *.db-*`: lee `../../.gitignore` desde `import.meta.url` y busca las cuatro líneas exactas.
  - `CA-S19: el README documenta INTAKE_BASE, la API, la regla de fuera de orden, que la base tiene contenido y que va en infraestructura aprobada`: el README contiene `INTAKE_BASE`, `abrirStore`, `procesarNuevos`, `leerCursor`, `infraestructura aprobada`, `0600`, la palabra `contenido` y no contiene `todo el estado vive en memoria`.
- **CA:** CA-S5 y CA-S19.
- **Verificación:** `node --test test/docs.test.ts && git -C .. check-ignore intake/x.sqlite intake/x.sqlite-journal intake/x.db intake/x.db-wal && npm test` (los archivos no hace falta que existan).
- **Depende de:** nada (las firmas que documenta están congeladas en §2.2).

## T8 · Verificación integral (coordinador)

- **Archivos:** ninguno.
- **Comandos:**
  1. `cd intake && npm run typecheck && npm test`: los 182 tests de antes más los nuevos, todos en verde.
  2. `cd intake && npm start`: igual que `antes.txt` de T2.
  3. `git diff --exit-code -- intake/fixtures/bandeja-demo/esperado.json intake/src/lectores .github`
  4. `git diff --stat -- intake/test` solo muestra agregados en los tests existentes, salvo la extracción de `cadenasSensibles` en `privacidad.test.ts`.
  5. `git status --porcelain --ignored | grep -E '\.(sqlite|db)'` vacío.
  6. `grep -rn "node:sqlite" intake/src` solo da `src/store.ts`.
  7. Recorrer la tabla CA → test (spec técnica §9): cada nombre existe (`grep -rn "CA-S" intake/test`).
- **CA:** todos (control).
- **Depende de:** T1 a T7.
