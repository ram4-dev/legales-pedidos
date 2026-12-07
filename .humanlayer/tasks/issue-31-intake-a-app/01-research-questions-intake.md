# Preguntas de research (descriptivas, sin opinar)

## A. Paquete intake/ y rutas
1. Qué archivos hay en `intake/` (src, test, fixtures, README, .gitignore, scripts de package.json) y qué hace cada script.
2. `intake/src/rutas.ts`: cómo calcula la raíz del repo y qué validaciones hace sobre bases y credenciales; qué tests (`rutas.test.ts`, `store.test.ts`, otros) arman rutas relativas a esa raíz (con `new URL`, `import.meta.url`, `path.resolve`, etc.), línea por línea.
3. Qué paths relativos a `intake/` (fixtures, `reporte.json`, bandeja de demo, `.env`, credenciales) usan el código y los tests (`import.meta.url`, `process.cwd()`, strings).
4. Qué imports de `intake/src` y `intake/test` apuntan a `app/src/contrato/...` y cuáles a paquetes externos (`postal-mime`, `node:*`).
5. `.gitignore` de intake/ y de app/ (y raíz): contenido.

## B. Importadores y docs de afuera
6. Todos los archivos fuera de `intake/` que importan o nombran `intake/` (código, tests, package.json, tsconfig, docs, README, `docs/`, `.claude`, `.github`), con línea. Excluir `.humanlayer/`.
7. `app/test/contrato/paquete.test.ts`: qué verifica exactamente (dependencias, tsconfig, regla D3 de imports de `app/src/contrato`).
8. Tests de docs (`front/test/docs.test.ts`, `docs.test.ts` en intake y app): qué textos/archivos verifican.
9. README raíz y README de intake: secciones que mencionan estructura, piezas, cómo levantarlo, comandos.
10. Qué nombres de scripts hay hoy en `app/package.json`, `front/package.json` y `api-permisos/package.json`, y qué `src/` y `test/` subcarpetas tiene `app/`.
11. Cómo `front/src/servidor/http.ts` (~línea 265) y demás resuelven la ruta de la bandeja de demo.
12. Versiones de Node/tsconfig/lock: `app/package-lock.json` vs `intake/package-lock.json` (quién tiene `postal-mime`).
