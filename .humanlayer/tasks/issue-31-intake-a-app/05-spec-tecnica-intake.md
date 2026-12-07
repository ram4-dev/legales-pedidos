---
task: issue-31-intake-a-app
type: spec-tecnica
fuente: 04-spec-funcional-intake.md + 03-design-discussion-intake.md (D1 a D13) + 02-research-a/b
---

# Spec técnica · mover el Intake a `app/src/intake/` (#31)

Todo es mover archivos, cambiar rutas, scripts y docs. No hay lógica nueva, ni datos nuevos, ni migraciones. Los nombres D1 a D13 son los de la discusión; aquí van los cambios exactos. «Hoy» = `main` en `a188b41`. Los números de línea son de ese commit.

## 1. Forma de los datos (rutas) y dueños

El cambio cruza un límite: quién sabe dónde están la raíz del repo, el paquete `app/`, el código del Intake y sus fixtures. Dos formas evaluadas (detalle en la discusión, «Dos formas»):

- **Forma A (descartada): cada archivo cuenta sus `../`.** Es el estado de hoy desplazado un nivel: unos 25 puntos de cálculo (7 tests con `DEMO`, 5 con `INTAKE`, 4 en `privacidad`, `buzon-falso`, `tipos`, `docs`, `store`, `credenciales`, `rutas`). Cada uno puede quedar mal por un nivel y los errores se tapan entre sí (probado: con `rutas.ts`, `rutas.test.ts` y `store.test.ts` en `../../` pasan los 22 tests existentes).
- **Forma B (elegida): un dueño por ruta.**
  - Producción: `app/src/intake/rutas.ts` es el único dueño de «dentro del repo» (`new URL('../../../', import.meta.url)`).
  - Tests del Intake: `app/test/intake/rutas-de-prueba.ts` es el único dueño de `APP`, `SRC_INTAKE`, `TEST_INTAKE` y `DEMO` (rutas absolutas, sin barra final). Los tests dicen qué quieren (`DEMO`, `cwd: APP`), no cuántos `../` hay.
  - La raíz del **repo** tiene a propósito un segundo dueño, independiente, en `rutas-repo.test.ts`: la busca por contenido (primer ancestro con `app/package.json` y `front/package.json`). Así un error de conteo en `rutas.ts` no lo copia el test.
- Los dos importadores de fuera del módulo que leen la bandeja (`front/src/servidor/http.ts:265` y `app/test/triage/demo.e2e.test.ts:9`) conservan la ruta literal: una exportación nueva en el Intake sería un cambio de código.

```ts
// app/test/intake/rutas-de-prueba.ts  (no termina en .test.ts: node --test no lo corre)
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
export const APP = resolve(fileURLToPath(new URL('../../', import.meta.url)));
export const SRC_INTAKE = join(APP, 'src', 'intake');
export const TEST_INTAKE = join(APP, 'test', 'intake');
export const DEMO = join(SRC_INTAKE, 'fixtures', 'bandeja-demo');
```

Flujo de imports permitido: `app/src/intake/*` → `app/src/contrato/<archivo>.ts` (`../contrato/...`). `contrato/` no importa nada del Intake. `front/` y los tests de `app/` → `app/src/intake/*` → `postal-mime` (resuelto en `app/node_modules`).

## 2. Estructura final

```
app/
  package.json            scripts: test, typecheck, demo-intake, recibir, autorizar-gmail
                          dependencies: postal-mime 4.2.1; devDependencies: typescript 7.0.2, @types/node 26.6.11
  package-lock.json       regenerado (suma postal-mime)
  tsconfig.json           sin cambios
  .gitignore              node_modules/, reporte.json, reporte-prueba-*.json
  README.md               2 frases ajustadas (§3.9)
  src/contrato/           sin cambios
  src/intake/             <- intake/src (git mv) + README.md (<- intake/README.md)
  src/intake/fixtures/bandeja-demo/   <- intake/fixtures/bandeja-demo (git mv)
  test/intake/            <- intake/test (git mv) + rutas-de-prueba.ts + rutas-repo.test.ts + estructura.test.ts
```

Se borran (`git rm`): `intake/package.json`, `intake/package-lock.json`, `intake/tsconfig.json`, `intake/.gitignore`. `intake/node_modules/` no está versionado: se borra a mano. La carpeta `intake/` no debe quedar.

Por qué las fixtures van en `src/intake/fixtures/` (D1): las lee `bandeja.ts` (código del módulo), el comando de demo y, en runtime, el front; es un dato del módulo y viaja con él. Ningún escáner de `app/src` recorre `src/intake`; los escáneres recursivos de `privacidad.test` filtran `.ts` y las fixtures no tienen `.ts`.

## 3. Cambios exactos por archivo

### 3.1 `app/package.json`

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
`devDependencies`, `engines` y `type` no cambian. Se instala con `cd app && npm install --save-exact postal-mime@4.2.1` (probado: el lock solo suma `postal-mime`: entrada de raíz y `node_modules/postal-mime`). Si npm cambia otra línea del lock, abortar y revisar.

Nombres (D2): `demo-intake` en lugar de `start` porque `front/` y `api-permisos/` usan `start` para levantar el servicio y el issue siguiente le dará uno a `app/`. `recibir` y `autorizar-gmail` no se renombran: el código imprime «npm run recibir» y «npm run autorizar-gmail» (`USO` en `recibir.ts` y `autorizar-gmail.ts`, «Ya podés correr npm run recibir.», «volvé a correr npm run autorizar-gmail» en `gmail-http.ts`), fijados por `autorizar-gmail.test` y `gmail-http.test`.

### 3.2 `app/.gitignore`
```
node_modules/
reporte.json
reporte-prueba-*.json
```

### 3.3 `app/src/intake/rutas.ts` (seguridad)
Una sola línea de lógica y el comentario:
```ts
// Único dueño de «esta ruta real queda dentro del repo». La raíz es la del REPO (tres niveles arriba
// de app/src/intake/), no la de app/: una base o credenciales en front/ o en la raíz también se rechazan.
// La raíz se calcula en cada llamada.
export function dentroDelRepo(rutaReal: string): boolean {
  const raiz = realpathSync(fileURLToPath(new URL('../../../', import.meta.url)));
  return rutaReal === raiz || rutaReal.startsWith(raiz + sep);
}
```
No se usa variable de entorno ni archivo marcador (cambia lógica).

### 3.4 `app/src/intake/{tipos,hechos,store}.ts` (imports del contrato)
`'../../app/src/contrato/X.ts'` → `'../contrato/X.ts'`. 12 líneas en 3 archivos de `src/`: `store.ts:6-7`, `tipos.ts:1-2` (un `import type` y un `export type … from`), `hechos.ts:1-3`. Ningún otro cambio en `src/`.

### 3.5 Mover (D13), en este orden
```
git mv intake/src app/src/intake
git mv intake/README.md app/src/intake/README.md
git mv intake/fixtures/bandeja-demo app/src/intake/fixtures/bandeja-demo     # crear antes app/src/intake/fixtures/
git mv intake/test app/test/intake
git rm intake/package.json intake/package-lock.json intake/tsconfig.json intake/.gitignore
rm -rf intake        # node_modules sin versionar
```

### 3.6 Tests del Intake: reglas generales (D7)
En `app/test/intake/*.ts` (todos los archivos movidos), con cuidado de no reemplazar a ciegas:
- `from '../src/X.ts'` → `from '../../src/intake/X.ts'` (118 ocurrencias). Solo si el literal empieza con `'../src/`. En `lectores/*.test.ts` (3 archivos): `'../../src/X'` → `'../../../src/intake/X'`. El patrón `../src/` también aparece dentro de `../../src/contrato/`: no tocar esas.
- `from '../../app/src/contrato/X.ts'` → `from '../../src/contrato/X.ts'` (`tipos.test.ts:85`, `hechos.test.ts:7-9`).
- `INTAKE = new URL('..', import.meta.url)` (en `cli.test:12`, `reporte.test:12`, `recibir.test:18`, `autorizar-gmail.test:12`, `privacidad.test:187,272,370,396`, `tipos.test:37` como `aqui`) → se elimina y se importa `APP` de `./rutas-de-prueba.ts` (de `lectores/`, `../rutas-de-prueba.ts`).
- `new URL('../fixtures/bandeja-demo', import.meta.url)` (`base.test:11`, `escenario.test:11`, `gmail-avisos.e2e:19`, `gmail.e2e:16`, `hechos.e2e:7`, `privacidad.test:26`, `store.e2e:14`) → `DEMO`. `buzon-falso.ts:157` (`../fixtures/bandeja-demo/correo/`) → `join(DEMO, 'correo')`.
- `spawnSync(..., ['src/X.ts', ...], { cwd: INTAKE })` (`cli.test:20`, `reporte.test:38`, `recibir.test:75`, `autorizar-gmail.test:48`) → `['src/intake/X.ts', ...]` con `cwd: APP`. Las fixtures relativas al cwd pasan a `src/intake/fixtures/bandeja-demo` o a `DEMO`.
- `cli.test:116-118` `reporte-prueba-${pid}.json` queda en `app/` (cwd) y lo ignora el `.gitignore` de `app/`. `cli.test:174` (cwd temporal) no cambia.
- Escaneos que hoy recorren `join(INTAKE,'src')` o `join(intake,'test')` (`cli.test`, `autorizar-gmail.test:122,131`, `privacidad.test` en 4 lugares) → `SRC_INTAKE` y `TEST_INTAKE`. **Nunca `APP`**: ampliaría el escaneo a todo `app/src` y `app/test` y cambiaría qué se verifica.
- `regex-seguras.test:16` y `hechos.test:298` leen `../src/…`: pasan a `SRC_INTAKE`.
- Títulos de tests: no se renombra ninguno, salvo `reporte.test` `CA-S17` («…stdout de npm start» → «…stdout de npm run demo-intake»).

### 3.7 Tests de rutas y seguridad (D3, D9)
- `rutas.test.ts`: `raiz = realpathSync(fileURLToPath(new URL('../../../', import.meta.url)))` (de `app/test/intake/`); `join(raiz,'intake','x.json')` → `join(raiz,'app','src','intake','x.json')`; `raiz + '-otro'` igual; los dos escaneos leen `join(SRC_INTAKE,'store.ts')` y `join(SRC_INTAKE,'fuentes','credenciales.ts')` y siguen exigiendo `dentroDelRepo`, el import de `rutas.ts` y que no contengan `new URL('../../'` ni `raiz + sep`.
- `store.test.ts` (`CA-S2`): raíz `../../../` + `estado-raiz.sqlite`; el caso de «carpeta del Intake» → `join(TEST_INTAKE, '..', 'estado.sqlite')` (en `app/test/`, dentro del repo); el symlink de `:54`, que apunta a `../test`, apunta a `TEST_INTAKE` y el test hace `assert.ok(existsSync(TEST_INTAKE))` antes de crearlo (con el literal viejo `../test` quedaría colgante y no fallaría nada); `colgante-${pid}.sqlite` → `join(TEST_INTAKE, '..', …)`. `:82` (`process.cwd()`) no cambia.
- `credenciales.test.ts`: `DENTRO` (`../credenciales-prueba.json`) queda en `app/test/` (dentro del repo); el symlink de `:81` a `../package.json` → `../../package.json` (el de `app/`, que contiene `postal-mime`: el test comprueba que el mensaje no lo filtre). `autorizar-gmail.test:99` (`../gmail-prueba.json`) no cambia.
- `privacidad.test.ts` (D9): se mueve; solo se corrigen raíces (escaneos de `src/intake` y `test/intake`; `gmail-avisos.ts` y `rutas.ts` en `src/intake/…`) y `CA-P22`: se leen `join(APP,'package.json')` y se exige `dependencies` = `{ 'postal-mime': '4.2.1' }`, `devDependencies` = `{ typescript: '7.0.2', '@types/node': '26.6.11' }`, `engines` = `{ node: '>=26' }` y los tres scripts del Intake por valor (§3.1), sin fijar `test`/`typecheck` ni scripts futuros. `CA-P22` sigue escaneando `src/intake` por SDK de Google. No se debilita ninguna otra aserción.
- `autorizar-gmail.test.ts` `CA-G33`: lee `APP/package.json`; `scripts.recibir === 'node src/intake/recibir.ts'`, `scripts['autorizar-gmail'] === 'node src/intake/autorizar-gmail.ts'`, `Object.keys(dependencies)` = `['postal-mime']` y el escaneo de SDK sobre `SRC_INTAKE`.
- `tipos.test.ts`: `aqui` → `APP` para `package-lock.json` y `.gitignore` (los patrones `reporte.json`, `reporte-prueba-*.json` y `node_modules/` se exigen en el de `app/`), y `SRC_INTAKE` para `tipos.ts`. `CA-C8`: la regex pasa a exigir `from '../contrato/vocabulario.ts'`.
- `docs.test.ts` (D8): lee `join(SRC_INTAKE,'README.md')` y el `.gitignore` **raíz** (`join(APP,'..','.gitignore')`); los patrones `*.sqlite`, `*.sqlite-*`, `*.db`, `*.db-*` siguen exigidos ahí. Las cadenas fijadas (`npm run recibir`, `npm run autorizar-gmail`, `INTAKE_BASE`, …) siguen valiendo.

### 3.8 `app/test/contrato/paquete.test.ts` (D5)
Se reescriben solo los dos primeros tests; `CA-C3` (cadenas de `app/README.md`) no cambia. Se elimina `const intake = …`.
- `CA-C1` (package): `type` = `module`; `engines.node` = `>=26`; `dependencies` exactamente `{ 'postal-mime': '4.2.1' }`; `devDependencies` exactamente `{ typescript: '7.0.2', '@types/node': '26.6.11' }`; `scripts['demo-intake']`, `scripts.recibir` y `scripts['autorizar-gmail']` por valor; no existe `scripts.start`. Título: «…tiene postal-mime como única dependencia…».
- `CA-C1` (lock, ignore, tsconfig): `package-lock.json` es JSON con `packages['node_modules/postal-mime'].version === '4.2.1'` y `packages[''].dependencies['postal-mime'] === '4.2.1'`; `.gitignore` incluye `node_modules/`, `reporte.json` y `reporte-prueba-*.json`; `tsconfig.json` parseado: `include` = `['src','test']` y `strict`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `noUncheckedIndexedAccess`, `allowImportingTsExtensions`, `noEmit` en `true`. No se compara con el de otro paquete.

### 3.9 Importadores de fuera del módulo (D12)
| Archivo | Cambio |
|---|---|
| `front/src/servidor/circuito.ts:16-18` | `'../../../intake/src/{store,tipos,lectores/adjunto}.ts'` → `'../../../app/src/intake/…'` |
| `front/src/servidor/demo.ts:4-7` | `'../../../intake/src/{bandeja,lectores/chat,lectores/correo,tipos}.ts'` → `'../../../app/src/intake/…'`; comentarios `:10` (`intake/fixtures/bandeja-demo` → `app/src/intake/fixtures/bandeja-demo`) y `:57` (`intake/src/bandeja.ts` → `app/src/intake/bandeja.ts`) |
| `front/src/servidor/ficha.ts:2` | `'../../../intake/src/tipos.ts'` → `'../../../app/src/intake/tipos.ts'` |
| `front/src/servidor/http.ts:265` | `new URL('../../../intake/fixtures/bandeja-demo', …)` → `new URL('../../../app/src/intake/fixtures/bandeja-demo', …)` |
| `app/test/notificaciones/mensaje.test.ts:6-7` | `'../../../intake/src/{clasificar,extraer}.ts'` → `'../../src/intake/…'` |
| `app/test/triage/demo.e2e.test.ts:6-7,9` | `'../../../intake/src/{store,bandeja}.ts'` → `'../../src/intake/…'`; `DEMO` → `new URL('../../src/intake/fixtures/bandeja-demo', import.meta.url)` |
| `api-permisos/src/http.ts:6` | solo el comentario: `intake/src/hechos.ts` → `app/src/intake/hechos.ts` |

`front/test/solicitante.test.ts:53` pasa `bandejaDemo: ''`: no cambia. `front/test/reglas.test.ts` (regex `app|intake|api-permisos|servidor`) no cambia: sigue válido.

### 3.10 Docs (D10, D11)

**`README.md` (raíz)**
- `:26` fila `Intake`: tercera columna → ``Hecho: `cd app && npm run demo-intake` ([`app/src/intake/`](app/src/intake/))``. El resto de la fila igual.
- `:40` se borra `cd intake && npm ci && cd ..`.
- Estructura: se borra `:92` (`intake/          Intake (2): …`) y, dentro del bloque de `app/` (tras `src/contrato/…`), se suma `  src/intake/        Intake (2): lee correo y chat, valida, detecta duplicados y asigna ID`.
- `:118`: enlace → `[`app/src/intake/README.md`](app/src/intake/README.md)`.

**`app/src/intake/README.md`** (D10; revisar a mano, tiene más de 250 líneas): «Todo se corre desde esta carpeta (`intake/`)» → «desde `app/`»; tabla de comandos con `npm run demo-intake`, `npm run demo-intake -- --salida reporte.json`, `npm test`, `npm run typecheck`, `npm run autorizar-gmail …`, `npm run recibir …`; `node src/cli.ts <carpeta>` → `node src/intake/cli.ts <carpeta>`; `fixtures/bandeja-demo` → `src/intake/fixtures/bandeja-demo`; «(`npm start`)» → «(`npm run demo-intake`)»; todo `src/x.ts` y `./src/store.ts` → `src/intake/x.ts`; el enlace de `## Estructura de la bandeja` (`:46`) → `../../../.humanlayer/tasks/intake-recepcion/05-spec-tecnica-intake.md`. Referencias a `app/src/contrato/` (`:111`) siguen válidas. No se cambia ninguna cadena fijada por `docs.test.ts`.

**`app/README.md`**
- `:61`: «(`intake/`, `api-permisos/`, `front/`)» → «(`api-permisos/`, `front/`)».
- `:67`: → «`npm ci` en la carpeta del paquete alcanza para importar el contrato: no necesita `app/node_modules`. Importar el Intake (`app/src/intake/`) sí lo necesita: usa `postal-mime`, que se instala con `cd app && npm ci`.» No toca ninguna cadena de `CA-C3` (`no importa nada fuera de su carpeta`, `npm ci`, …).

**`front/README.md:9`**: «y `npm ci` hecho también en `intake/`, `app/` y `api-permisos/`» → «y `npm ci` hecho también en `app/` y `api-permisos/`».

**`docs/issue-workflow.md`** (filas `:18-21`; el resto del texto de cada fila queda igual):
| Fila | Literales nuevos (exactos) |
|---|---|
| `preparar` | `` `cd app && npm ci` `` y, desde la raíz, `` `cd api-permisos && npm ci` `` y `` `cd front && npm ci` `` (más el texto de `npm install`, Chromium y `1.64.1` de hoy) |
| `verificar` | `` `cd app && npm run typecheck && npm test` `` y, desde la raíz, `` `cd api-permisos && npm run typecheck && npm test` `` y `` `cd front && npm run typecheck && npm test` `` · de punta a punta: `` `cd app && npm run demo-intake` `` y el E2E de `front` |
| `probar la PR` | `` `gh pr checkout <PR> && (cd app && npm ci && npm test && npm run demo-intake)` `` y luego `` `(cd api-permisos && npm ci && npm test)` `` y `` `(cd front && npm ci && npm test)` `` |
| `paquetes` | «`app/` (la aplicación de pedidos: contrato en `app/src/contrato/`, un módulo por carpeta en `app/src/`, el Intake en `app/src/intake/`). Cada paquete nuevo (`api-permisos/`, `front/`) …» (el resto igual) |

**Tests de docs que fijan esos textos** (los literales de arriba, exactos):
- `app/test/contrato/docs.test.ts` `CA-C2` (`:13-30`): reemplaza los tres `includes` con `cd intake` por los literales de `app`; título «…de app…». Mantiene las cadenas de la fila `paquetes` (`api-permisos/`, `front/`, `"type": "module"`, `package-lock.json`, `app/src/`) y suma `app/src/intake/`.
- `front/test/docs.test.ts`: `CA-F37` (`:25`) saca `'cd intake'` de la lista (queda `cd app`, `cd api-permisos`, …); `:34` la fila `Intake` incluye ``Hecho: `cd app && npm run demo-intake` ``; `CA-F39` (`:66-74`): `preparar` sin el literal de `intake` (`` `cd app && npm ci` ``), `verificar` con `` `cd app && npm run typecheck && npm test` `` y `` `cd app && npm run demo-intake` y el E2E de `front` ``, `probar la PR` con `` `gh pr checkout <PR> && (cd app && npm ci && npm test && npm run demo-intake)` ``.
- `api-permisos/test/docs.test.ts` `CA-P2` (`:16-27`): los tres literales con `cd intake` pasan a los de `app`. **No lo lista el ticket** (que dice «no toca `api-permisos/`»): sin cambiarlo, falla en cuanto cambia `issue-workflow.md`. Es solo un test de docs, sin cambio de lógica; se aclara en la PR.
- `app/test/intake/docs.test.ts`: §3.7.

## 4. Tests nuevos

Convenciones: `node:test` + `node:assert/strict`, solo `@empresa.test`, sin red, cada caso limpia lo que crea en `finally` con `rmSync(…, { force: true })` (si el código regresara, un test que crea una `.sqlite` en la raíz del repo la dejaría). Se importan `APP`, `SRC_INTAKE`, `TEST_INTAKE` de `./rutas-de-prueba.ts` solo para lo que no es la raíz del repo.

### 4.1 `app/test/intake/rutas-repo.test.ts` (CA-2, CA-3, CA-4)
Raíz independiente del conteo:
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
- `CA-31-2: dentroDelRepo es true para la raíz y para front/, api-permisos/, docs/ y app/ del repo, y false para <raíz>-otro y para una ruta fuera del repo`. Rutas: `<raíz>`, `<raíz>/x.sqlite`, `<raíz>/front/x.sqlite`, `<raíz>/api-permisos/x.sqlite`, `<raíz>/docs/x.sqlite`, `<raíz>/app/x.sqlite`, `<raíz>/app/src/intake/x.json` (true); `<raíz>-otro`, `<raíz>-otro/x.sqlite`, `tmpdir()` (false).
- `CA-31-3: abrirStore rechaza con RutaBaseInvalida una base en la raíz del repo y en front/, y no crea el archivo`. Para `<raíz>/estado-31.sqlite` y `<raíz>/front/estado-31.sqlite`: `assert.throws(() => abrirStore(ruta), RutaBaseInvalida)`, `assert.equal(existsSync(ruta), false)`; `finally` borra los dos.
- `CA-31-4: leerCredenciales y guardarCredenciales rechazan un archivo en la raíz del repo y en front/ («queda dentro del repo») y no lo crean`. Para `<raíz>/cred-31.json` y `<raíz>/front/cred-31.json`: `leerCredenciales` y `guardarCredenciales` lanzan `CredencialesInvalidas` con mensaje que incluye `queda dentro del repo`; el archivo no existe después. Usar las firmas reales de `fuentes/credenciales.ts` (leer el archivo antes de escribir el test). Si `leerCredenciales` rechaza antes por «no existe», crear primero el archivo con `writeFileSync(…, '{}', { mode: 0o600 })` dentro del `try` y borrarlo en `finally`; el rechazo por estar dentro del repo debe verse antes que cualquier lectura del contenido.
- **Verificación de que el test muerde** (a mano, una vez, no queda en el repo): cambiar `rutas.ts` a `'../../'` → los tres fallan (probado en el prototipo: 3 de 3); con `'../../../'` pasan. Restaurar.

### 4.2 `app/test/intake/estructura.test.ts` (CA-1, CA-6, CA-12)
Todo con la raíz del repo de `rutas-repo`-style (mismo `raizDelRepo()`; se copia la función, no se importa de `rutas.ts`).
- `CA-31-1: el Intake vive en app/src/intake y no queda intake/ ni fixtures sueltas`: `existsSync(<raíz>/intake)` es `false` (mensaje: «borrá intake/ (queda node_modules sin versionar)»); existen `app/src/intake/{cli,rutas,store,bandeja}.ts`, `app/src/intake/README.md`, `app/src/intake/fixtures/bandeja-demo/{directorio.json,esperado.json}`, `app/test/intake/rutas-de-prueba.ts`; no existen `app/fixtures` ni `app/test/intake/fixtures`.
- `CA-31-6: ningún .ts de app/src/intake ni app/test/intake importa el contrato por una ruta de la raíz`: recorre ambas carpetas (`readdirSync(…, { recursive: true })`, solo `.ts`) y falla si algún archivo coincide con `/from '(\.\.\/)+app\//` (el archivo del test no se encuentra a sí mismo: la regex está escrita con escapes). En `app/src/intake/{tipos,hechos,store}.ts` exige además `from '../contrato/`.
- `CA-31-12: ningún .ts de app/, front/ ni api-permisos/ apunta a una carpeta intake/ de la raíz`: recorre `app/src`, `app/test`, `front/src`, `front/test`, `front/e2e` (si existe) y `api-permisos/{src,test}` (sin `node_modules`; `.ts` y `.tsx`) y falla si algún archivo coincide con `/\.\.\/intake\/(src|fixtures|test)\b/`. Arma la regex con `new RegExp('\\.\\./intake/' + '(src|fixtures|test)')` para no encontrarse a sí mismo.

### 4.3 `CA-31-13` en `app/test/contrato/docs.test.ts`
`CA-31-13: los docs no mandan a correr ni a leer un paquete intake/ aparte`. Lee `README.md`, `app/README.md`, `front/README.md`, `docs/issue-workflow.md` y `app/src/intake/README.md` y falla si algún archivo coincide con `/cd intake\b/` o con `/(^|[^/\w-])intake\/(src|test|fixtures|README|package)/` o contiene `` `intake/` `` (con backticks). `app/src/intake/` no coincide porque va precedido de `/`.

## 5. Seguridad

- La guarda de privacidad (una base SQLite o credenciales dentro del repo se rechaza) conserva su alcance: toda la raíz del repo, no solo `app/`. El conteo de `../` de `rutas.ts` pasa de 2 a 3. Es el único cambio de lógica y lo cubren `CA-31-2/3/4` con una raíz calculada por contenido.
- `intake/` y `app/` tienen el mismo `.gitignore` raíz (`*.sqlite`, `*.sqlite-*`, `*.db`, `*.db-*`), que `docs.test.ts` sigue exigiendo.
- Las fixtures y los tests siguen con datos ficticios `@empresa.test`; ninguna línea nueva imprime contenido, credenciales ni rutas de bases.
- Sin red nueva, sin variables nuevas (`INTAKE_BASE`, `GMAIL_CREDENCIALES`, `--base`, `--credenciales` igual).
- `postal-mime` queda en `dependencies` de `app/`, con versión exacta; no se agregan otras. `front/` lo resuelve desde `app/node_modules`.

## 6. Migraciones y compatibilidad

- No hay migración de datos: el esquema SQLite del Intake (`user_version 2`, 11 tablas) no cambia; las bases existentes (siempre fuera del repo) siguen abriéndose igual.
- El rollback (revertir la PR) vuelve a `intake/` sin pasos extra: no se escribió nada fuera del repo.
- Cambia el nombre del comando `npm start` del Intake → `npm run demo-intake` (documentado en README raíz, README del Intake y `issue-workflow.md`) y el directorio desde el que se corren los tres comandos. Hay que correr `npm ci` en `app/` (instala `postal-mime`) antes de usar `front/`.

## 7. Tabla CA → test

Ruta base de tests del Intake: `app/test/intake/`. «N» = nuevo; «R» = existente, ajustado.

| CA | Test | Archivo | Tipo |
|---|---|---|---|
| CA-1 | `CA-31-1` | `app/test/intake/estructura.test.ts` | N · unitario (lee el árbol) |
| CA-2 | `CA-31-2` | `app/test/intake/rutas-repo.test.ts` | N · unitario |
| CA-2 | `CA-G8` (raíz y subcarpetas) | `app/test/intake/rutas.test.ts` | R |
| CA-3 | `CA-31-3` | `app/test/intake/rutas-repo.test.ts` | N |
| CA-3 | `CA-S2` (×3: repo/enlace, colgante, cwd) | `app/test/intake/store.test.ts` | R |
| CA-4 | `CA-31-4` | `app/test/intake/rutas-repo.test.ts` | N |
| CA-4 | `CA-G6`, `CA-G7` | `app/test/intake/credenciales.test.ts` | R |
| CA-5 | `CA-G8` (escaneos de `store.ts` y `credenciales.ts`) | `app/test/intake/rutas.test.ts` | R |
| CA-5 | `CA-S2` (con `existsSync` del destino del enlace) | `app/test/intake/store.test.ts` | R |
| CA-6 | `CA-31-6` | `app/test/intake/estructura.test.ts` | N |
| CA-6 | `CA-C8` | `app/test/intake/tipos.test.ts` | R |
| CA-6 | `cd app && npm run typecheck` | (tsc) | comando |
| CA-7 | `CA-C4`, `CA-C5` | `app/test/contrato/reglas.test.ts` | R, sin editar |
| CA-7 | `git diff --stat main -- app/src/contrato app/test/modulos app/test/gestor` vacío | (tarea T5) | comando |
| CA-8 | `CA-C1` (package) | `app/test/contrato/paquete.test.ts` | R reescrito |
| CA-8 | `CA-P22` | `app/test/intake/privacidad.test.ts` | R |
| CA-8 | `CA-G33` | `app/test/intake/autorizar-gmail.test.ts` | R |
| CA-9 | `CA-C1` (lock, ignore, tsconfig) | `app/test/contrato/paquete.test.ts` | R reescrito |
| CA-9 | `CA-C8` (lock y `.gitignore`) | `app/test/intake/tipos.test.ts` | R |
| CA-10 | tests con `spawnSync` (`cwd: APP`) | `cli.test.ts`, `reporte.test.ts` (`CA-S17`), `recibir.test.ts`, `autorizar-gmail.test.ts` | R |
| CA-10 | `CA-S19`, `CA-G32`, `CA-P23` | `app/test/intake/docs.test.ts` | R |
| CA-11 | `19 mensajes, 11 pedidos` | `app/test/intake/cli.test.ts` | R |
| CA-11 | `CA-1…CA-5` (escenario de 19 mensajes y 1 error) | `app/test/intake/escenario.test.ts` | R |
| CA-11 | `CA-F10` | `front/test/demo.test.ts` | R, sin editar |
| CA-11 | `cd app && npm run demo-intake` | (tarea T5) | comando |
| CA-12 | `CA-31-12` | `app/test/intake/estructura.test.ts` | N |
| CA-12 | `cd front && npm run typecheck` | (tsc de front) | comando |
| CA-12 | `app/test/triage/demo.e2e.test.ts`, `app/test/notificaciones/mensaje.test.ts` | `app/test/…` | R |
| CA-13 | `CA-C2`, `CA-C3` y `CA-31-13` | `app/test/contrato/docs.test.ts` | R + N |
| CA-13 | `CA-F37`, `CA-F39` | `front/test/docs.test.ts` | R |
| CA-13 | `CA-P2` | `api-permisos/test/docs.test.ts` | R |
| CA-13 | `CA-S5`, `CA-S19`, `CA-G32`, `CA-P23`, `CA-C3` | `app/test/intake/docs.test.ts` | R |
| CA-14 | `cd app && npm run typecheck && npm test` | (suite de app) | comando |
| CA-14 | `cd api-permisos && npm run typecheck && npm test` | (suite) | comando |
| CA-14 | `cd front && npm run typecheck && npm test` | (suite) | comando |
| CA-14 | `git diff -M --numstat main -- app/src/intake ':!app/src/intake/README.md' ':!app/src/intake/fixtures'` solo 4 archivos | (tarea T5) | comando |

## 8. Archivos a tocar

- **Mover/borrar:** todo `intake/` (§3.5).
- **Editar en `app/`:** `package.json`, `package-lock.json`, `.gitignore`, `README.md`, `src/intake/{rutas,tipos,hechos,store}.ts`, `src/intake/README.md`; los 41 `.ts` de `test/intake/` (rutas e imports); `test/contrato/{paquete,docs}.test.ts`; `test/notificaciones/mensaje.test.ts`; `test/triage/demo.e2e.test.ts`.
- **Nuevos en `app/test/intake/`:** `rutas-de-prueba.ts`, `rutas-repo.test.ts`, `estructura.test.ts`.
- **Editar en `front/`:** `src/servidor/{circuito,demo,ficha,http}.ts`, `README.md`, `test/docs.test.ts`.
- **Editar en `api-permisos/`:** `src/http.ts` (solo un comentario), `test/docs.test.ts`.
- **Editar en la raíz:** `README.md`, `docs/issue-workflow.md`.
- **No tocar:** `app/src/contrato/`, `app/test/modulos/`, `app/test/gestor/`, `app/tsconfig.json`, `docs/decisiones.md`, `.humanlayer/`, `.github/`, `front/package.json`.

## 9. Riesgos y trampas

- **Off-by-one de `../`** en ~25 puntos: lo mitigan `rutas-de-prueba.ts` y `CA-31-2/3/4`. El implementador no «arregla» `rutas-repo.test.ts` copiando el conteo de `rutas.ts`.
- **Reemplazos masivos con `sed`:** `../src/` aparece dentro de `../../src/contrato/`: reemplazar solo literales que empiezan con comilla (`'../src/`); `lectores/` aparte. Tras el `sed`, `npm run typecheck` y `grep -rn "'\.\./src/" app/test/intake` sin salida (excepto lo que ya sea `'../../src/…'`).
- **Escaneos amplios:** en `autorizar-gmail.test` y `privacidad.test`, usar `SRC_INTAKE`/`TEST_INTAKE`, nunca `APP` (el prototipo vio fallos por eso).
- **README del Intake** (>250 líneas): revisar cada `npm start`, `src/` y `fixtures/` (`grep -n "npm start\|src/\|fixtures/\|intake/" app/src/intake/README.md`).
- **`intake/node_modules`** sin versionar: borrar a mano o falla `CA-31-1` (solo en una copia vieja).
- **CA-F1 de `front`** exige `publico/` compilado: `npm test` de `front` hace `vite build` primero; si se corre solo `test:unit`, hacer antes `npm run build`. El E2E necesita el Chromium de Playwright (`cd front && npx playwright install chromium`).
