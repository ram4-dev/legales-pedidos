---
task: issue-20-contrato-app-pedidos
type: tareas
specs: 04-spec-funcional-contrato.md, 05-spec-tecnica-contrato.md
---

# Tareas · contrato de la app de pedidos

Todo se corre desde la raíz del worktree. Restricciones comunes (05 §2): TS con `erasableSyntaxOnly`, sin `enum`/`namespace`/`any`/`TODO`, imports con `.ts`, sin dependencias nuevas, datos `@empresa.test`, sin tocar `.github/workflows/`. Los nombres de los tests son los de la tabla 05 §8, literales.

## Grupo A · contrato e Intake (acopladas: un solo dueño, en este orden)

Comparten `app/src/contrato/index.ts`, `app/test/contrato/tipos.test.ts` y `ficticios.ts`, y cada una usa tipos que crea la anterior (vocabulario → hechos → Intake/ficticios → gestor). Las hace el mismo implementador, en orden, con commit al final de cada una.

### A1 · Paquete `app/`, vocabulario, usuarios y re-export en el Intake
- **Archivos:** crear `app/package.json` (05 §4.1), `app/tsconfig.json` (copia de `intake/tsconfig.json`), `app/.gitignore`, `app/package-lock.json` (con `cd app && npm install`), `app/src/contrato/vocabulario.ts` (05 §4.2), `app/src/contrato/usuarios.ts` (05 §4.3), `app/src/contrato/index.ts` (por ahora solo re-exporta `vocabulario` y `usuarios`), `app/test/contrato/paquete.test.ts`, `app/test/contrato/tipos.test.ts`. Modificar `intake/src/tipos.ts` (05 §5.1) y sumar un test a `intake/test/tipos.test.ts`.
- **Estado que escribe:** el vocabulario común pasa a tener como dueño al contrato.
- **CA:** CA-C1, CA-C7, CA-C8, y CA-C6 en la parte de vocabulario y usuarios (estados, rutas, roles, áreas y faltantes fuera del conjunto; Legales sin `tarea`; solicitante con `area: 'otra'`).
- **Tests:** `CA-C1` (los dos), `CA-C7`, `CA-C8`, y `CA-C6: estados, rutas, roles…` con los casos de este archivo.
- **Verificación:** `cd app && npm run typecheck && npm test` y `cd intake && npm run typecheck && npm test` (297 + 1).
- **Depende de:** nada.

### A2 · Hechos y cursor en el contrato
- **Archivos:** crear `app/src/contrato/hechos.ts` (05 §4.4) y `app/test/contrato/hechos.test.ts`. Sumar `export * from './hechos.ts'` a `index.ts` y los casos de hechos a `tipos.test.ts`.
- **Estado que escribe:** el formato del cursor y la forma de cada hecho (los usan A3, A4 y A5, y después #21–#23).
- **CA:** CA-C11, y CA-C6 en la parte de hechos (claves de contenido rechazadas en los tres orígenes, `clase` de `LecturaHechos`).
- **Tests:** `CA-C11` (los tres) y `CA-C6: los hechos de los tres orígenes rechazan claves de contenido (typecheck)`.
- **Verificación:** `cd app && npm run typecheck && npm test`.
- **Depende de:** A1.

### A3 · `leerDesde` en el Intake
- **Archivos:** crear `intake/src/hechos.ts` (05 §5.2), `intake/test/hechos.test.ts` y `intake/test/hechos.e2e.test.ts`. Modificar `intake/src/base.ts` (05 §5.3, solo las dos funciones nuevas), `intake/src/store.ts` (05 §5.4, `implements` y `leerDesde`) e `intake/README.md` (05 §6.4). Sumar un test a `intake/test/docs.test.ts`.
- **Estado que escribe:** ninguno nuevo. Solo lee la tabla `eventos` y no cambia `ESQUEMA` ni `VERSION`.
- **CA:** CA-C12, CA-C13, CA-C14, CA-C15, CA-C16, CA-C17, CA-C5 (parte `intake/src/hechos.ts`) y CA-C3 (parte README del Intake).
- **Tests:** los de `intake/test/hechos.test.ts` y `hechos.e2e.test.ts` de la tabla 05 §8, y `CA-C3: el README del Intake documenta leerDesde…`. Para armar la base, usar `abrirStore(':memory:')` con `procesarNuevos({ mensajes })` y `mensaje()` de `test/ayudas.ts`. Para la demo, `leerBandeja` sobre `fixtures/bandeja-demo`, como en `store.e2e.test.ts`. Para CA-C17, insertar filas a mano con una base en archivo dentro de `mkdtempSync(tmpdir())` (y `after(rmSync)`), abriéndola con `DatabaseSync`. Para CA-C15, usar cadenas trampa únicas (como en `privacidad.test.ts`) en el asunto, el cuerpo, los valores de contraparte, propósito, objeto y plazo, y el nombre del adjunto.
- **Verificación:** `cd intake && npm run typecheck && npm test` (297 existentes sin modificar + los nuevos) y `cd intake && npm start`.
- **Depende de:** A2.

### A4 · Permisos, documentos y datos ficticios
- **Archivos:** crear `app/src/contrato/permisos.ts` (05 §4.6), `app/src/contrato/documentos.ts` (05 §4.7), `app/src/contrato/ficticios.ts` (05 §4.8 sin `contextoFicticio`: `USUARIOS`, `usuarioPorId`, `FICHAS`, `HECHOS_EJEMPLO`, con los datos de las tablas de 05 §4.8), `app/test/contrato/permisos.test.ts` y `app/test/contrato/ficticios.test.ts`. Sumar los tres a `index.ts` y los casos de documentos e interfaces a `tipos.test.ts`.
- **Estado que escribe:** la regla «Qué ve cada uno» (`QUE_VE`, `rolSobre`, `camposVisibles`) y los datos ficticios compartidos.
- **CA:** CA-C9, CA-C10, CA-C27, CA-C28, CA-C29, CA-C30, y CA-C31 (excepto `Gestor`).
- **Tests:** `CA-C9` (2), `CA-C10` (2), `CA-C27`, `CA-C28` (2), `CA-C29`, `CA-C30` (2) y `CA-C31`. CA-C27 lee `docs/decisiones.md` con `readFileSync(new URL('../../../docs/decisiones.md', import.meta.url))`, toma las 4 filas de la tabla «Qué ve cada uno de un pedido» y mapea las etiquetas a `RolSobrePedido` (Solicitante de P → `solicitante`, Otro empleado → `otro_empleado`, Persona de Legales que tomó P → `legales_responsable`, Otra persona de Legales → `legales_otro`) y las columnas a `CAMPOS_VISIBLES`, con ✔ como visible.
- **Verificación:** `cd app && npm run typecheck && npm test`.
- **Depende de:** A2 (`HECHOS_EJEMPLO` usa `Hecho` y `CLAVES_HECHO_INTAKE`).

### A5 · Gestor: `decidir`, `huellaDe` y la interfaz `Gestor`
- **Archivos:** crear `app/src/contrato/gestor.ts` (05 §4.5, con el algoritmo y la tabla de efectos) y `app/test/contrato/gestor.test.ts`. Sumar `contextoFicticio` a `ficticios.ts`, `export * from './gestor.ts'` a `index.ts`, y los casos de `PedidoGestor`, `ComandoGestor` y `Gestor` a `tipos.test.ts`.
- **Estado que escribe:** las reglas de transición del Gestor y la regla de idempotencia (`aplicados` con su huella).
- **CA:** CA-C18 a CA-C26, CA-C6 (combinaciones inválidas de `PedidoGestor`, `requestId` obligatorio, `clase` de `Decision`) y CA-C31 (parte `Gestor`).
- **Tests:** todos los `CA-C18`…`CA-C26` de `gestor.test.ts` de la tabla 05 §8, más `CA-C6: PedidoGestor y Usuario rechazan combinaciones inválidas (typecheck)` y `CA-C6: todo ComandoGestor exige requestId…`. Las tablas de CA-C18 y CA-C20 son literales en el test. Para CA-C25, armar un pedido por estado (y `undefined`), recorrer `TIPOS_COMANDO` × los 10 usuarios más `'nadie'`, congelar entradas con `Object.freeze` (también los arrays internos) y comparar dos llamadas con `deepEqual`.
- **Verificación:** `cd app && npm run typecheck && npm test`.
- **Depende de:** A4 (`ficticios.ts` y `usuarioPorId`).

### A6 · Reglas de la interfaz y README de `app/`
- **Archivos:** crear `app/test/contrato/reglas.test.ts` y `app/README.md` (05 §6.3). Sumar a `paquete.test.ts` el test del README.
- **Estado que escribe:** ninguno.
- **CA:** CA-C4, CA-C5 (parte `app/src/contrato/`, incluida la palabra `boolean` de CA-C6) y CA-C3 (parte `app/README.md`).
- **Tests:** `CA-C4` (2), `CA-C5: src/contrato no contiene any, TODO, enum, namespace ni boolean` y `CA-C3: app/README.md explica…`. Los imports se detectan con `/from\s+'([^']+)'/g` e `/import\(\s*'([^']+)'/g`, y cada especificador tiene que cumplir `/^\.\/[a-z]+\.ts$/`. Las palabras se buscan con `\b` (`/\bany\b/`, `/TODO/`, `/\benum\b/`, `/\bnamespace\b/`, `/\bboolean\b/`). CA-C4 comprueba que `index.ts` tiene un `export * from './<x>.ts'` por cada otro `.ts` de la carpeta.
- **Verificación:** `cd app && npm run typecheck && npm test`.
- **Depende de:** A5 (escanea la carpeta completa).

## Grupo B · perfil y estructura del repo (independiente)

No escribe archivos ni interfaces del grupo A. Puede hacerse en paralelo. Para correr su test hace falta `app/package.json` (A1).

### B1 · Perfil de `docs/issue-workflow.md` y estructura del `README.md`
- **Archivos:** modificar `docs/issue-workflow.md` (05 §6.1: filas `preparar`, `verificar` y `probar la PR`, y la fila nueva `paquetes` después de `probar la PR`) y `README.md` raíz (05 §6.2: bloque «Estructura del repo»). Crear `app/test/contrato/docs.test.ts`.
- **Estado que escribe:** el perfil rstack que leen los workers.
- **CA:** CA-C2 y CA-C3 (parte README raíz).
- **Tests:** `CA-C2: el perfil de issue-workflow.md tiene preparar, verificar y probar la PR de intake y app, y la fila paquetes` (busca las tres cadenas de comandos de 05 §6.1 literales en las filas correspondientes, y en la fila `paquetes` las cadenas `api-permisos/`, `front/`, `"type": "module"`, `package-lock.json` y `app/src/`) y `CA-C3: el README raíz ubica app/src/contrato…` (busca `app/`, `src/contrato/`, `src/triage/`, `src/gestor/`, `src/notificaciones/`, `src/auditoria/`, `src/metricas/`, `api-permisos/` y `front/` dentro de la sección «Estructura del repo»).
- **Verificación:** `cd app && npm test` (con A1 hecho). Revisar a ojo que la tabla del perfil sigue siendo una tabla Markdown válida (dos columnas por fila).
- **Depende de:** A1, solo para correr el test.

## V · Verificación final (después de A6 y B1)

- **CA:** CA-C32, y todo lo anterior junto.
- **Comandos** (desde la raíz, en este orden; todos tienen que terminar con código 0 salvo donde se indica):
  ```bash
  (cd intake && npm ci && npm run typecheck && npm test)          # 297 existentes + nuevos, 0 fallas
  (cd app && npm ci && npm run typecheck && npm test)             # 0 fallas
  (cd intake && npm start)                                        # mismo reporte de la demo que en main
  git diff --name-status main -- intake/                          # solo (rutas bajo intake/): M src/tipos.ts, M src/base.ts, M src/store.ts, A src/hechos.ts,
                                                                  #       M test/tipos.test.ts, M test/docs.test.ts, A test/hechos.test.ts,
                                                                  #       A test/hechos.e2e.test.ts, M README.md
  git diff main -- intake/test/tipos.test.ts intake/test/docs.test.ts | grep '^-[^-]'   # sin salida: solo se agregaron líneas
  git diff main -- intake/src/base.ts | grep -E '^[-+].*(ESQUEMA|VERSION|CREATE)'        # sin salida
  git diff --name-only main -- .github/                           # sin salida
  grep -rnwE 'any|TODO|enum|namespace' app/src/contrato intake/src/hechos.ts             # sin salida (exit 1)
  grep -rn 'empresa\.' app/src/contrato/ficticios.ts | grep -v '@empresa\.test'          # sin salida (exit 1)
  ```
- **Además:** confirmar que cada CA de la tabla 05 §8 tiene su test con ese nombre literal:
  `grep -rhoE "CA-C[0-9]+" app/test intake/test | sort -uV` devuelve CA-C1 … CA-C31 (CA-C32 no tiene test con nombre propio: es la suite existente del Intake más los `git diff` de arriba).
- **Depende de:** A1–A6 y B1.

## Cobertura

| CA | Tarea |
|---|---|
| CA-C1 | A1 |
| CA-C2 | B1 |
| CA-C3 | A3 (Intake), A6 (`app/README.md`), B1 (README raíz) |
| CA-C4 | A6 |
| CA-C5 | A3 (`intake/src/hechos.ts`), A6 (contrato) |
| CA-C6 | A1, A2, A5 (casos de tipos), A6 (`boolean`) |
| CA-C7, CA-C8 | A1 |
| CA-C9, CA-C10 | A4 |
| CA-C11 | A2 |
| CA-C12 a CA-C17 | A3 |
| CA-C18 a CA-C26 | A5 |
| CA-C27 a CA-C30 | A4 |
| CA-C31 | A4, A5 (`Gestor`) |
| CA-C32 | V |

Ningún CA queda sin tarea.
