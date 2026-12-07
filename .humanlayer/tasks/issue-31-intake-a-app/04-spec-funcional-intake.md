---
task: issue-31-intake-a-app
type: spec-funcional
fuente: ticket.md + 03-design-discussion-intake.md (cerrada, sin preguntas abiertas)
---

# Spec funcional · mover el Intake a `app/src/intake/` (#31)

Es una mudanza sin cambios de comportamiento. Lo «observable» es: dónde vive el código, qué comandos se corren y desde dónde, qué rechaza la guarda de privacidad, qué dicen los docs y que todo lo que pasaba antes sigue pasando. «Repo» es la raíz del repositorio (la carpeta que contiene `app/`, `front/`, `api-permisos/` y `docs/`), no `app/`. «Hoy» es el estado de `main` en `a188b41`.

Cada CA nombra el test que lo verifica; el detalle (qué aserta cada test y en qué archivo) está en 05 §7. Los tests nuevos llevan el prefijo `CA-31-<n>:` en su título; los existentes conservan su título, porque su comportamiento no cambia.

## A · Estructura

**CA-1 · El Intake es un módulo de `app/` y `intake/` no existe.**
Dado el repo después del cambio, cuando listo sus carpetas, entonces:
- no existe la carpeta `intake/` (tampoco con un `node_modules` suelto);
- existen `app/src/intake/` (con los 28 `.ts` de hoy, incluidos `fuentes/` y `lectores/`, y `README.md`), `app/src/intake/fixtures/bandeja-demo/` (los 22 archivos de hoy: `chat/`, `correo/`, `directorio.json` y `esperado.json`) y `app/test/intake/` (con los 41 `.ts` de hoy, incluido `lectores/`, más `rutas-de-prueba.ts`, `rutas-repo.test.ts` y `estructura.test.ts`);
- no existe `app/fixtures/` ni `app/test/intake/fixtures/`.
- Fuera de alcance: cambiar el contenido de las fixtures (ni un byte) o el código del Intake más allá de lo que piden CA-2 y CA-6.
- **Test:** `CA-31-1` en `app/test/intake/estructura.test.ts`.

## B · Guarda de privacidad (seguridad)

**CA-2 · La raíz de la guarda es la del repo.**
Dado `dentroDelRepo` en `app/src/intake/rutas.ts`, cuando le paso la raíz del repo, `<raíz>/front/x.sqlite`, `<raíz>/api-permisos/x.sqlite`, `<raíz>/docs/x.sqlite`, `<raíz>/app/x.sqlite` o `<raíz>/app/src/intake/x.json`, entonces devuelve `true`; con `<raíz>-otro` o con una ruta fuera del repo, devuelve `false`. La raíz sigue calculándose con `import.meta.url` (subiendo tres niveles desde `app/src/intake/`); ningún test cuenta los `../` de `rutas.ts`: busca la raíz por contenido.
- **Test:** `CA-31-2` en `app/test/intake/rutas-repo.test.ts`; además `CA-G8` (primer test) en `app/test/intake/rutas.test.ts`.

**CA-3 · Una base SQLite en el repo, fuera de `app/`, se rechaza.**
Dado `abrirStore`, cuando le paso una ruta de base en `<raíz>/` o en `<raíz>/front/`, entonces lanza `RutaBaseInvalida` y no crea el archivo. Sigue rechazando una ruta dentro de `app/` (incluida `app/test/`), un enlace simbólico que apunta a una carpeta del repo y un enlace colgante hacia el repo, sin crear el archivo de destino.
- **Test:** `CA-31-3` en `app/test/intake/rutas-repo.test.ts`; `CA-S2` (los tres tests) en `app/test/intake/store.test.ts`.

**CA-4 · Un archivo de credenciales en el repo, fuera de `app/`, se rechaza.**
Dado `leerCredenciales` y `guardarCredenciales`, cuando la ruta es `<raíz>/x.json` o `<raíz>/front/x.json`, entonces lanzan `CredencialesInvalidas` con «queda dentro del repo» y no crean el archivo. Sigue rechazando `app/test/credenciales-prueba.json` y un enlace simbólico hacia `app/package.json`, sin filtrar su contenido en el mensaje.
- **Test:** `CA-31-4` en `app/test/intake/rutas-repo.test.ts`; `CA-G6` y `CA-G7` en `app/test/intake/credenciales.test.ts`.

**CA-5 · Los tests de rutas existentes siguen probando lo que decían.**
Dado `rutas.test.ts` y `store.test.ts`, cuando miro sus rutas armadas a mano, entonces: la raíz que usan es la del repo (`../../../` desde `app/test/intake/`); `join(raiz, 'app', 'src', 'intake', 'x.json')` reemplaza a `join(raiz, 'intake', 'x.json')`; los escaneos de `store.ts` y `credenciales.ts` apuntan a `app/src/intake/` y siguen exigiendo `dentroDelRepo`, el import de `rutas.ts` y que no calculen la raíz por su cuenta (`new URL('../../'` ni `raiz + sep`); el enlace simbólico de `store.test` apunta a una carpeta que existe (el test lo comprueba antes de usarlo), de modo que no queda colgante sin que falle nada.
- **Test:** `CA-G8` (segundo test) en `rutas.test.ts` y `CA-S2` en `store.test.ts` (con la aserción de que el destino del enlace existe).

## C · Código y dependencias

**CA-6 · Imports del contrato.**
Dado el código y los tests del Intake, cuando los reviso, entonces `app/src/intake/{tipos,hechos,store}.ts` importan el contrato con `../contrato/<archivo>.ts` y los tests con `../../src/contrato/<archivo>.ts`; no queda ningún `from '../../app/...'` en `app/src/intake/` ni en `app/test/intake/`; `tipos.ts` sigue re-exportando el vocabulario desde `../contrato/vocabulario.ts`.
- **Test:** `CA-C8` en `app/test/intake/tipos.test.ts` (regex `from '../contrato/vocabulario.ts'`), `CA-31-6` en `estructura.test.ts` (ningún `from '…/app/…'`) y `cd app && npm run typecheck`.

**CA-7 · La regla del contrato (D3 de #20) se mantiene.**
Dado `app/src/contrato/`, cuando corre `app/test/contrato/reglas.test.ts`, entonces `CA-C4` (solo importan `./<archivo>.ts` de su carpeta: sin `node:*`, paquetes ni `..`) y `CA-C5` (sin `any`, `TODO`, `enum`, `namespace`, `boolean`) pasan sin cambios, y ningún archivo de `app/src/contrato/` aparece modificado en la rama. `postal-mime` solo lo importa `app/src/intake/lectores/correo.ts`. Las reglas de módulos (`CA-N26`, `CA-T30`) no listan `src/intake`.
- **Test:** `CA-C4` y `CA-C5` en `app/test/contrato/reglas.test.ts` (sin editar) y `git diff --stat main -- app/src/contrato app/test/modulos app/test/gestor` vacío (verificación de la tarea T5).

**CA-8 · `app/package.json` suma la dependencia y los scripts del Intake.**
Dado `app/package.json`, entonces: `type: module`, `engines.node` `>=26`; `dependencies` es exactamente `{ "postal-mime": "4.2.1" }`; `devDependencies` es exactamente `{ "typescript": "7.0.2", "@types/node": "26.6.11" }`; los scripts son `test` y `typecheck` (iguales a hoy) más:
- `demo-intake` = `node src/intake/cli.ts src/intake/fixtures/bandeja-demo` (antes `start`);
- `recibir` = `node src/intake/recibir.ts`;
- `autorizar-gmail` = `node src/intake/autorizar-gmail.ts`.

Ningún nombre choca con otro script, y `recibir` y `autorizar-gmail` conservan su nombre porque el programa imprime «npm run recibir» y «npm run autorizar-gmail». No hay `start`: queda libre para el servicio app. `src/intake` no importa ningún SDK de Google.
- **Test:** `CA-C1` (primer test, reescrito) en `app/test/contrato/paquete.test.ts`; `CA-P22` en `app/test/intake/privacidad.test.ts` (deps, devDeps, engines y los tres scripts del Intake por valor); `CA-G33` en `app/test/intake/autorizar-gmail.test.ts`.

**CA-9 · Lock, `.gitignore` y `tsconfig` de `app/`.**
Dado `app/`, entonces `package-lock.json` incluye `postal-mime` 4.2.1 (entrada de raíz y `node_modules/postal-mime`) y no cambia ninguna otra dependencia; `app/.gitignore` ignora `node_modules/`, `reporte.json` y `reporte-prueba-*.json`; `app/tsconfig.json` no cambia (`include: ["src","test"]`, `strict`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `noUncheckedIndexedAccess`, `allowImportingTsExtensions`, `noEmit`). `intake/package-lock.json`, `intake/tsconfig.json` y `intake/.gitignore` dejan de existir.
- **Test:** `CA-C1` (segundo test, reescrito) en `paquete.test.ts`; `CA-C8` en `tipos.test.ts` (lock y `.gitignore` de `app/`).

## D · Comandos

**CA-10 · Los tres comandos del Intake se corren desde `app/` y dicen lo mismo que hoy.**
Dado `npm ci` hecho en `app/`, cuando corro desde `app/` `npm run demo-intake`, `npm run recibir` o `npm run autorizar-gmail`, entonces cada uno hace y escribe exactamente lo que hacía antes con `cd intake && npm start` / `npm run recibir` / `npm run autorizar-gmail` (mismo uso, mismos errores, mismos códigos de salida, mismos mensajes «npm run recibir» y «npm run autorizar-gmail»). Con `--salida reporte.json` el archivo se crea en `app/` y git lo ignora. `recibir` sigue sin lock entre procesos («un solo proceso por base»): no cambia.
- **Test:** `cli.test.ts`, `reporte.test.ts` (`CA-S17`, título «npm run demo-intake»), `recibir.test.ts` y `autorizar-gmail.test.ts` en `app/test/intake/`, que lanzan `src/intake/*.ts` con `cwd: APP`; `CA-S19`, `CA-G32` y `CA-P23` en `docs.test.ts` fijan los textos del README.

**CA-11 · La demo da el mismo resultado.**
Dado `app/` con `npm ci`, cuando corro `npm run demo-intake`, entonces imprime `19 mensajes, 11 pedidos` y `Errores de lectura: 1`, con `chat/c08.json: autor_desconocido`, igual que hoy; la evaluación contra `esperado.json` da lo mismo. Desde el front, «Cargar todo» da `19 procesados, 0 repetidos, 1 error de lectura` (lee la bandeja desde `app/src/intake/fixtures/bandeja-demo`).
- **Test:** `cli.test.ts` (aserta `'19 mensajes, 11 pedidos'`) y `escenario.test.ts` en `app/test/intake/`; `CA-F10` en `front/test/demo.test.ts` (usa la ruta por defecto de `http.ts`); comando `cd app && npm run demo-intake` en T5.

## E · Quién importa al Intake

**CA-12 · Los importadores usan la ruta nueva.**
Dado el código fuera del módulo, entonces `front/src/servidor/{circuito,demo,ficha,http}.ts` importan de `../../../app/src/intake/...` (y `http.ts` apunta a `../../../app/src/intake/fixtures/bandeja-demo`); `app/test/notificaciones/mensaje.test.ts` y `app/test/triage/demo.e2e.test.ts` (también su constante `DEMO`) importan de `../../src/intake/...`; los comentarios que nombraban `intake/fixtures/...` e `intake/src/...` (`front/src/servidor/demo.ts:10` y `:57`, `api-permisos/src/http.ts:6`) nombran la ruta nueva. No queda ninguna ruta relativa a una carpeta `intake/` de la raíz. `front/` no suma dependencias: encuentra `postal-mime` en `app/node_modules`, así que `npm ci` en `app/` es previo a correr `front/`.
- **Test:** `CA-31-12` en `estructura.test.ts` (ningún `../intake/(src|fixtures|test)` en `app/`, `front/` ni `api-permisos/`); `cd front && npm run typecheck` (rutas de import); `CA-F10` en `front/test/demo.test.ts` (ruta de la bandeja); `app/test/triage/demo.e2e.test.ts` y `app/test/notificaciones/mensaje.test.ts`.

## F · Documentación

**CA-13 · Los docs hablan de `app/` y los tests de docs lo fijan.**
Dado el repo, entonces:
- `README.md`: la fila `Intake` de «Piezas» dice ``Hecho: `cd app && npm run demo-intake` ([`app/src/intake/`](app/src/intake/))``; «Cómo levantarlo» no tiene `cd intake && npm ci && cd ..`; «Estructura del repo» no lista `intake/` y suma, dentro del bloque de `app/`, `src/intake/   Intake (2): lee correo y chat, valida, detecta duplicados y asigna ID`; «Próximos pasos» enlaza `app/src/intake/README.md`.
- `app/src/intake/README.md` (el README del Intake): «Todo se corre desde `app/`»; comandos `npm run demo-intake`, `npm run demo-intake -- --salida reporte.json`, `npm test`, `npm run typecheck`, `npm run autorizar-gmail …`, `npm run recibir …`; rutas `src/intake/...` y `src/intake/fixtures/bandeja-demo`; el enlace a `.humanlayer` resuelve a `intake-recepcion/05-spec-tecnica-intake.md` (existe).
- `app/README.md`: la lista de paquetes hermanos es `api-permisos/`, `front/`; dice que el contrato se importa con `npm ci` en la carpeta del paquete sin `app/node_modules`, pero que importar el Intake sí lo necesita (usa `postal-mime`, `cd app && npm ci`). Las cadenas de `CA-C3` siguen presentes.
- `front/README.md:9`: «`npm ci` hecho también en `app/` y `api-permisos/`», sin `intake/`.
- `docs/issue-workflow.md` (perfil, filas `preparar`, `verificar`, `probar la PR`, `paquetes`) sin `cd intake` ni `intake/`: comandos de `app` con `demo-intake`, y `paquetes` = «`app/` (la aplicación de pedidos: contrato en `app/src/contrato/`, un módulo por carpeta en `app/src/`, el Intake en `app/src/intake/`)». Los literales exactos están en 05 §3.8.
- Los archivos de `.humanlayer/` no se tocan. `docs/decisiones.md` no cambia.
- **Test:** `CA-C2` y `CA-C3` en `app/test/contrato/docs.test.ts` (más `CA-31-13`, que falla si queda `cd intake` o una ruta a una carpeta `intake/` de la raíz en `README.md`, `app/README.md`, `front/README.md`, `docs/issue-workflow.md` o `app/src/intake/README.md`); `CA-F37`, `CA-F38` y `CA-F39` en `front/test/docs.test.ts`; `CA-P2` en `api-permisos/test/docs.test.ts`; `CA-S5`, `CA-S19`, `CA-G32`, `CA-P23` y `CA-C3` en `app/test/intake/docs.test.ts` (leen el README del Intake y el `.gitignore` raíz, que sigue exigiendo `*.sqlite`, `*.sqlite-*`, `*.db`, `*.db-*`).

## G · Verificación global

**CA-14 · Nada de lo anterior se perdió ni cambió de comportamiento.**
Dado el repo terminado, cuando corro `cd app && npm run typecheck && npm test`, `cd api-permisos && npm run typecheck && npm test` y `cd front && npm run typecheck && npm test`, entonces pasan los tres. El total de tests de `app/` es el de `app/` en `main` más los 315 de `intake/` más los tests nuevos de este issue (no se pierde ni se salta ninguno: ningún `test.skip`, `todo` ni `only` nuevo). Los `.ts` del Intake difieren de `main` solo en `rutas.ts` (conteo de `../` y comentario) y en las líneas de import del contrato de `tipos.ts`, `hechos.ts` y `store.ts`.
- **Test:** los comandos citados (tarea T5) y `git diff -M --numstat main -- app/src/intake ':!app/src/intake/README.md' ':!app/src/intake/fixtures'` (solo esos cuatro archivos con cambios).

## Casos de borde y errores

- **`node_modules` viejo de `intake/`:** si queda en el árbol local, `CA-31-1` falla con el mensaje «borrá intake/ (queda node_modules sin versionar)»; es esperable en una copia de trabajo vieja y no ocurre en un clon limpio ni en CI.
- **Falta `npm ci` en `app/`:** `front/` y los tests que leen la demo fallan con `Cannot find module 'postal-mime'` (probado en el prototipo). No se agrega manejo: los docs lo piden.
- **Regresión en `rutas.ts`:** si alguien vuelve a poner `../../` (raíz = `app/`), los tests existentes siguen pasando, pero fallan `CA-31-2`, `CA-31-3` y `CA-31-4`.
- **Estado vacío / anchos de pantalla:** no aplica (no hay UI nueva ni cambios de pantalla).

## Fuera de alcance

- Cambiar lógica del Intake, del front o de la API de permisos; renombrar `recibir` o `autorizar-gmail`; cambiar mensajes impresos.
- Un lock entre procesos para `recibir` o decidir cómo corre en el servicio app (lo decide el issue que crea el servicio).
- Una exportación nueva del Intake para que otros paquetes encuentren la bandeja de demo.
- Tocar `app/src/contrato/`, `app/test/modulos/`, `app/test/gestor/` o `.humanlayer/` (historia).
- Pasar `postal-mime` a `front/package.json`.
- Un `start` de servicio para `app/`.
