# 02d · Tooling, tests y UI (preguntas 7 y 8-parte-tooling)

Alcance: solo estado actual. Fuente de las preguntas: `01-research-questions-front-servidor-local.md:20-22`.

## Node instalado es 24.23.0, pero los paquetes declaran `engines.node >=26`
- `node -v` -> `v24.23.0`. `app/package.json:5`, `intake/package.json:5`, `api-permisos/package.json:5`: `"engines": { "node": ">=26" }`. No hay `.nvmrc` ni `engines-strict` visto.
- Aun así `cd app && node --test 'test/**/*.test.ts'` corre en esta máquina: 172 tests, 172 pass, ~15,6 s.
- TypeScript 7.0.2 y `@types/node` 26.6.11 en los tres `package.json` (devDependencies). `app/node_modules/@types` existe; no hay `node_modules` en la raíz. `tsc` solo aparece en el caché npx (`~/.npm/_npx/1d6e82a4126006c4/node_modules/tsc`).

## Los `.ts` se ejecutan sin build (type stripping) y los tsconfig lo fuerzan
- Scripts: `node src/main.ts` (`api-permisos/package.json:8`), `node src/cli.ts fixtures/bandeja-demo` (`intake/package.json:8`), tests `node --test 'test/**/*.test.ts'` (los tres, línea 7/6).
- Los tres `tsconfig.json` son idénticos (líneas 2-14): `target esnext`, `module/moduleResolution nodenext`, `noEmit`, `strict`, `erasableSyntaxOnly: true`, `allowImportingTsExtensions: true`, `verbatimModuleSyntax: true`, `noUncheckedIndexedAccess`, `skipLibCheck`, `types: ["node"]`. `include: ["src","test"]` (línea 15). No hay `rootDir`, `extends`, `paths`, `references` ni tsconfig compartido en la raíz.
- Restricciones de stripping: `erasableSyntaxOnly` prohíbe enums, namespaces con valores y parameter properties; `verbatimModuleSyntax` exige `import type` para tipos. grep en `app/src`, `intake/src`, `api-permisos/src` de `enum `, `constructor(private|public|readonly` y `namespace `: sin resultados.

## Cómo importa cada paquete el contrato de `app/`
- Siempre por ruta relativa con extensión `.ts`, sin paquete ni alias: `api-permisos/src/consulta.ts:1-2`, `main.ts:2`, `registro.ts:1-2`, `lectura-memoria.ts:1` -> `'../../app/src/contrato/index.ts'`.
- `intake/src/tipos.ts:1` -> `../../app/src/contrato/vocabulario.ts`; `intake/src/store.ts:6-7` y `hechos.ts:1` -> `../../app/src/contrato/hechos.ts` (importa submódulos, no el índice).
- Lo permite `allowImportingTsExtensions` + `include` de solo `src`/`test` (sin `rootDir`, así que `noEmit` no se queja de archivos fuera del paquete). La convención está escrita en `docs/issue-workflow.md:21` ("importa el contrato con `../../app/src/contrato/index.ts`"; `front/` figura como paquete futuro con `package.json`, `"type": "module"`, `package-lock.json`, `npm ci`, `typecheck`, `test`).

## No hay front, bundler ni framework de UI en el repo
- Raíz: `README.md`, `api-permisos/`, `app/`, `docs/`, `intake/`, `metricas/` (solo `README.md`, sin `package.json`). No existe `front/`. Sin vite/webpack/react en ningún `package.json` (solo `postal-mime` 4.2.1 en intake).
- Sin `package.json` ni `node_modules` en la raíz.

## Playwright en la máquina
- `~/.cache/ms-playwright/`: `chromium-1248`, `chromium_headless_shell-1248`, `ffmpeg-1013` (todos con `INSTALLATION_COMPLETE`). `chrome --version` -> `Google Chrome for Testing 156.0.8078.4`.
- Revisión 1248 / chromium 156.0.8078.4 corresponde a `@playwright/test` 1.64.1: `~/projects/twitch-predict/node_modules/playwright-core/browsers.json:5-8` (chromium 1248, browserVersion 156.0.8078.4) y esa versión instalada (`@playwright/test` 1.64.1; su `package.json` declara `^1.64.1`, línea 65).
- Caché npx `~/.npm/_npx/e41f203b7505f1fb`: `playwright`/`playwright-core` 1.65.2, cuyo `browsers.json` pide chromium revisión 1255 (no descargada). `npm view @playwright/test version` -> 1.65.2 (latest hoy).
- `npx --offline playwright --version` -> `Version 1.65.2` (resuelve del caché npx sin red). Por tanto, un `npx playwright` con 1.65.2 buscaría revisión 1255 y no encontraría el bundle 1248; con 1.64.1 coincide. No se probó lanzar un navegador.
- Docs: https://playwright.dev/docs/intro · https://playwright.dev/docs/browsers
- Otros proyectos de la máquina usan Playwright (`~/projects/twitch-predict/package.json:15,22`), no este repo.

## `.gitignore` y CI
- `.gitignore`: `.DS_Store`, `__pycache__/`, `docs/diagrama/legales-circuito.html` (visor generado por `construir_visor.py`), `.codegraph/`, `*.sqlite`, `*.sqlite-*`, `*.db`, `*.db-*`. No ignora `node_modules`, `dist`, `test-results/` ni `playwright-report/`.
- `.github/workflows/` no existe. `docs/issue-workflow.md:23` prohíbe pushear `.github/workflows/`. Verificación definida en `docs/issue-workflow.md:19-20` (typecheck + test por paquete, `cd intake && npm start` de punta a punta).

## Guía de diseño / UI
- No hay guía de diseño, tipografía, espaciado ni theming en `README.md` ni `docs/*.md` (grep de hex/color/css/tailwind/theme: sin resultados).
- Única fuente de colores: el diagrama. `docs/diagrama/generar_diagrama.py:100-106` define paleta por rol: PERSON `#d0bfff`, SYS `#a5d8ff`, BUILT `#b2f2bb`, PIECE `#ffec99`, SIM `#e9ecef`, PROB `#ffc9c9`, NOTE `#fff9db`; trazo `#1e1e1e` (:16), texto secundario `#495057`, zonas `#868e96`, grupos `#1971c2` y `#7048e8` (:123-125), nota `#e67700` (:132). `fontFamily` 2 (Helvetica) en 90 elementos y 1 (Virgil) en 7 del `.excalidraw`. Esto es la paleta por defecto de Excalidraw/Open Color aplicada al diagrama, no una guía de UI declarada.
- `docs/diagrama/construir_visor.py` genera el HTML ignorado; `legales-circuito.png` es imagen.

## Testing patterns
- `node --test` nativo sobre `test/**/*.test.ts`; `app/test/` tiene subcarpetas `auditoria, ayudas, contrato, gestor, lectura, metricas, modulos, notificaciones, triage`. Sin framework de test externo; sin tests de navegador en el repo.

## Open Questions
- Node 24.23 instalado vs `engines >=26`: no se verificó si algo del repo falla en 24 fuera de `app` (solo se corrió `app`).
- No se comprobó si Playwright 1.64.1 está instalable offline en este repo (no hay `node_modules`; solo cachés npx con 1.65.2).
- Pregunta 8 (README raíz y docs de cómo correr cada paquete) no cubierta aquí: fuera del alcance pedido (solo tooling/UI).
