---
task: issue-31-intake-a-app
type: design-discussion
repo: legales-pedidos
branch: agent/issue-31-app-de-pedidos-mover-el-intake-de-intake-wvyj
sha: a188b418e5ff4f75701565b608aad615ad96bc5b
---

# Design discussion: mover el Intake de `intake/` a `app/src/intake/`

Precedencia: esta discusión > research (`02-research-a-intake.md`, `02-research-b-importadores.md`) > ticket.

## Summary of change request

El Intake es hoy un paquete npm aparte (`intake/`) aunque la documentación lo describe como un módulo de la aplicación de pedidos. Hay que moverlo a `app/` como un módulo más, sin cambiar comportamiento: el código a `app/src/intake/`, los tests a `app/test/intake/`, las fixtures a algún lugar de `app/`, y que `intake/` deje de existir. Los comandos del Intake (demo, `recibir`, `autorizar-gmail`) se corren desde `app/`. Es el primer paso para que el Intake corra dentro del servicio app.

## Current State (UX)

- Quien desarrolla o prueba corre el Intake desde su propia carpeta: la demo imprime `19 mensajes, 11 pedidos` y un resumen; `recibir` y `autorizar-gmail` leen Gmail de `legales@` (base y credenciales fuera del repo).
- El front local y un test E2E de `app/` importan archivos del Intake por ruta relativa y leen la bandeja de demo de su carpeta de fixtures.
- Hay que preparar y verificar un paquete más (`npm ci`, typecheck, tests).
- Una base SQLite o un archivo de credenciales dentro de cualquier parte del repo se rechaza, no solo dentro del Intake.

## Desired End State

- Una sola carpeta `app/` contiene el contrato, los módulos y el Intake; `intake/` no existe.
- `cd app && npm run typecheck && npm test` cubre también los tests del Intake; `cd app && npm run demo-intake` imprime lo mismo que hoy (`19 mensajes, 11 pedidos`); `cd front && npm test` pasa.
- La guarda de privacidad no se aflojó ni se estrechó: sigue rechazando bases y credenciales en cualquier lugar del **repo**, también en `front/` y en la raíz, y hay un test que lo prueba sin depender del mismo conteo de `../` que usa el código.
- Docs y tests de docs hablan de `app/` y no nombran `intake/` como paquete (los archivos de `.humanlayer/` son historia y no se tocan).

## What we're not doing

- No se cambia lógica del Intake, del front ni de la API de permisos. Ningún mensaje que imprime el Intake cambia (por eso no se renombran `recibir` ni `autorizar-gmail`: el código imprime «npm run recibir» y «npm run autorizar-gmail», ver D2).
- No se agrega lock entre procesos para `recibir` ni se decide cómo corre en el servicio app (lo decide el issue que crea el servicio).
- No se crea ninguna exportación nueva en el Intake para que otros paquetes encuentren la bandeja de demo (ver «Dos formas», forma B descartada).
- No se toca `app/src/contrato/` ni sus archivos. No se reescribe `.humanlayer/`.
- No se pasa `postal-mime` a `front/package.json`.

## Hallazgos del prototipo (verificado, no supuesto)

Se hizo la mudanza completa en una copia del repo (fuera del worktree) con `sed` y edición manual, y se corrieron las verificaciones:

| Prueba | Resultado |
|---|---|
| `cd app && npm run typecheck` tras la mudanza | pasa |
| `cd app && npm test` con el Intake adentro | 512 tests, 0 fallan (antes: 315 de `intake` + el resto de `app`) |
| `npm run demo-intake` desde `app/` | `19 mensajes, 11 pedidos`, `Errores de lectura: 1 chat/c08.json: autor_desconocido`, igual que hoy |
| `cd front && npm run typecheck` y `node --test` (front) | pasan; el único fallo (CA-F1, exige `publico/` compilado) no depende de este cambio |
| Sacar `app/node_modules/postal-mime` y correr el typecheck y un test de `front` | falla con `Cannot find module 'postal-mime'` / `ERR_MODULE_NOT_FOUND ... imported from app/src/intake/lectores/correo.ts`: front resuelve `postal-mime` desde `app/node_modules` |
| `npm install --package-lock-only` en `app/` con `postal-mime` 4.2.1 en `dependencies` | el lock cambia solo en `postal-mime` (entrada de raíz y `node_modules/postal-mime`) |
| **Trampa de raíz**: dejar `rutas.ts`, `rutas.test.ts` y `store.test.ts` con `../../` (raíz = `app/`) | los 22 tests de rutas, store y credenciales **siguen pasando**: el cambio de raíz no lo detecta ningún test existente |
| El test nuevo (D3) con el mismo error en `rutas.ts` | 3 de 3 fallan; con `../../../` pasan. (Con el error, el test dejó una `.sqlite` en la raíz del repo: el test nuevo tiene que borrarla en `finally`.) |

## Dos formas de los datos (rutas) y cuál se elige

El cambio cruza un límite: quién sabe dónde están la raíz del repo, el paquete, el código del Intake y las fixtures.

- **Forma A (cada archivo calcula su ruta con `../`).** Es el estado actual desplazado un nivel. Hay unos 25 puntos de cálculo (7 tests con `DEMO`, 5 con `INTAKE`, 4 en `privacidad`, `buzon-falso`, `tipos`, `docs`, `store`, `credenciales`, `rutas`...). Cada punto puede quedar mal por un nivel y varios fallos se tapan entre sí (la trampa de arriba). Quien edita tiene que conocer el árbol entero.
- **Forma B (un dueño de rutas para los tests del Intake).** Un archivo de ayuda, `app/test/intake/rutas-de-prueba.ts`, exporta `APP`, `SRC_INTAKE`, `TEST_INTAKE` y `DEMO` (rutas absolutas, sin barra final). Los tests dicen qué quieren (`DEMO`, `cwd: APP`) y no cuántos `../` hay. La raíz del **repo** tiene dos dueños distintos a propósito: `src/intake/rutas.ts` (producción, el único que decide «dentro del repo») y el test nuevo, que la busca por contenido (la primera carpeta ancestro con `app/package.json` y `front/package.json`) en lugar de contar niveles; así un error de conteo en `rutas.ts` no lo copia el test.

**Se elige B** para los tests del Intake: deja un solo dueño por ruta y quien llama sabe menos. `rutas-de-prueba.ts` no termina en `.test.ts`, así que `node --test 'test/**/*.test.ts'` no lo corre como test. Los dos importadores de producción de fuera del módulo (`front/src/servidor/http.ts:265` y `app/test/triage/demo.e2e.test.ts:9`) siguen con la ruta literal: una exportación nueva en el Intake sería un cambio de código, y el front deja de importar archivos del Intake cuando exista el servicio app.

## Proposed End State Architecture

```
app/
  package.json            scripts: test, typecheck, demo-intake, recibir, autorizar-gmail
                          dependencies: postal-mime 4.2.1; devDependencies: typescript 7.0.2, @types/node 26.6.11
  package-lock.json       regenerado (suma postal-mime)
  tsconfig.json           sin cambios (include ["src","test"])
  .gitignore              node_modules/, reporte.json, reporte-prueba-*.json
  README.md               contrato (se ajustan 2 frases)
  src/contrato/           sin cambios
  src/intake/             <- intake/src (git mv). README.md del Intake al lado del código
  src/intake/fixtures/bandeja-demo/   <- intake/fixtures/bandeja-demo
  test/intake/            <- intake/test (git mv) + rutas-de-prueba.ts + rutas-repo.test.ts
front/src/servidor/{circuito,demo,ficha,http}.ts   imports a ../../../app/src/intake/...
```

Flujo de imports (dirección permitida): `app/src/intake/*` → `app/src/contrato/<archivo>.ts` (`../contrato/...`). Nada de `contrato/` importa el Intake (lo exige CA-C4). `front/` → `app/src/intake/*` → `postal-mime` (resuelto en `app/node_modules`).

```mermaid
flowchart LR
  F[front/src/servidor] -->|import| I[app/src/intake]
  T[app/test/triage, notificaciones] -->|import| I
  I -->|../contrato/*.ts| C[app/src/contrato]
  I -->|postal-mime| N[app/node_modules]
  F -. resuelve postal-mime desde .-> N
  R[intake/rutas.ts] -->|new URL ../../../| REPO[(raíz del repo)]
  X[test rutas-repo] -->|busca app/ + front/| REPO
```

## Design Questions

Ninguna abierta. Todo se deduce del repo o se probó en el prototipo; no hay decisión de producto, dinero, datos, permisos ni seguridad que quede para el dueño. Las que tocan seguridad (D3) no cambian la política: la raíz sigue siendo la del repo, como pide el ticket.

## Resolved Design Questions

### D1. Dónde van las fixtures dentro de `app/`
**Decisión: `app/src/intake/fixtures/bandeja-demo/`** (con `chat/`, `correo/`, `directorio.json`, `esperado.json`).
- Evidencia: la bandeja de demo no es solo de tests: la lee `bandeja.ts` (código del módulo), el comando de demo y, en runtime, el front (`http.ts:265`, `demo.ts`). Es un dato del módulo, igual que `src/intake/bandeja.ts` que la lee. En el módulo viaja junto con él cuando se corra dentro del servicio app.
- Efecto en reglas existentes (probado): ningún escáner de `app/src` recorre `src/intake` (las reglas de módulos y del gestor listan carpetas explícitas; CA-C4 solo mira `src/contrato`); los escáneres recursivos de `privacidad.test` filtran `.ts` y las fixtures no tienen `.ts`; `tsc` solo mira `.ts`.
- Descartadas: `app/fixtures/` (separa el dato de su dueño y deja una carpeta suelta en la raíz de `app/`, sin ventaja: el script y los tests usan rutas explícitas igual); `app/test/intake/fixtures/` (el front y la demo de producción dependerían de la carpeta de tests).

### D2. Nombres de scripts nuevos de `app/package.json`
**Decisión:** `demo-intake` (antes `start`), `recibir` y `autorizar-gmail` (sin cambio). `app/` ya tiene `test` y `typecheck`; ningún nombre choca.
- `start` se descarta: en `front/` y `api-permisos/` `start` levanta el servicio, y el issue siguiente va a darle a `app/` un `start` de servicio. La demo de la bandeja no es eso.
- `recibir` y `autorizar-gmail` **no se renombran con prefijo** porque el código imprime esos nombres: `USO` en `recibir.ts` y `autorizar-gmail.ts`, la línea «Ya podés correr npm run recibir.» y el error «volvé a correr npm run autorizar-gmail» (`gmail-http.ts`), fijados por tests (`autorizar-gmail.test`, `gmail-http.test`). Renombrarlos obligaría a cambiar mensajes del programa, o sea comportamiento.
- Valores: `demo-intake` = `node src/intake/cli.ts src/intake/fixtures/bandeja-demo`; `recibir` = `node src/intake/recibir.ts`; `autorizar-gmail` = `node src/intake/autorizar-gmail.ts`.
- `privacidad.test.ts` (CA-P22) pasa de `deepEqual` del objeto `scripts` de `intake` a: `dependencies`, `devDependencies` y `engines` exactos como hoy, y los tres scripts del Intake por valor, sin fijar `test`/`typecheck` ni scripts futuros. `autorizar-gmail.test.ts` (CA-G33) mantiene su chequeo de `recibir`/`autorizar-gmail` con los valores nuevos. El título de `reporte.test.ts` CA-S17 dice «npm start»: pasa a «npm run demo-intake».

### D3. Raíz del repo en `rutas.ts` y en los tests que arman rutas relativas a la raíz
**Decisión (seguridad, probada):**
- `app/src/intake/rutas.ts`: `new URL('../../../', import.meta.url)` (de `app/src/intake/` sube a la raíz del repo). Sigue siendo el único dueño de «dentro del repo»; solo cambia el conteo y se agrega un comentario que dice que la raíz es la del repo y no `app/`.
- `app/test/intake/rutas.test.ts`: la raíz pasa a `new URL('../../../', ...)` (de `app/test/intake/`); `join(raiz, 'intake', 'x.json')` pasa a `join(raiz, 'app', 'src', 'intake', 'x.json')`; los escaneos de `store.ts` y `credenciales.ts` usan `../../src/intake/...` y siguen exigiendo `dentroDelRepo` e import de `rutas.ts` y que no tengan `new URL('../../'` ni `raiz + sep`.
- `app/test/intake/store.test.ts`: el caso de la raíz usa `../../../` + `estado-raiz.sqlite`; el caso de la carpeta del Intake pasa a `join(TEST_INTAKE, '..', 'estado.sqlite')` (en `app/test/`, dentro del repo; sigue rechazado) y el symlink, que hoy apunta a `../test` (la carpeta de tests del Intake), pasa a apuntar a `TEST_INTAKE`: con el literal viejo `../test` quedaría colgante (`app/test/test` no existe) y el caso dejaría de probar «enlace hacia el repo» sin que falle nada. `colgante-${pid}.sqlite` pasa a `join(TEST_INTAKE, '..', ...)`, también dentro del repo.
- `app/test/intake/credenciales.test.ts`: `DENTRO` (`../credenciales-prueba.json`, queda en `app/test/`) sigue dentro del repo; el symlink a `package.json` pasa a `../../package.json` (el de `app/`, que contiene `postal-mime`; el test comprueba que el mensaje no lo filtre). `autorizar-gmail.test.ts:99` (`../gmail-prueba.json`) queda dentro del repo sin cambios.
- **Por qué hace falta un test nuevo (probado):** si `rutas.ts` y los dos tests quedan con `../../` (raíz = `app/`), pasan los 22 tests; solo dejaría de rechazarse lo que está en `front/` o en la raíz. El test nuevo `app/test/intake/rutas-repo.test.ts`:
  1. busca la raíz por contenido (ancestro con `app/package.json` y `front/package.json`), no por conteo de `../`;
  2. verifica `dentroDelRepo` para `<raiz>/x.sqlite`, `<raiz>/front/x.sqlite`, `<raiz>/api-permisos/x.sqlite` y `<raiz>/docs/x.sqlite`, y que `<raiz>-otro` queda fuera;
  3. `abrirStore` rechaza con `RutaBaseInvalida` una base en la raíz y en `front/` sin crear el archivo;
  4. `leerCredenciales` y `guardarCredenciales` rechazan (`CredencialesInvalidas`, «queda dentro del repo») un archivo en la raíz y en `front/` sin crearlo;
  5. cada caso borra el archivo en `finally` (`rmSync(..., { force: true })`), para no dejar basura en el repo si el código regresa.
- Descartada: poner la raíz en una variable de entorno o un archivo marcador para `rutas.ts` (cambia lógica; el ticket pide conservar el cálculo con `import.meta.url`).

### D4. Dónde vive la regla D3 de contrato y que siga pasando
**Decisión: no se cambia nada; se verifica.**
- La regla (de #20: `app/src/contrato/*.ts` solo importa `./*.ts`, sin `node:*` ni paquetes ni `..`) la cubre `app/test/contrato/reglas.test.ts`, test «CA-C4: los archivos de src/contrato solo importan ./*.ts de la misma carpeta» (regex `^\.\/[a-z]+\.ts$` y sin `require`), más CA-C5 (sin `any`, `TODO`, `enum`, `namespace`, `boolean`) sobre la misma carpeta. No está en `paquete.test.ts` (el research lo confirmó).
- Por qué sigue pasando: el cambio no edita archivos de `app/src/contrato/` y el sentido del import es Intake → contrato. `postal-mime` entra por `src/intake/lectores/correo.ts`, fuera de `contrato/`.
- Reglas de módulos (`app/test/modulos/reglas.test.ts`, CA-N26, y `app/test/gestor/reglas.test.ts`, CA-T30) leen carpetas explícitas (`lectura`, `notificaciones`, `auditoria`, `metricas`, `triage`, `gestor`): `src/intake` queda fuera y conserva su libertad de usar `node:*` y `postal-mime`. No se agrega `src/intake` a esas listas (cambiaría el alcance de la regla).
- Verificación en el prototipo: los tests CA-C4 y CA-C5 pasan en la corrida de 512.

### D5. `app/test/contrato/paquete.test.ts` (dependencias y tsconfig)
**Decisión:** se reescriben solo los dos primeros tests; CA-C3 (strings del `app/README.md`) no cambia.
- Se elimina `const intake = new URL('../../../intake/', ...)`.
- CA-C1 (package): `type: module`, `engines.node: '>=26'`, `dependencies` exactamente `{ 'postal-mime': '4.2.1' }`, `devDependencies` exactamente `{ typescript: '7.0.2', '@types/node': '26.6.11' }` (antes se comparaba con las de `intake`).
- CA-C1 (lock, ignore, tsconfig): lock no vacío; `.gitignore` incluye `node_modules/`, `reporte.json` y `reporte-prueba-*.json`; el `tsconfig.json` ya no se compara con el de `intake` (no existe): se parsea y se exige `include` igual a `["src","test"]` y `strict`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `noUncheckedIndexedAccess`, `allowImportingTsExtensions` y `noEmit` en `true`. El archivo `app/tsconfig.json` no cambia (era idéntico al de `intake`; probado que compila el Intake).
- Descartada: comparar contra `api-permisos/tsconfig.json` (acopla `app` a otro paquete que va a separarse).

### D6. `postal-mime` y el `node_modules` que resuelve `front/`
**Decisión:** `postal-mime` 4.2.1 en `dependencies` de `app/package.json` (`cd app && npm install --save-exact postal-mime@4.2.1`, probado que el lock solo suma `postal-mime`); `intake/package-lock.json` se borra con la carpeta. `front/` no suma dependencia.
- Node resuelve el import desde el archivo que lo hace, y es `app/src/intake/lectores/correo.ts` → `app/node_modules/postal-mime`. Probado: con la carpeta presente, typecheck y tests de front pasan; sin ella, fallan con `Cannot find module`.
- Consecuencia ya cubierta por los docs: quien corre `front/` necesita `npm ci` en `app/` (el perfil `preparar` y el README ya lo piden). Se deja explícito en `front/README.md:9` («`npm ci` hecho también en `app/` y `api-permisos/`», sin `intake/`) y en `app/README.md` (D10).

### D7. Tests con `cwd: INTAKE`, `reporte.json` y rutas hacia fixtures
**Decisión:** `INTAKE` (hoy `new URL('..')` = carpeta del paquete) se reemplaza por `APP` de `rutas-de-prueba.ts`.
- Procesos hijos (`cli.test`, `reporte.test`, `recibir.test`, `autorizar-gmail.test`): `cwd: APP` y primer argumento `src/intake/cli.ts`, `src/intake/recibir.ts`, `src/intake/autorizar-gmail.ts`; las fixtures en `src/intake/fixtures/bandeja-demo` (relativas al cwd) o `DEMO`.
- `reporte-prueba-${pid}.json` (`cli.test`, relativo al cwd) queda en `app/` y lo ignora el `.gitignore` unificado de `app/`. `cli.test:174` (cwd temporal) no cambia de comportamiento.
- Escaneos que hoy recorren `join(INTAKE,'src')` o `join(intake,'test')` (`cli.test`, `autorizar-gmail.test`, `privacidad.test` en 4 lugares) pasan a `SRC_INTAKE` y `TEST_INTAKE`. **No** pueden apuntar a `APP`: ampliarían el escaneo a todo `app/src` y `app/test` (otros módulos), cambiando qué se verifica (en el prototipo se vio que `autorizar-gmail.test` fallaba por eso hasta corregirlo).
- `tipos.test.ts`: `aqui` pasa a `APP` para `package-lock.json` y `.gitignore`, y a `SRC_INTAKE` para `tipos.ts`; la regex CA-C8 exige `from '../contrato/vocabulario.ts'` (antes `'../../app/src/contrato/vocabulario.ts'`).
- Imports de tests: `../src/X.ts` → `../../src/intake/X.ts` (118 ocurrencias; en `lectores/`: `../../../src/intake/...`); contrato: `../../app/src/contrato/` → `../../src/contrato/`. En `src/`: `../../app/src/contrato/` → `../contrato/` en `tipos.ts`, `hechos.ts` y `store.ts` (12 líneas, 5 archivos).

### D8. Test de docs del Intake (`intake/test/docs.test.ts`)
**Decisión:** pasa a `app/test/intake/docs.test.ts`. Lee el README del Intake en `../../src/intake/README.md` y el `.gitignore` **raíz** en `../../../.gitignore` (los patrones `*.sqlite`, `*.sqlite-*`, `*.db`, `*.db-*` siguen exigidos ahí). Las cadenas pinchadas (`npm run recibir`, `npm run autorizar-gmail`, `INTAKE_BASE`...) siguen valiendo porque los scripts conservan esos nombres.

### D9. `privacidad.test.ts`
**Decisión:** se mueve con el resto; sus raíces se corrigen como en D7 (escaneos de `src/intake` y `test/intake`, `gmail-avisos.ts` y `rutas.ts` en `src/intake/...`) y CA-P22 como en D2. No se debilita ninguna aserción.

### D10. README del Intake, su enlace a `.humanlayer`, README raíz y READMEs de `app/` y `front/`
**Decisión:**
- El README del Intake va a `app/src/intake/README.md` (módulo con su documentación al lado). `app/README.md` es el del contrato y `paquete.test` fija sus cadenas; mezclarlos obliga a reescribir esas cadenas sin ganancia.
- Enlace de `## Estructura de la bandeja`: `../.humanlayer/tasks/...` → `../../../.humanlayer/tasks/intake-recepcion/05-spec-tecnica-intake.md` (existe).
- Texto del README del Intake: «Todo se corre desde esta carpeta (`intake/`)» → «desde `app/`»; la tabla de comandos usa `npm run demo-intake`, `npm run demo-intake -- --salida reporte.json`, `npm test`, `npm run typecheck`, `npm run autorizar-gmail ...`, `npm run recibir ...`; `node src/cli.ts <carpeta>` → `node src/intake/cli.ts <carpeta>`; `fixtures/bandeja-demo` → `src/intake/fixtures/bandeja-demo`; «(`npm start`)» → «(`npm run demo-intake`)»; los `src/x.ts` y `./src/store.ts` → `src/intake/x.ts`.
- `README.md` raíz: fila `Intake` de `## Piezas` → ``Hecho: `cd app && npm run demo-intake` ([`app/src/intake/`](app/src/intake/))``; en `## Cómo levantarlo` se borra la línea `cd intake && npm ci && cd ..`; en `## Estructura del repo` se borra `intake/` y se suma, dentro del bloque de `app/`, `src/intake/   Intake (2): lee correo y chat, valida, detecta duplicados y asigna ID`; el enlace de `## Próximos pasos` → `app/src/intake/README.md`.
- `app/README.md:61`: se quita `intake/` de la lista de paquetes hermanos; `:67` pasa a «`npm ci` en la carpeta del paquete alcanza para importar el contrato: no necesita `app/node_modules`. Importar el Intake (`app/src/intake/`) sí lo necesita: usa `postal-mime`, que se instala con `cd app && npm ci`.» No toca ninguna cadena de CA-C3.

### D11. `docs/issue-workflow.md` y los tests que fijan sus textos
**Decisión:** perfil sin `intake/`. Filas nuevas (los tests de docs se actualizan con estos literales exactos):
- `preparar`: `` `cd app && npm ci` `` y, desde la raíz, `` `cd api-permisos && npm ci` `` y `` `cd front && npm ci` `` (resto del texto igual).
- `verificar`: `` `cd app && npm run typecheck && npm test` `` y, desde la raíz, `api-permisos` y `front` (igual) · de punta a punta: `` `cd app && npm run demo-intake` `` y el E2E de `front`.
- `probar la PR`: `` `gh pr checkout <PR> && (cd app && npm ci && npm test && npm run demo-intake)` `` y luego `(cd api-permisos && npm ci && npm test)` y `(cd front && npm ci && npm test)`.
- `paquetes`: «`app/` (la aplicación de pedidos: contrato en `app/src/contrato/`, un módulo por carpeta en `app/src/`, el Intake en `app/src/intake/`)»; el resto igual.
- Tests que fijan estos textos: `app/test/contrato/docs.test.ts` (CA-C2), `front/test/docs.test.ts` (CA-F37: se saca `'cd intake'` de la lista y la fila `Intake` pasa a `Hecho: \`cd app && npm run demo-intake\``; CA-F39), `app/test/intake/docs.test.ts` (D8) y **`api-permisos/test/docs.test.ts` (CA-P2)**, que repite los mismos tres literales y que el ticket no lista.
- `api-permisos/`: el ticket dice que no se toca. Sin cambiar ese test, falla apenas cambie `issue-workflow.md`; por eso se edita solo `api-permisos/test/docs.test.ts` (literales) y el comentario `api-permisos/src/http.ts:6` (`intake/src/hechos.ts` → `app/src/intake/hechos.ts`). No hay cambio de lógica.

### D12. Importadores de fuera del módulo
**Decisión:** solo cambian las rutas.
- `front/src/servidor/{circuito,demo,ficha,http}.ts`: `../../../intake/src/` → `../../../app/src/intake/`; `http.ts:265`: `../../../intake/fixtures/bandeja-demo` → `../../../app/src/intake/fixtures/bandeja-demo`; comentarios de `demo.ts:10` y `:57` actualizados.
- `app/test/notificaciones/mensaje.test.ts` y `app/test/triage/demo.e2e.test.ts` (incluida su constante `DEMO`): `../../../intake/src/` → `../../src/intake/`; `../../../intake/fixtures/` → `../../src/intake/fixtures/`.
- `front/test/solicitante.test.ts:53` pasa `bandejaDemo: ''`: no cambia.

### D13. Cómo se mueve
**Decisión:** `git mv` de `src`, `test`, `fixtures` y `README.md` (conserva el historial por similitud); `git rm` de `intake/package.json`, `package-lock.json`, `tsconfig.json`, `.gitignore`; la carpeta `intake/` no debe existir al final (el `node_modules` local de `intake/` no está versionado: borrarlo a mano si queda, y no volver a crear la carpeta).

## Riesgos que quedan para la implementación

- Off-by-one de `../` en los ~25 puntos: lo mitiga `rutas-de-prueba.ts` y el test nuevo; el implementador no debe «arreglar» el test nuevo copiando el conteo de `rutas.ts`.
- Reemplazos masivos con `sed`: el patrón `../src/` también aparece dentro de `../../src/contrato/`; hay que reemplazar solo cuando el literal empieza con comilla (`'../src/`), y tratar `test/intake/lectores/` aparte.
- `intake/README.md` es largo (más de 250 líneas): revisar a mano cada `npm start`, `src/` y `fixtures/`.

## Patterns to follow

Raíz de `rutas.ts` (producción):

```ts
// Antes (intake/src/rutas.ts)
const raiz = realpathSync(fileURLToPath(new URL('../../', import.meta.url)));
// Después (app/src/intake/rutas.ts): la raíz del REPO, no la de app/
const raiz = realpathSync(fileURLToPath(new URL('../../../', import.meta.url)));
```

Rutas de los tests del Intake (nuevo dueño):

```ts
// app/test/intake/rutas-de-prueba.ts
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
export const APP = resolve(fileURLToPath(new URL('../../', import.meta.url)));
export const SRC_INTAKE = join(APP, 'src', 'intake');
export const TEST_INTAKE = join(APP, 'test', 'intake');
export const DEMO = join(SRC_INTAKE, 'fixtures', 'bandeja-demo');
```

Proceso hijo (antes y después):

```ts
// Antes
spawnSync(process.execPath, ['src/cli.ts', ...args], { cwd: INTAKE, encoding: 'utf8' });
// Después
spawnSync(process.execPath, ['src/intake/cli.ts', ...args], { cwd: APP, encoding: 'utf8' });
```

Test de raíz independiente del conteo (resumen; ver D3 para los casos):

```ts
function raizDelRepo(): string {
  let d = dirname(fileURLToPath(import.meta.url));
  while (!(existsSync(join(d, 'app', 'package.json')) && existsSync(join(d, 'front', 'package.json')))) {
    const arriba = dirname(d);
    assert.notEqual(arriba, d, 'no se encontró la raíz del repo');
    d = arriba;
  }
  return realpathSync(d);
}
```

Imports (antes y después):

```ts
// app/src/intake/store.ts       antes: from '../../app/src/contrato/hechos.ts'   después: from '../contrato/hechos.ts'
// app/test/intake/hechos.test.ts antes: from '../../app/src/contrato/hechos.ts'   después: from '../../src/contrato/hechos.ts'
// front/src/servidor/circuito.ts antes: from '../../../intake/src/store.ts'       después: from '../../../app/src/intake/store.ts'
```

`app/package.json`:

```json
"scripts": {
  "test": "node --test 'test/**/*.test.ts'",
  "demo-intake": "node src/intake/cli.ts src/intake/fixtures/bandeja-demo",
  "recibir": "node src/intake/recibir.ts",
  "autorizar-gmail": "node src/intake/autorizar-gmail.ts",
  "typecheck": "tsc --noEmit"
},
"dependencies": { "postal-mime": "4.2.1" }
```

## Siguiente fase

Sin preguntas abiertas: seguir con `04-spec-funcional.md`, `05-spec-tecnica.md` y `06-tareas.md` (modo specs). Las tareas del movimiento, de `rutas`/tests de rutas y de `package.json`/lock/`paquete.test` escriben el mismo estado (`app/`) y van acopladas al mismo implementador; los docs y los importadores de `front/` se pueden separar después de la mudanza.
