---
task: issue-21-triage-gestor
type: tareas
specs: 04-spec-funcional-triage-gestor.md, 05-spec-tecnica-triage-gestor.md
---

# Tareas · Triage y Gestor de pedidos

Todo se corre desde la raíz del worktree. Restricciones comunes (05 §2): TS con `erasableSyntaxOnly`, sin `enum`/`namespace`/`any`/`TODO`, imports con `.ts`, sin dependencias nuevas, datos solo `@empresa.test`, nada a servicios externos, sin tocar `.github/workflows/`, `docs/issue-workflow.md` ni el Intake. Los nombres de los tests son los de la tabla 05 §8, literales. Commit al final de cada tarea.

Verificación de app en cada tarea: `cd app && npm run typecheck && npm test`.

## Grupo A · Triage y Gestor (acopladas: un solo implementador, en este orden)

A4–A8 escriben el mismo estado (`app/src/gestor/gestor.ts`: pedidos, hechos, cursor, proyección, repositorio y cadena de mutaciones) y comparten `app/test/gestor/gestor.test.ts` y `ayudas.ts`. A4 usa las interfaces que crean A1 (`comandosDeTriage`), A2 (`conHechoIntake`, `armarFicha`) y A3 (`crearRepositorioEnMemoria`, `huellaDocumento`); A6 cambia `ErrorGestor` del contrato, que usa `gestor.ts`. Por eso todo el grupo va al mismo implementador. A1, A2 y A3 no dependen entre sí (se pueden hacer en cualquier orden), pero tienen que estar antes de A4.

### A1 · Triage puro
- **Archivos:** crear `app/src/triage/triage.ts` (05 §4.1) y `app/test/triage/triage.test.ts`.
- **Estado que escribe:** ninguno (función pura). Crea la interfaz `comandosDeTriage` / `rutaPara` / `CRITERIOS_POR_TIPO` que usa A4.
- **CA:** CA-T1, CA-T2, CA-T3.
- **Tests:** `CA-T1: rutaPara da la ruta esperada…`, los dos `CA-T2`, los dos `CA-T3`. CA-T2 lee la fuente de `triage.ts` y busca «validar con Legales»; la cobertura de tipos se verifica con `Object.keys(CRITERIOS_POR_TIPO).sort()` contra los tipos conocidos del contrato (`TIPOS_PEDIDO` sin `desconocido`).
- **Verificación:** `cd app && npm run typecheck && npm test`.
- **Depende de:** nada.

### A2 · Proyección del Intake y ficha
- **Archivos:** crear `app/src/gestor/ficha.ts` (05 §4.2) y `app/test/gestor/ficha.test.ts`.
- **Estado que escribe:** ninguno (funciones puras). Crea `DatosIntake`, `conHechoIntake` y `armarFicha`, que usa A4.
- **CA:** CA-T21 y CA-T22 (parte unitaria).
- **Tests:** `CA-T21: conHechoIntake proyecta recibido, incompleto y datos completados` y `CA-T22: armarFicha usa el estado del Gestor y los solicitantes del Intake sin repetir` (incluye: `en_triage` → `responsable: null`; pedido sin proyección → `solicitantes: []`; los dos `undefined` → `undefined`; `derivado` sin pedido → `en_triage`; copias).
- **Verificación:** `cd app && npm run typecheck && npm test`.
- **Depende de:** nada.

### A3 · Repositorio de documentos en memoria
- **Archivos:** crear `app/src/gestor/documentos.ts` (05 §4.3) y `app/test/gestor/documentos.test.ts`.
- **Estado que escribe:** versiones y contenido por pedido (dentro del objeto que devuelve `crearRepositorioEnMemoria`). Crea `huellaDocumento`, `crearRepositorioEnMemoria` y `LecturaDocumentos`, que usa A4/A6.
- **CA:** CA-T19.
- **Tests:** los tres `CA-T19` (sha256 de `abc` = `ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad`, `bytes` 3; numeración por pedido; `vigente`/`historial`/`contenido` vacíos; `repetido`, `request_id_reusado`, `contenido_vacio`; mutar la entrada o la salida no cambia lo guardado).
- **Verificación:** `cd app && npm run typecheck && npm test`.
- **Depende de:** nada.

### A4 · Gestor: sincronizar, cola, ficha y hechos
- **Archivos:** crear `app/src/gestor/gestor.ts` (05 §4.4: `crearGestor`, estado privado, `enSerie`, `aplicar`, `congelar`, `sincronizar`, `cola`, `ficha`, `leerDesde`, `documentos`; `ejecutar` por ahora es `enSerie(() => aplicar(c))`; `GestorDePedidos` todavía sin `subirDocumento`), `app/test/gestor/ayudas.ts` (05 §5) y `app/test/gestor/gestor.test.ts`.
- **Estado que escribe:** pedidos del Gestor, hechos `gestor:<n>`, `cursorIntake`, proyección del Intake.
- **CA:** CA-T4, CA-T5, CA-T6, CA-T7, CA-T8, CA-T15, CA-T21 (integración), CA-T22 (integración), CA-T23, CA-T24, CA-T25.
- **Tests:** en `gestor.test.ts`, los de esos CA en la tabla 05 §8. CA-T15 usa `tomar` para sacar un pedido de la cola (`ejecutar` ya delega en `aplicar`).
- **Verificación:** `cd app && npm run typecheck && npm test`.
- **Depende de:** A1, A2, A3.

### A5 · Acciones de Legales: tomar, escalar, transiciones inválidas y reintentos
- **Archivos:** `app/test/gestor/gestor.test.ts` (tests nuevos). `app/src/gestor/gestor.ts` solo si algún test lo pide (no debería: `ejecutar` delega en `decidir`).
- **Estado que escribe:** el mismo de A4 (por medio de `ejecutar`).
- **CA:** CA-T9, CA-T10, CA-T11 (sin la fila de subir versión, que se suma en A6), CA-T13, CA-T14.
- **Tests:** los de esos CA. CA-T11 con el helper `instantanea(g, id)` de 05 §8 (notas). CA-T9 en paralelo: `Promise.all([g.ejecutar(tomar carla), g.ejecutar(tomar pablo)])`.
- **Verificación:** `cd app && npm run typecheck && npm test`.
- **Depende de:** A4.

### A6 · Documentos en el Gestor y `sin_documento`
- **Archivos:** modificar `app/src/contrato/gestor.ts` (05 §4.5) y `app/test/contrato/tipos.test.ts` (test CA-T28); modificar `app/src/gestor/gestor.ts` (`subirDocumento`, `pasoSubirVersion`, la rama `subir_version` de `ejecutar`, `subirDocumento` en `GestorDePedidos`); tests nuevos en `app/test/gestor/gestor.test.ts`.
- **Estado que escribe:** repositorio del Gestor, pedidos y hechos (`version_subida`); cambia la interfaz `ErrorGestor` del contrato y `GestorDePedidos`.
- **CA:** CA-T12, CA-T16, CA-T17, CA-T18, CA-T20, CA-T28, y la fila «subir versión sin ser el responsable» de CA-T11.
- **Tests:** los de esos CA en la tabla 05 §8.
- **Verificación:** `cd app && npm run typecheck && npm test` y `cd intake && npm run typecheck && npm test` (el Intake importa el contrato).
- **Depende de:** A3, A4, A5.

### A7 · Privacidad y serialización
- **Archivos:** crear `app/test/gestor/privacidad.test.ts`; tests nuevos de CA-T27 en `app/test/gestor/gestor.test.ts`. `gestor.ts` solo si un test falla.
- **Estado que escribe:** ninguno nuevo (verifica el de A4–A6).
- **CA:** CA-T26, CA-T27.
- **Tests:** los dos `CA-T26` (recorre las 8 acciones; trampa con `TextEncoder`) y los dos `CA-T27` (`Promise.all([g.subirDocumento(…), g.ejecutar(escalar)])` y comprobar el orden de `leerDesde`; `sincronizar` con `fuenteFija(new Error(...))` seguido de un `ejecutar` que resuelve).
- **Verificación:** `cd app && npm run typecheck && npm test`.
- **Depende de:** A6.

### A8 · E2E con la bandeja de demo
- **Archivos:** crear `app/test/gestor/demo.e2e.test.ts` (05 §8, notas de CA-T29).
- **Estado que escribe:** ninguno en el repo (base del Intake en memoria).
- **CA:** CA-T29.
- **Tests:** los dos `CA-T29`.
- **Verificación:** `cd app && npm run typecheck && npm test` (requiere `intake/node_modules`; si falta, `cd intake && npm ci`).
- **Depende de:** A4 (solo usa `sincronizar`, `cola` y `ficha`); va después de A7 para que lo haga el mismo implementador sin conflictos en `gestor.ts`.

## Grupo B · Independientes (no escriben estado del Gestor ni usan interfaces que creen otras tareas)

B1 y B2 solo leen archivos como texto, así que pueden ir a otro implementador en paralelo con el grupo A. Para que sus tests pasen tienen que existir los archivos de A (B1) o pueden escribirse antes (B2).

### B1 · Reglas de import y datos ficticios
- **Archivos:** crear `app/test/gestor/reglas.test.ts`.
- **Estado que escribe:** ninguno.
- **CA:** CA-T30, CA-T32 (parte de correos y links).
- **Tests:** los dos `CA-T30` y `CA-T32: los archivos nuevos solo usan correos de empresa.test y ningún link http` (05 §8, notas de CA-T30/T32; excluye `reglas.test.ts` del escaneo de correos y links).
- **Verificación:** `cd app && npm run typecheck && npm test`. Pasa en verde cuando existen A1 y A4 (exige ≥ 1 archivo en `src/triage/` y ≥ 3 en `src/gestor/`).
- **Depende de:** A1 y A4 para pasar en verde (no para escribirlo).

### B2 · Documentación
- **Archivos:** modificar `README.md` (raíz) y `app/README.md` (05 §6); crear `app/test/gestor/docs.test.ts`.
- **Estado que escribe:** ninguno (solo docs).
- **CA:** CA-T31.
- **Tests:** los dos `CA-T31`. El de la raíz verifica que la sección «Estructura del repo» contiene `src/triage/` y `src/gestor/` y no contiene `(#21, pendiente)`, y que las filas `| Triage |` y `| Gestor de pedidos |` de «Piezas» no terminan en `| Pendiente |`. El de `app/README.md` busca `## Triage`, `## Gestor`, `CRITERIOS_POR_TIPO`, `validar con Legales`, `crearGestor`, `sincronizar`, `ejecutar`, `subirDocumento`, `ficha`, `cola` y `en memoria`. Los tests `CA-C3` existentes siguen pasando.
- **Verificación:** `cd app && npm run typecheck && npm test`.
- **Depende de:** nada (describe los nombres de 05 §4; si A cambiara un nombre, B2 se ajusta).

## C · Verificación final

### C1 · Perfil completo y revisión de alcance
- **Archivos:** ninguno (si algo falla, se corrige en la tarea que lo causó).
- **CA:** CA-T32 y, de paso, todos.
- **Pasos:**
  1. `cd intake && npm run typecheck && npm test && cd ../app && npm run typecheck && npm test` termina con código 0.
  2. `cd intake && npm start` termina con código 0 (de punta a punta; el Intake no cambia).
  3. `git diff --stat main...HEAD` no toca `.github/workflows/`, `docs/issue-workflow.md`, `intake/src/` ni `app/package.json`/`app/tsconfig.json`.
  4. Cada CA-T1…CA-T32 aparece al menos una vez en los nombres de test: `grep -rhoE "'CA-T[0-9]+" app/test | sort -u` lista los 32.
  5. Actualizar `07-progreso.md` con el resultado.
- **Depende de:** A1–A8, B1, B2.

## Cobertura

| CA | Tarea | CA | Tarea | CA | Tarea | CA | Tarea |
|---|---|---|---|---|---|---|---|
| T1 | A1 | T9 | A5 | T17 | A6 | T25 | A4 |
| T2 | A1 | T10 | A5 | T18 | A6 | T26 | A7 |
| T3 | A1 | T11 | A5, A6 | T19 | A3 | T27 | A7 |
| T4 | A4 | T12 | A6 | T20 | A6 | T28 | A6 |
| T5 | A4 | T13 | A5 | T21 | A2, A4 | T29 | A8 |
| T6 | A4 | T14 | A5 | T22 | A2, A4 | T30 | B1 |
| T7 | A4 | T15 | A4 | T23 | A4 | T31 | B2 |
| T8 | A4 | T16 | A6 | T24 | A4 | T32 | B1, C1 |
