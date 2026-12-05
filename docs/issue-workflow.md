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
| preparar | `cd intake && npm ci` (o `npm install` si todavía no hay `package-lock.json`) |
| verificar | `cd intake && npm run typecheck && npm test` · de punta a punta: `cd intake && npm start` |
| probar la PR | `gh pr checkout <PR> && cd intake && npm ci && npm test && npm start` |
| merge | Nunca mergea el agente: lo hace el dueño después de revisar la PR |
| prohibido | Usar datos reales (personas, empresas, correos o contratos): solo datos ficticios con el dominio `empresa.test` · mandar contenido de pedidos o contratos a servicios externos · pushear `.github/workflows/` |
| riesgo alto | Permisos y autorización (`api-permisos/`), privacidad del contenido (eventos, avisos, logs), fusión de pedidos entre solicitantes |
