# Issue workflow

This repo uses [rstack](https://github.com/ram4-dev/pstack/tree/main/rstack): `rstack:plan-issues` splits the work into issues and `rstack:issue-worker` solves each one (research, design, specs, implementation, review, tests and PR). The plugin is enabled automatically when the repo is opened with Claude Code, through `.claude/settings.json`.

How we work:

1. Each issue says which modules and which state it owns, and which issues it depends on (`Depende de: #N`, the literal line the rstack dispatcher looks for; GitHub's native *blocked by* also works). An issue does not start until its dependencies are closed.
2. For an agent to take it, the issue needs `agent:ready` and exactly one complexity label.
3. The agent opens a PR and sets `agent:review`. The owner does the merge.

## Perfil rstack

The rstack skills read this section by its Spanish heading and keys (`dueño`, `preparar`, `verificar`, `probar la PR`…), so those stay as they are; the values are in English.

| Clave | Valor |
|---|---|
| dueño | `ram4-dev` |
| labels | `agent:ready`, `agent:running`, `agent:question`, `agent:review`, `agent:failed` |
| complejidad | `complexity:low` (one module, few rules): Sonnet medium · `complexity:medium` (one module with several rules or formats): Sonnet high · `complexity:high` (shared state, security or permissions): Opus high |
| preparar | `cd app && npm ci` and, from the root, `cd permissions-api && npm ci` (in a new package, `npm install` the first time to generate `package-lock.json`) and `cd front && npm ci` (the E2E uses the Chromium from `@playwright/test` 1.64.1; if it is missing, `cd front && npx playwright install chromium`). The `front` and `app/test/server` tests start app and the permissions API as processes, so they need all three `npm ci` |
| verificar | `cd app && npm run typecheck && npm test` and, from the root, `cd permissions-api && npm run typecheck && npm test` and `cd front && npm run typecheck && npm test` (includes the browser E2E, which starts the three services with `node src/launch.ts`) · end to end: `cd app && npm run demo-intake` and the `front` E2E |
| probar la PR | `gh pr checkout <PR> && (cd app && npm ci && npm test && npm run demo-intake)` and then `(cd permissions-api && npm ci && npm test)` and `(cd front && npm ci && npm test)` |
| paquetes | `app/` (the request application: contract in `app/src/contract/`, one module per folder in `app/src/`, the Intake in `app/src/intake/`). Each new package (`permissions-api/`, `front/`) has a `package.json` with `"type": "module"`, `package-lock.json`, `npm ci`, `npm run typecheck` and `npm test`, imports only the neutral `contract/` package at the root with `../../contract/src/index.ts` (except `front/`, which imports nothing from `app/` or `permissions-api/`: it launches them as processes and proxies them), and the PR that creates it adds it to `preparar`, `verificar` and `probar la PR`. A new module inside `app/src/` does not change the profile |
| merge | The agent never merges: the owner does it after reviewing the PR |
| prohibido | Using real data (people, companies, emails or contracts): only fictitious data with the `empresa.test` domain · sending request or contract content to external services · pushing `.github/workflows/` |
| riesgo alto | Permissions and authorization (`permissions-api/` and the internal endpoints of `app/src/server/`), the front proxy (which routes and headers it forwards), content privacy (events, notices, logs), merging requests across requesters |
