# App de pedidos · mover el Intake de intake/ a app/src/intake

## Problema
El Intake es un paquete npm aparte (`intake/`), aunque `docs/decisiones.md` y el README lo describen como un módulo de la aplicación de pedidos. Es historia: se construyó en #1–#6, antes de que existiera `app/` (#20), y nunca se movió. Por eso hay un paquete más que preparar y verificar, y `front/` y `app/test` importan `../../../intake/src/...`.

Es el primer paso para separar la aplicación en tres servicios (front, app y API de permisos): el Intake va a correr adentro del servicio app.

## Resultado esperado
El Intake vive en `app/src/intake/` como un módulo más de `app/`, sin cambios de comportamiento. `intake/` deja de existir. Los comandos del Intake (`start` de la bandeja de demo, `recibir`, `autorizar-gmail`) se corren desde `app/`.

## Criterios de aceptación
- [ ] `intake/src` → `app/src/intake`, `intake/test` → `app/test/intake`, `intake/fixtures` → dentro de `app/` (decidí dónde y justificalo). No queda la carpeta `intake/`.
- [ ] **Seguridad:** `rutas.ts` sigue calculando la raíz **del repo** (no `app/`). Hoy usa `new URL('../../', import.meta.url)` (`intake/src/rutas.ts:7`); un nivel más abajo tiene que subir uno más. Lo mismo en `rutas.test.ts` y en `store.test.ts`, que arman rutas relativas a la raíz. Un test nuevo prueba que una base o un archivo de credenciales en `<repo>/front/` o en `<repo>/` (fuera de `app/`) se sigue rechazando.
- [ ] Imports del contrato: `../../app/src/contrato/...` → `../contrato/...` (en `tipos.ts`, `hechos.ts`, `store.ts`, `tipos.test.ts` y `hechos.test.ts`).
- [ ] `postal-mime` pasa a `dependencies` de `app/package.json`. Se actualiza `app/test/contrato/paquete.test.ts`, que hoy exige que app no tenga dependencias y que su tsconfig sea igual al de `intake/`. La regla D3 de #20 (lo de `app/src/contrato/` no importa `node:*` ni paquetes) se mantiene: el test que la cubre sigue pasando.
- [ ] Scripts de `app/package.json`: los de `intake/package.json` (`start` de la demo, `recibir`, `autorizar-gmail`) con nombres que no choquen con otros. Se unifican los `.gitignore` (`reporte.json`, `reporte-prueba-*.json`).
- [ ] Importadores actualizados: `front/src/servidor/{circuito,demo,ficha,http}.ts` (incluida la ruta de la bandeja de demo en `http.ts:265`) y `app/test/{notificaciones/mensaje,triage/demo.e2e}.test.ts`.
- [ ] Docs: README (estructura, tabla de piezas, «Cómo levantarlo»), el README del Intake (pasa a `app/` o a `app/src/intake/`), `docs/issue-workflow.md` (perfil: preparar, verificar, probar la PR y paquetes, sin `intake/`) y los tests de docs que verifican esos textos (`front/test/docs.test.ts`, los `docs.test.ts` del Intake y de app). Los archivos de `.humanlayer/` son historia: no se tocan.
- [ ] `cd app && npm run typecheck && npm test`, la demo del Intake desde `app/` (`19 mensajes, 11 pedidos`, la misma salida que hoy) y `cd front && npm test` pasan.

## Módulos y estado
Le pertenece: mover todo `intake/` a `app/`, `app/package.json`, `app/.gitignore`, `app/test/contrato/paquete.test.ts` y los cambios de rutas de import en los archivos de arriba.
No cambia lógica del Intake, del front ni de la API de permisos: solo rutas, scripts y docs. No toca `api-permisos/` ni `app/src/contrato/` (salvo que un test del contrato nombre `intake/`).

## Contexto
- Decisión del dueño (2026-12-07): tres servicios separados (front de proxy, app con toda la lógica, API de permisos), con el Intake como módulo de app.
- `docs/decisiones.md`: «Una aplicación de pedidos con módulos, no un servicio por pieza».
- `recibir` hoy es un proceso aparte, sin lock entre procesos («un solo proceso por base», README del Intake). Este issue no cambia eso; el que crea el servicio app decide cómo corre.

Depende de: ninguno

