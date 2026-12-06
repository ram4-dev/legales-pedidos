---
task: issue-23-notificaciones-auditoria-metricas
type: tareas
specs: 04-spec-funcional-notificaciones-auditoria-metricas.md, 05-spec-tecnica-notificaciones-auditoria-metricas.md
---

# Tareas · notificaciones, auditoría y métricas

Todo se corre desde la raíz del worktree. Restricciones comunes (05 §2): TS con `erasableSyntaxOnly`, sin `enum`/`namespace`/`any`/`TODO` (ni esas palabras en comentarios), imports con `.ts` e `import type` aparte, sin `node:*` en `app/src/`, sin dependencias nuevas, datos `@empresa.test`, sin tocar `app/src/contrato/`, `app/test/contrato/`, `intake/`, `docs/issue-workflow.md` ni `.github/`. Los nombres de los tests son los de la tabla 05 §8, literales. Cada tarea deja `cd app && npm run typecheck` en verde (el typecheck incluye los tests).

Sin `app/node_modules` hay que correr antes `cd app && npm ci`.

## Grupo A · lectura, ayudas y los tres módulos (acopladas: un solo implementador, en este orden)

Comparten `app/src/lectura/index.ts` (A1 lo crea y A3 a A5 lo usan), `app/test/ayudas/fuente.ts` y `escena.ts` (A1 y A2 los crean; todos los tests los usan) y el tipo `ResultadoSync`. Cada tarea usa una interfaz que crea una anterior, así que las hace el mismo implementador, con commit al final de cada una. Si A1 o A2 cambian una firma, se corrige en las demás en el mismo grupo.

### A1 · `src/lectura/` y la fuente ficticia
- **Archivos:** crear `app/src/lectura/index.ts` (05 §4.1), `app/test/ayudas/fuente.ts` (05 §6.1) y `app/test/lectura/lectura.test.ts`.
- **Estado que escribe:** las reglas compartidas de lectura (cursor, validación de hechos, clave de idempotencia, orden) y el tipo `ResultadoSync`. No guarda estado.
- **CA:** CA-N1, CA-N2, CA-N3, CA-N4, CA-N5 (parte de funciones: `leerNuevos`, `claveDeHecho`, `compararHechos`, `unaALaVez`).
- **Tests:** los nueve de `lectura.test.ts` de 05 §8. Para la fuente usar `fuenteFicticia('intake', ...)` con algunos hechos de `HECHOS_EJEMPLO`: `leerNuevos(f, ['intake', 'gestor'], { intake: null, gestor: null })` con los 5 del Intake y 4 del Gestor da cursores `intake:5` y `gestor:4`; con `'gestor:1'` como cursor del Intake da `cursor_invalido` en `intake`. `compararHechos`: comparar `intake:10` con `intake:9`, dos `en` con distinto desfase horario que son el mismo instante (`2026-12-01T09:00:00.000Z` y `2026-12-01T06:00:00.000-03:00`) y dos hechos del mismo instante de orígenes distintos. `(typecheck)`: `@ts-expect-error` en un `Leidos<'intake'>` con clave `gestor`, y en `Fuentes<'intake' | 'gestor'>` sin `gestor`.
- **Verificación:** `cd app && npm run typecheck && node --test test/lectura/lectura.test.ts`
- **Depende de:** nada.

### A2 · Escenas de prueba
- **Archivos:** crear `app/test/ayudas/escena.ts` con `enMin`, `numerar`, `escenaMixta`, `escenaMetricas`, `escenaTrampa`, `conTrampa` y `conRepetidos` (05 §6.2 a §6.4).
- **Estado que escribe:** los datos ficticios que usan los tests de A3 a A8. No toca `ficticios.ts` (es del contrato).
- **CA:** ninguno directamente (soporta CA-N2 a CA-N25).
- **Tests:** sin test propio. Se comprueban las cantidades con el comando de abajo y después las usan A3 a A7, cuyos números esperados detectan cualquier error de la escena.
- **Verificación:** `cd app && npm run typecheck && node --input-type=module -e "import('./test/ayudas/escena.ts').then((m) => console.log(m.escenaMixta.length, m.escenaMetricas.length, m.escenaTrampa.length))"` imprime `23 81 27`. Además, con `escenaMetricas`: 26 hechos del Intake, 47 del Gestor, 8 de permisos; en cada origen los `id` son `origen:1…n` contiguos y los `en` son crecientes (no estrictamente).
- **Depende de:** A1 (solo para el typecheck de los tipos que usa; no importa `lectura/`).

### A3 · Notificaciones
- **Archivos:** crear `app/src/notificaciones/index.ts` (05 §4.2) y `app/test/notificaciones/notificaciones.test.ts`.
- **Estado que escribe:** la bandeja, el índice de solicitantes por pedido, las claves vistas y el cursor del Intake y del Gestor del módulo.
- **CA:** CA-N6, CA-N7, CA-N8, CA-N9, y CA-N1 a CA-N5 para este módulo.
- **Tests:** los doce de `notificaciones.test.ts` de 05 §8. La bandeja esperada de la escena de notificaciones es la tabla de 05 §6.2 (8 notificaciones; primer resultado `{ clase: 'ok', nuevos: 20, sinDestinatario: 1 }`; el segundo `{ clase: 'ok', nuevos: 0 }`). En CA-N1, la fuente de permisos de `fuentesFicticias` no tiene que recibir llamadas (`llamadas.length === 0`), y para el typecheck de «no exige permisos» se pasa `{ intake, gestor }` sin `permisos`. Para CA-N6 agregar además un solicitante después del hecho y comprobar que no recibe la notificación anterior; para CA-N7, un segundo `tomado` de otro `requestId` (otra persona) y comprobar que genera otras notificaciones.
- **Verificación:** `cd app && npm run typecheck && node --test test/notificaciones/notificaciones.test.ts`
- **Depende de:** A1, A2.

### A4 · Auditoría
- **Archivos:** crear `app/src/auditoria/index.ts` (05 §4.3) y `app/test/auditoria/auditoria.test.ts`.
- **Estado que escribe:** las entradas de auditoría, las claves vistas y los tres cursores del módulo.
- **CA:** CA-N10, CA-N11, CA-N12, y CA-N1 a CA-N5 para este módulo.
- **Tests:** los trece de `auditoria.test.ts` de 05 §8 (CA-N1 a CA-N5: 6; CA-N10 a CA-N12: 7). El orden esperado y los filtros de la escena son los de 05 §6.2 (23 entradas; `P-0004` 14, `P-0201` 6, `P-0202` 3; `{ pedidoId: 'P-004' }` y `'P-9999'` dan `[]`). Para CA-N11 «no depende del orden de llegada»: fuentes con Intake y permisos primero, `sincronizar()`, y después los hechos del Gestor, `sincronizar()`; el resultado es igual al de una sola tanda. El typecheck de CA-N12: `@ts-expect-error` al llamar `auditoria.borrar(...)`, `auditoria.editar(...)` y asignar `entradas()[0].accion = 'x'`.
- **Verificación:** `cd app && npm run typecheck && node --test test/auditoria/auditoria.test.ts`
- **Depende de:** A1, A2.

### A5 · Métricas
- **Archivos:** crear `app/src/metricas/index.ts` (05 §4.4, con `resumir`, `PENDIENTES` y `crearMetricas`) y `app/test/metricas/metricas.test.ts`.
- **Estado que escribe:** los acumuladores por pedido y globales, las claves vistas y los tres cursores del módulo.
- **CA:** CA-N13 a CA-N21, y CA-N1 a CA-N5 para este módulo.
- **Tests:** los dieciocho de `metricas.test.ts` de 05 §8. Todos los números esperados están en 04 (CA-N13 a CA-N19) y se escriben literales en minutos (`60 * 60_000`…), no calculados con la misma lógica. La escena es `escenaMetricas` (05 §6.3). Para CA-N2 usar la misma escena en una tanda, de a un hecho (en el orden del arreglo, pero el Gestor y el Intake pueden ir mezclados) y repetida con `conRepetidos`; los tres `calcular()` son `deepEqual`. Para CA-N20 `resumir`: `[1,2,3,4]` → `2.5`, `[1,…,10]` → p90 `9`, `[7]`, `[]`, y una lista desordenada con números de varios dígitos (`[100, 9, 25]` → mediana `25`, no la de orden de texto). CA-N21: `calcular()` dos veces `deepEqual` pero `notEqual` por referencia; mutar el primero con un cast no cambia el segundo.
- **Verificación:** `cd app && npm run typecheck && node --test test/metricas/metricas.test.ts`
- **Depende de:** A1, A2.

### A6 · `metricas/README.md` y su test
- **Archivos:** modificar `metricas/README.md` (05 §7.1); crear `app/test/metricas/readme.test.ts`.
- **Estado que escribe:** las definiciones escritas de los indicadores y la lista de pendientes con motivo (usa los nombres de `Indicadores` y `PENDIENTES` de A5).
- **CA:** CA-N22, CA-N23.
- **Tests:** `CA-N22` y `CA-N23` de 05 §8. Leen `metricas/README.md` con `readFileSync(new URL('../../../metricas/README.md', import.meta.url), 'utf8')`, cortan por encabezados `## ` y comprueban: (CA-N22) `## Cómo se calcula` existe y contiene `` `<clave>` `` para cada clave de `Object.keys(crearMetricas(fuentesFicticias()).calcular())`; las 13 líneas originales de «Capacidad» y «Calidad» siguen literales (copiarlas del README actual en el test); (CA-N23) `## Todavía no se calcula` contiene `` `<indicador>` `` para cada entrada de `PENDIENTES`, cada `motivo` tiene texto, los nombres de `PENDIENTES` son exactamente los 9 de 05 §4.4.2, y una tabla del test que asigna cada una de las 13 líneas originales a una clave de `Indicadores` o a un nombre de `PENDIENTES` (05 §7.1 / 04 CA-N23) tiene todas sus claves en esas dos listas; la sección `## Pendiente` ya no contiene `Definir cómo se calcula` y sí `línea de base`.
- **Verificación:** `cd app && npm run typecheck && node --test test/metricas/readme.test.ts`
- **Depende de:** A5.

### A7 · Test de privacidad con mensajes trampa
- **Archivos:** crear `app/test/modulos/privacidad.test.ts`.
- **Estado que escribe:** ninguno.
- **CA:** CA-N25.
- **Tests:** los cuatro `CA-N25` de 05 §8, con `escenaTrampa` (05 §6.4) y `fuentesFicticias(escenaTrampa)` compartidas por los tres módulos (cada módulo con sus fuentes propias). Primero comprobar que la escena cubre las 7 acciones de `ACCIONES_INTAKE`, las 8 del Gestor y las 2 de permisos, y que cada hecho trae las 8 claves trampa. Recorrer: `bandeja()`, `entradas()`, `entradas({ pedidoId })` por cada pedido, `calcular()`, `PENDIENTES` y los tres `ResultadoSync`. Revisar claves recursivamente contra la tabla de 05 §6.4. El caso del hecho inválido usa `accion: 'TRAMPA_ACCION'` en el Intake, una fecha `TRAMPA_FECHA` en el Gestor y `id: 'TRAMPA_ID'` en permisos, uno por módulo, y comprueba que el `JSON.stringify` del resultado no contiene `TRAMPA`.
- **Verificación:** `cd app && npm run typecheck && node --test test/modulos/privacidad.test.ts`
- **Depende de:** A3, A4, A5.

### A8 · Reglas de código de los módulos nuevos
- **Archivos:** crear `app/test/modulos/reglas.test.ts`.
- **Estado que escribe:** ninguno.
- **CA:** CA-N26.
- **Tests:** los cuatro `CA-N26` de 05 §8. Recorre `readdirSync` de `app/src/lectura/`, `notificaciones/`, `auditoria/` y `metricas/` (como `app/test/contrato/reglas.test.ts`, que no se modifica). Imports con `/from\s+'([^']+)'/g` y `/import\(\s*'([^']+)'/g`: en `lectura/`, cada especificador cumple `/^(\.\/[a-z]+\.ts|\.\.\/contrato\/index\.ts)$/`; en los otros tres, además `../lectura/index.ts`; ninguno `import(`. Palabras prohibidas con `\b`: `any`, `TODO`, `enum`, `namespace`, y también `console`, `process`, `Math.random`, `Date.now` y `/new Date\(\s*\)/`, `require`. Cada carpeta tiene `index.ts`.
- **Verificación:** `cd app && npm run typecheck && node --test test/modulos/reglas.test.ts`
- **Depende de:** A3, A4, A5 (los cuatro directorios tienen que existir).

## Grupo B · documentación del repo (independiente)

No escribe ni usa interfaces del grupo A: solo documentos y un test que lee archivos (no importa los módulos). Se puede hacer en paralelo con el grupo A.

### B1 · README raíz, `app/README.md` y `docs/decisiones.md`
- **Archivos:** modificar `README.md` (05 §7.3), `app/README.md` (05 §7.2) y `docs/decisiones.md` (05 §7.4); crear `app/test/modulos/docs.test.ts`.
- **Estado que escribe:** la descripción del estado de los módulos en los documentos del repo.
- **CA:** CA-N24.
- **Tests:** los tres `CA-N24` de 05 §8. Leen los archivos con `readFileSync(new URL('../../../README.md', import.meta.url), 'utf8')` (y `app/README.md`, `docs/decisiones.md`). README raíz: la sección «Estructura del repo» contiene `src/lectura/`, `src/notificaciones/`, `src/auditoria/` y `src/metricas/`, y la fila que empieza con `| Notificaciones, auditoría, métricas |` no contiene `Pendiente`. `app/README.md` contiene `src/lectura/`, `crearNotificaciones`, `crearAuditoria`, `crearMetricas`, `sincronizar`, `en memoria` y `no envían nada` (o la frase equivalente que se escriba, ajustando la cadena del test). `docs/decisiones.md`: las filas `| Auditoría de solo agregar |` y `| Logs y notificaciones sin contenido |` terminan en `| Hecho en la app (en memoria) |`.
- **Verificación:** `cd app && npm run typecheck && node --test test/modulos/docs.test.ts test/contrato/docs.test.ts test/contrato/paquete.test.ts` (los dos últimos son los existentes, que tienen que seguir pasando).
- **Depende de:** nada (para correr el test hace falta `cd app && npm ci`).

## V · Verificación final (después de A1–A8 y B1)

- **CA:** CA-N27, y todo lo anterior junto.
- **Comandos** (desde la raíz, en este orden; todos con código 0 salvo donde se indica):
  ```bash
  cd intake && npm ci && cd ../app && npm ci                                  # preparar
  cd intake && npm run typecheck && npm test && cd ../app && npm run typecheck && npm test   # verificar (perfil)
  (cd intake && npm start)                                                    # de punta a punta: sin cambios
  # alcance
  git diff --name-only $(git merge-base HEAD main) -- intake api-permisos docs/issue-workflow.md .github app/src/contrato app/test/contrato app/package.json app/package-lock.json   # sin salida
  git diff --name-only $(git merge-base HEAD main)    # solo: los archivos de 05 §3 (nuevos y modificados) y .humanlayer/tasks/issue-23-notificaciones-auditoria-metricas/
  # reglas
  grep -rnwE 'any|TODO|enum|namespace' app/src/lectura app/src/notificaciones app/src/auditoria app/src/metricas   # sin salida (exit 1)
  grep -rnE "node:|console|process\.|Date\.now|Math\.random|require\(" app/src/lectura app/src/notificaciones app/src/auditoria app/src/metricas   # sin salida (exit 1)
  # cada CA tiene su test con el nombre de 05 §8
  for i in $(seq 1 26); do grep -rq "CA-N$i:" app/test || echo "falta CA-N$i"; done   # sin salida
  ```
- **Además:** revisar a ojo que `app/README.md`, `README.md` y `metricas/README.md` no mencionan nada que los módulos no hagan (por ejemplo, que se envía algo), y que ningún ejemplo de los documentos usa datos reales (solo `empresa.test`).
- **Depende de:** A1–A8 y B1.

## Cobertura

| CA | Tarea |
|---|---|
| CA-N1 a CA-N5 | A1 (funciones de `lectura/`), A3 (notificaciones), A4 (auditoría), A5 (métricas) |
| CA-N6 a CA-N9 | A3 |
| CA-N10 a CA-N12 | A4 |
| CA-N13 a CA-N21 | A5 |
| CA-N22, CA-N23 | A6 |
| CA-N24 | B1 |
| CA-N25 | A7 |
| CA-N26 | A8 |
| CA-N27 | V |

Ningún CA queda sin tarea ni sin test (CA-N27 se verifica con los comandos de V).

## Acopladas e independientes

- **Acopladas (mismo implementador, en orden):** A1 → A2 → A3 → A4 → A5 → A6 → A7 → A8. A3, A4 y A5 no se tocan entre sí (archivos distintos) pero usan la interfaz de `lectura/` y las escenas que crean A1 y A2; A6 usa los nombres que crea A5; A7 y A8 recorren los tres módulos.
- **Independiente:** B1 (solo documentos y un test que lee archivos).
- **V** va al final, con todo hecho.
