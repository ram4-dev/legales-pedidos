# Research B: importadores y docs fuera de intake/ (síntesis del coordinador)

## 6. Referencias a intake/ fuera de intake/ (sin .humanlayer/; no hay .github; .claude/settings.json no lo menciona)
- Código: `front/src/servidor/circuito.ts:16-18` (store, tipos, lectores/adjunto), `demo.ts:4-7` (bandeja, lectores/chat, lectores/correo, tipos; comentarios `:10` y `:57`), `ficha.ts:2` (tipo Pedido), `http.ts:265` (ruta bandeja demo: `new URL('../../../intake/fixtures/bandeja-demo', import.meta.url)`).
- Tests: `app/test/notificaciones/mensaje.test.ts:6-7` (clasificar, extraer), `app/test/triage/demo.e2e.test.ts:6-7` (store, bandeja) y `:9` (ruta bandeja-demo), `app/test/contrato/paquete.test.ts:6,11,15,23`.
- Comentario: `api-permisos/src/http.ts:6` nombra `intake/src/hechos.ts`.
- Docs: `README.md:26,40,92,118`; `app/README.md:61,67`; `front/README.md:9`; `docs/issue-workflow.md:18-21`.
- Tests de docs: `app/test/contrato/docs.test.ts:15,18,23`; `api-permisos/test/docs.test.ts:16,20,27`; `front/test/docs.test.ts:25,34,66,68,71,74`.
- package.json/tsconfig de app, front, api-permisos no nombran intake. `docs/decisiones.md`, `metricas/README.md`, `docs/diagrama/generar_diagrama.py` usan "intake" como nombre de módulo, no ruta.

## 7. app/test/contrato/paquete.test.ts
- `:9-17` (CA-C1): app/package.json type module, engines node>=26, SIN `dependencies`; devDependencies iguales a las de intake ({typescript 7.0.2, @types/node 26.6.11}).
- `:19-24`: lock no vacío, `app/.gitignore` incluye `node_modules/`, `app/tsconfig.json` idéntico byte a byte a `intake/tsconfig.json`.
- `:26-35` (CA-C3): `app/README.md` contiene cadenas (`../../app/src/contrato/index.ts`, `"type": "module"`, `npm ci`, `no importa nada fuera de su carpeta`...).
- La regla D3 (contrato sin node:*/paquetes) NO está en este archivo.

## 8. Tests de docs
- `app/test/contrato/docs.test.ts:13-30`: en docs/issue-workflow.md filas `preparar`, `verificar`, `probar la PR` con comandos literales con `cd intake && ...`; fila `paquetes` con `api-permisos/`, `front/`, `"type": "module"`, `package-lock.json`, `app/src/`. `:32-45`: README raíz `## Estructura del repo` incluye `app/`, `src/contrato/`, triage, gestor, notificaciones, auditoria, metricas, `api-permisos/`, `front/` (no exige `intake/`).
- `front/test/docs.test.ts:21-42`: README raíz tiene `cd intake` en `## Cómo levantarlo` y fila `Intake` con `Hecho: \`cd intake && npm start\``. `:63-84`: mismos comandos con `cd intake` en issue-workflow, más `cd intake && npm start` y el E2E de front; cada fila 2 columnas.
- `api-permisos/test/docs.test.ts:13-27`: repite comandos con `cd intake` de preparar, verificar, probar la PR.
- `intake/test/docs.test.ts`: lee solo archivos de intake/ y `.gitignore` raíz; patrones `*.sqlite`, `*.sqlite-*`, `*.db`, `*.db-*` (`:7-12`); cadenas de `intake/README.md` (`:14-65`: INTAKE_BASE, `npm run recibir`, `## Pendiente`, `## Estado persistente (para conectores)`...).

## 9. READMEs
- Raíz: `## Piezas` (:22; fila Intake con `cd intake && npm start` :26), `## Cómo levantarlo` (:35; npm ci en intake, app, api-permisos, front :40-43), `## Estructura del repo` (:73; línea `intake/` :92 aparte del bloque de app/ :81-91), `## Próximos pasos` enlaza `intake/README.md` :118.
- intake/README.md: `## Requisitos y comandos` :17 (scripts :23-29), `## Estructura de la bandeja` :44 (enlace a `../.humanlayer/tasks/intake-recepcion/05-spec-tecnica-intake.md` :46), `## Estado persistente` :93 (nombra `app/src/contrato/` :111), `## Recepción desde Gmail` :125, `## Pendiente` :250.

## 10. Scripts y carpetas
- app/package.json: `test`, `typecheck`; sin `start`. front: build, start, dev, typecheck, test, test:unit, test:e2e. api-permisos: test, start, typecheck. intake: start (`node src/cli.ts fixtures/bandeja-demo`), recibir, autorizar-gmail, test, typecheck.
- app/src: auditoria, contrato, despacho, gestor, lectura, metricas, notificaciones, triage. app/test: auditoria, ayudas, contrato, despacho, gestor, lectura, metricas, modulos, notificaciones, triage.

## 11. Ruta bandeja demo
- `front/src/servidor/http.ts:265`: `o.bandejaDemo ?? fileURLToPath(new URL('../../../intake/fixtures/bandeja-demo', import.meta.url))`; opción declarada `:17`. `circuito.ts:83` `bandejaDemo: string`, usado `:287-306`. `front/test/solicitante.test.ts:53` pasa `''`. `demo.e2e.test.ts:9` calcula la ruta propia. Sin env var ni constante compartida.

## 12. Versiones y locks
- Los 4 paquetes: node>=26, TS 7.0.2, @types/node 26.6.11, lockfileVersion 3. Solo `intake/package-lock.json` contiene `postal-mime` (4.2.1, dependencies). Solo `intake/src/lectores/correo.ts:1-2` lo importa; front/demo.ts y demo.e2e (vía bandeja.ts) lo resuelven desde `intake/node_modules`.
- tsconfig de app, intake, api-permisos idénticos (`include: ["src","test"]`); front agrega lib dom, e2e, etc.
- Consecuencia a tener en cuenta: front/ importa archivos de intake que importan `postal-mime`; tras el move se resolverá desde `app/node_modules`.
