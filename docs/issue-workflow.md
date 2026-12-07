# Flujo de issues

Este repo usa [rstack](https://github.com/ram4-dev/pstack/tree/main/rstack): `rstack:plan-issues` parte el trabajo en issues y `rstack:issue-worker` resuelve cada uno (research, diseño, specs, implementación, review, tests y PR). El plugin se activa solo al abrir el repo con Claude Code, por `.claude/settings.json`.

Cómo se trabaja:

1. Cada issue dice de qué módulos y de qué estado es dueño, y de qué issues depende (`Depende de: #N`). Un issue no arranca hasta que sus dependencias estén cerradas.
2. Para que un agente lo tome, el issue necesita `agent:ready` y un solo label de complejidad.
3. El agente abre una PR y pone `agent:review`. El merge lo hace el dueño.

## Perfil rstack

| Clave | Valor |
|---|---|
| dueño | `ram4-dev` |
| labels | `agent:ready`, `agent:running`, `agent:question`, `agent:review`, `agent:failed` |
| complejidad | `complexity:low` (un módulo, pocas reglas): Sonnet medium · `complexity:medium` (un módulo con varias reglas o formatos): Sonnet high · `complexity:high` (estado compartido, seguridad o permisos): Opus high |
| preparar | `cd intake && npm ci && cd ../app && npm ci` y, desde la raíz, `cd api-permisos && npm ci` (en un paquete nuevo, `npm install` la primera vez para generar `package-lock.json`) y `cd front && npm ci` (el E2E usa el Chromium de `@playwright/test` 1.64.1; si falta, `cd front && npx playwright install chromium`) |
| verificar | `cd intake && npm run typecheck && npm test && cd ../app && npm run typecheck && npm test` y, desde la raíz, `cd api-permisos && npm run typecheck && npm test` y `cd front && npm run typecheck && npm test` (incluye el E2E en navegador) · de punta a punta: `cd intake && npm start` y el E2E de `front` |
| probar la PR | `gh pr checkout <PR> && (cd intake && npm ci && npm test && npm start) && (cd app && npm ci && npm test)` y luego `(cd api-permisos && npm ci && npm test)` y `(cd front && npm ci && npm test)` |
| paquetes | `intake/` y `app/` (la aplicación de pedidos: contrato en `app/src/contrato/`, un módulo por carpeta en `app/src/`). Cada paquete nuevo (`api-permisos/`, `front/`) tiene `package.json` con `"type": "module"`, `package-lock.json`, `npm ci`, `npm run typecheck` y `npm test`, importa el contrato con `../../app/src/contrato/index.ts`, y la PR que lo crea lo suma a `preparar`, `verificar` y `probar la PR`. Un módulo nuevo dentro de `app/src/` no toca el perfil |
| merge | Nunca mergea el agente: lo hace el dueño después de revisar la PR |
| prohibido | Usar datos reales (personas, empresas, correos o contratos): solo datos ficticios con el dominio `empresa.test` · mandar contenido de pedidos o contratos a servicios externos · pushear `.github/workflows/` |
| riesgo alto | Permisos y autorización (`api-permisos/`), privacidad del contenido (eventos, avisos, logs), fusión de pedidos entre solicitantes |
