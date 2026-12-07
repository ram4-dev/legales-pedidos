---
task: issue-31-intake-a-app
type: tareas
fuente: 04-spec-funcional-intake.md y 05-spec-tecnica-intake.md
---

# Tareas · mover el Intake a `app/src/intake/` (#31)

5 tareas en orden. «04» es la spec funcional y «05» la técnica; cada tarea cita las secciones que necesita. Reglas de todo el issue: sin cambios de comportamiento ni de mensajes que imprime el Intake; solo datos ficticios `@empresa.test`; no tocar `app/src/contrato/`, `app/test/modulos/`, `app/test/gestor/`, `.humanlayer/` (historia) ni `.github/`; no renombrar `recibir` ni `autorizar-gmail`; no agregar `postal-mime` a `front/`. Se trabaja en la rama del worktree; un commit por tarea (la T2 no puede partirse: en medio del movimiento el árbol está en rojo).

Antes de empezar (una vez): `cd app && npm ci`, `cd ../api-permisos && npm ci`, `cd ../front && npm ci`, `cd ../intake && npm ci`. Anotar la línea de base: `cd intake && npm test` (315 tests) y `cd app && npm test` (cantidad N de `# tests`). El total de `app` al final debe ser N + 315 + los tests nuevos.

## Acoplamiento

| Grupo | Tareas (en orden) | Por qué van juntas |
|---|---|---|
| **G1 · mudanza** (mismo implementador) | T1 → T2 → T3 | T1 escribe `app/package.json`, el lock y `paquete.test.ts`, que T2 usa (scripts y dependencia). T2 mueve el código y crea `rutas-de-prueba.ts` y cambia `rutas.ts`; T3 prueba ese mismo estado con tests nuevos y usa las rutas de T2. Los tres escriben `app/` y sus fallas se arreglan en los mismos archivos. |
| **G2 · docs** | T4 | Escribe solo README, `docs/issue-workflow.md` y tests de docs. Se puede dar a otro implementador, pero solo después de T2 (el README del Intake ya está en `app/src/intake/`) y con los nombres de scripts de T1. |
| **Cierre** | T5 | Solo verifica; la hace quien integra (G1 o G2) cuando T1 a T4 están terminadas. |

T3 y T4 pueden avanzar en paralelo una vez cerrada T2: no escriben los mismos archivos (T3: tres archivos nuevos en `app/test/intake/`; T4: docs y `*/docs.test.ts`, más `CA-31-13` en `app/test/contrato/docs.test.ts`).

## T1 · `app/package.json`, lock, `.gitignore` y `paquete.test.ts`
- **Grupo:** G1 (crea las dependencias y los scripts que usa T2).
- **Archivos:** `app/package.json`, `app/package-lock.json`, `app/.gitignore`, `app/test/contrato/paquete.test.ts`. No mover nada todavía.
- **Estado que escribe:** `dependencies` y `scripts` de `app/package.json`; el lock; los patrones ignorados de `app/`.
- **Pasos:**
  1. `cd app && npm install --save-exact postal-mime@4.2.1`. Comprobar con `git diff app/package-lock.json` que solo cambia `postal-mime` (entrada de raíz y `node_modules/postal-mime`); si cambia algo más, deshacer y revisar.
  2. Agregar los tres scripts de 05 §3.1 (los valores apuntan a `src/intake/…`, que todavía no existe: no correrlos hasta T2). `test` y `typecheck` no cambian.
  3. `app/.gitignore` según 05 §3.2.
  4. Reescribir los dos primeros tests de `paquete.test.ts` según 05 §3.8 (no tocar `CA-C3`; quitar `const intake`).
- **CA:** CA-8 (parte `app/package.json`), CA-9.
- **Verificación:** `cd app && npm ci && npm run typecheck && npm test && cd ../intake && npm run typecheck && npm test`
- **Depende de:** nada.

## T2 · Mudanza: mover el código, los tests y las fixtures, y ajustar rutas e importadores
- **Grupo:** G1 (usa los scripts de T1; crea `rutas-de-prueba.ts` y el nuevo `rutas.ts`, que usa T3).
- **Archivos:**
  - Mover y borrar según 05 §3.5 (`git mv` de `src`, `README.md`, `fixtures/bandeja-demo` y `test`; `git rm` de `package.json`, `package-lock.json`, `tsconfig.json` y `.gitignore` de `intake/`; borrar `intake/` y su `node_modules`).
  - Código: `app/src/intake/rutas.ts` (05 §3.3) y `tipos.ts`, `hechos.ts`, `store.ts` (05 §3.4).
  - Tests: los 41 `.ts` de `app/test/intake/` según 05 §3.6 y §3.7; nuevo `app/test/intake/rutas-de-prueba.ts` (05 §1).
  - Importadores: `front/src/servidor/{circuito,demo,ficha,http}.ts`, `app/test/notificaciones/mensaje.test.ts`, `app/test/triage/demo.e2e.test.ts`, comentario de `api-permisos/src/http.ts:6` (05 §3.9).
- **Estado que escribe:** la ubicación de todo el Intake; la raíz del repo en `rutas.ts` (tres niveles); las rutas de los tests; el `DEMO` de `front/` y de `demo.e2e`.
- **Pasos (en este orden; typecheck entre cada bloque):**
  1. Mover (05 §3.5). Crear `rutas-de-prueba.ts`.
  2. En `src/intake/`: `rutas.ts` (`../../../` y comentario) y los 12 imports del contrato de tres archivos. `cd app && npm run typecheck` debe seguir fallando solo por los tests.
  3. En `test/intake/`: reemplazos mecánicos de imports (solo literales que empiezan con `'../src/`; `lectores/` aparte) y de `INTAKE`, `DEMO`, `cwd` y `spawnSync` por `APP`/`DEMO`/`SRC_INTAKE`/`TEST_INTAKE` (05 §3.6). Después, a mano, los casos de raíz de 05 §3.7 (`rutas`, `store`, `credenciales`, `privacidad` con `CA-P22`, `autorizar-gmail` con `CA-G33`, `tipos` con `CA-C8`, `docs`, título de `reporte` `CA-S17`). El symlink de `store.test` apunta a `TEST_INTAKE` y el test aserta que existe.
  4. Importadores de `app/` y de `front/` (05 §3.9).
  5. `cd app && npm run typecheck && npm test`; luego `npm run demo-intake`.
- **Ojo:** no «arreglar» ningún test debilitando una aserción; si algo falla, el error está en una ruta. Los escaneos usan `SRC_INTAKE`/`TEST_INTAKE`, nunca `APP`. No tocar el README del Intake (va en T4). Los tests de docs de `app/`, `front/` y `api-permisos/` siguen pasando sin cambios porque `issue-workflow.md` no cambia hasta T4.
- **CA:** CA-1, CA-2 (código y tests existentes), CA-3, CA-4, CA-5, CA-6, CA-7, CA-8 (`CA-P22` y `CA-G33`), CA-10, CA-11, CA-12, CA-14 (parcial).
- **Verificación:** `test ! -e intake && cd app && npm run typecheck && npm test && npm run demo-intake | grep -F "19 mensajes, 11 pedidos" && cd ../front && npm run typecheck && npm run build && npm run test:unit && cd ../api-permisos && npm run typecheck && npm test`
- **Depende de:** T1.

## T3 · Tests nuevos de seguridad y estructura
- **Grupo:** G1 (prueba el `rutas.ts` y el árbol de T2; usa `rutas-de-prueba.ts`).
- **Archivos:** nuevos `app/test/intake/rutas-repo.test.ts` y `app/test/intake/estructura.test.ts`. No tocar `src/`.
- **Estado que escribe:** ninguno (solo tests). Los casos de `rutas-repo` crean archivos temporales en la raíz del repo y en `front/` y los borran en `finally`.
- **Pasos:** implementar 05 §4.1 (`CA-31-2`, `CA-31-3`, `CA-31-4`) y 05 §4.2 (`CA-31-1`, `CA-31-6`, `CA-31-12`). Leer antes `app/src/intake/fuentes/credenciales.ts` y `store.ts` para usar las firmas y los mensajes reales. `raizDelRepo()` busca por contenido (ancestro con `app/package.json` y `front/package.json`), nunca sube un número fijo de niveles. **Prueba de mutación (a mano, no queda en el repo):** cambiar `rutas.ts` a `new URL('../../', …)` y confirmar que fallan `CA-31-2`, `CA-31-3` y `CA-31-4` (y que los 22 tests viejos de rutas, store y credenciales siguen pasando); restaurar `'../../../'`. Después de la mutación, `git status` no debe mostrar archivos `.sqlite` ni `.json` sueltos en la raíz ni en `front/`.
- **CA:** CA-1, CA-2, CA-3, CA-4, CA-6, CA-12 (los tests nuevos de cada uno).
- **Verificación:** `cd app && node --test test/intake/rutas-repo.test.ts test/intake/estructura.test.ts && npm run typecheck && npm test && git status --short | grep -E '\.(sqlite|db)' ; test $? -eq 1`
- **Depende de:** T2.

## T4 · Documentación y tests de docs
- **Grupo:** G2 (independiente de T3).
- **Archivos:** `README.md`, `app/README.md`, `app/src/intake/README.md`, `front/README.md`, `docs/issue-workflow.md`; tests `app/test/contrato/docs.test.ts` (CA-C2 y nuevo `CA-31-13`), `front/test/docs.test.ts` (CA-F37 y CA-F39), `api-permisos/test/docs.test.ts` (CA-P2). `.humanlayer/` no se toca.
- **Estado que escribe:** solo texto y los literales de los tests de docs.
- **Pasos:** aplicar 05 §3.10, archivo por archivo, con los literales exactos de la tabla de `docs/issue-workflow.md`. Ajustar los tres tests de docs a esos literales (una columna extra por fila no, `f.split('|').length` sigue en 4). Agregar `CA-31-13` (05 §4.3). En el README del Intake revisar a mano cada `npm start`, `src/`, `fixtures/` e `intake/` con `grep -n "npm start\|src/\|fixtures/\|intake/" app/src/intake/README.md`; las cadenas que fija `app/test/intake/docs.test.ts` (`npm run recibir`, `npm run autorizar-gmail`, `INTAKE_BASE`, `## Pendiente`, …) deben seguir presentes. El comentario de `api-permisos/src/http.ts` ya lo cambió T2; el test `CA-P2` se cambia aquí y se aclara en la PR que es un test de docs sin cambio de lógica.
- **CA:** CA-13, CA-10 (textos de los README), CA-14 (parcial).
- **Verificación:** `cd app && npm test && cd ../front && npm run build && npm run test:unit && cd ../api-permisos && npm test && cd .. && ! git grep -nE "cd intake|\`intake/\`" -- README.md app/README.md front/README.md docs/issue-workflow.md app/src/intake/README.md`
- **Depende de:** T2 (T1 para los nombres de scripts).

## T5 · Verificación final
- **Grupo:** cierre (no escribe).
- **Archivos:** ninguno.
- **Estado que escribe:** ninguno.
- **Pasos y comprobaciones:**
  1. Árbol limpio: `test ! -e intake`; `git status --short` sin archivos sin versionar inesperados (`reporte*.json`, `*.sqlite`).
  2. Suites: `cd app && npm run typecheck && npm test` (el total es N + 315 + tests nuevos de T3 y T4; sin `skip`/`todo`/`only` nuevos: `git grep -nE "\.(skip|todo|only)\(" -- app/test/intake` sin salida), `cd api-permisos && npm run typecheck && npm test`, `cd front && npm run typecheck && npm test` (con Chromium de Playwright; si falta, `npx playwright install chromium`).
  3. Demo: `cd app && npm run demo-intake` imprime `19 mensajes, 11 pedidos` y `Errores de lectura: 1` con `chat/c08.json: autor_desconocido`, igual que `main`.
  4. Alcance: `git diff --stat main -- app/src/contrato app/test/modulos app/test/gestor front/package.json api-permisos/package.json .humanlayer` vacío (CA-7); `git diff -M --numstat main -- app/src/intake ':!app/src/intake/README.md' ':!app/src/intake/fixtures'` solo muestra `rutas.ts`, `tipos.ts`, `hechos.ts` y `store.ts` con cambios (CA-14).
  5. Guarda: repetir la prueba de mutación de T3 una vez más sobre el árbol final y restaurar.
- **CA:** CA-7, CA-11, CA-14 (y confirma el resto).
- **Verificación:** los comandos de los pasos anteriores.
- **Depende de:** T1, T2, T3, T4.

## Cobertura CA → tarea

| CA | Tarea | Test (05 §7) |
|---|---|---|
| CA-1 | T2 (mudanza), T3 (test) | `CA-31-1` |
| CA-2 | T2 (código), T3 (test) | `CA-31-2`, `CA-G8` |
| CA-3 | T2, T3 | `CA-31-3`, `CA-S2` |
| CA-4 | T2, T3 | `CA-31-4`, `CA-G6`, `CA-G7` |
| CA-5 | T2 | `CA-G8`, `CA-S2` |
| CA-6 | T2, T3 | `CA-C8`, `CA-31-6`, typecheck |
| CA-7 | T2 (no edita contrato), T5 | `CA-C4`, `CA-C5`, `git diff` |
| CA-8 | T1 (package), T2 (`CA-P22`, `CA-G33`) | `CA-C1`, `CA-P22`, `CA-G33` |
| CA-9 | T1 | `CA-C1`, `CA-C8` |
| CA-10 | T2 (comandos), T4 (textos) | tests con `cwd: APP`, `CA-S19`, `CA-G32`, `CA-P23` |
| CA-11 | T2, T5 | `cli.test`, `escenario.test`, `CA-F10`, `demo-intake` |
| CA-12 | T2, T3 | `CA-31-12`, typecheck de `front`, `demo.e2e`, `mensaje.test` |
| CA-13 | T4 | `CA-C2`, `CA-C3`, `CA-31-13`, `CA-F37`, `CA-F39`, `CA-P2`, docs del Intake |
| CA-14 | T5 | suites y `git diff` |
