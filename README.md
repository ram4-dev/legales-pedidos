# Legal · contract request flow

A proposal to organize how the Legal team receives and handles contract requests (NDAs, supplier contracts, document reviews) that come from Procurement and Sales.

**Goal:** handle twice as many requests with the same four people, without losing track of them, without lowering review quality, and without exposing contracts to people who should not see them.

> Status: **model and first runnable version**. The Intake, the in-memory Manager, the app service, the permissions API and the front are built and can be walked end to end with fictitious data (see [How to run it](#how-to-run-it)). There are three processes: app, the permissions API and the front.

![Flow diagram](docs/diagram/legal-requests-flow.png)

## What it solves

| Problem | How the design handles it |
|---|---|
| Requests arrive by email and by chat, with no single place | The Intake turns everything into a request with an ID; the request Manager is the single source of truth |
| Sometimes information is missing to start | Minimum fields per request type; if some are missing, the request becomes «Incomplete» and goes back to the requester with the same ID |
| The same request arrives on two channels and is worked on in two versions | Duplicate detection and merging; a single current version per request in the repository |
| «Where is my contract?» means rebuilding everything | Self-service status query through the permissions API |
| A routine request becomes complex | Explicit «escalate» transition from template to specialized review |
| Some contracts must not be seen by the whole company | Per-request access decided on the server; seeing the status does not give access to the content |

## Pieces

| Piece | What it is | Status |
|---|---|---|
| Intake | Module of the request application. Reads **only** the dedicated `legales@` mailbox and the Legal chat channel, normalizes, identifies the type, validates minimum fields, detects duplicates and assigns an ID | Done: `cd app && npm run demo-intake` ([`app/src/intake/`](app/src/intake/)) |
| Triage | Module. Given the request and its type, decides the track: template, drafting or specialized review | Stateless mock in [app/src/triage/](app/src/triage/) (#21) |
| Dispatch | Module. Assigns an assignee to every request left on a track with nobody: the person for that task with the fewest active requests. Legal does not pick or take requests | Minimal, stateless, in [app/src/dispatch/](app/src/dispatch/); the real dispatcher replaces it |
| Request Manager | Module. Status, assignee (set by Dispatch), what is missing, link to the current document | In memory in [app/src/manager/](app/src/manager/) (`createManagerInMemory`, #24); stateless mocks from #21 for tests |
| Permissions API | Separate internal service, run by 021. Decides on the server what each user sees of each request: app asks it over signed HTTP, sending the request summaries in the question, and it answers only the decision and records the access event. It has no public routes and never asks app for anything | Mandatory · done: `cd permissions-api && npm start` ([`permissions-api/`](permissions-api/)) |
| App service | An HTTP server with the flow and its state: it wires Intake, Triage, Dispatch, Manager, notices, audit and metrics, serves `/api/*` and the queries `GET /requests/{id}/status` and `GET /requests/{id}` (content only for whoever took the request), asking the permissions API what each person sees | Done, in memory: [`app/src/server/`](app/src/server/) (started by `cd front && npm start`) |
| Front | The interface, with one screen per role and fictitious identities. It is a same-origin proxy: `/api/*` and `/requests/*` go to app. It has no state or rules | Done: `cd front && npm start` starts the three services ([`front/`](front/)) |
| Document repository | Existing, approved system. One current version per request, no public links | Integrated, not built |
| Notifications, audit, metrics | Cross-cutting modules. They receive events, never the contract content | Done in the app, in memory ([`metrics/`](metrics/)) |

## How to run it

You need Node 26 or newer. Once, in each package:

```bash
cd app && npm ci && cd ..
cd permissions-api && npm ci && cd ..
cd front && npm ci && cd ..
```

Then, from the root:

```bash
cd front && npm start
```

`npm start` builds the interface (React and Obsidian UI components, with Vite) and starts the three services as separate processes: app on `127.0.0.1:8023`, the permissions API on `127.0.0.1:8022` and, once those two are listening, the front on `127.0.0.1:8024`. Open `http://127.0.0.1:8024`. Ports are changed with `PORT` (front), `APP_PORT` and `PERMISSIONS_PORT`, and the URLs the services use to talk to each other with `APP_URL` and `PERMISSIONS_URL` (by default `http://127.0.0.1:` plus each port). app and the permissions API share `SERVICES_SECRET`; if you do not pass it, a new one is generated on every start and never printed, and the front never receives it. If one service dies, the command stops the other two and exits with code 1. All three listen only on `127.0.0.1`; everything lives in memory and is lost on restart.

The browser E2E (`npm test` in `front/`) needs Playwright's Chromium; from the root: `cd front && npx playwright install chromium`.

## How to walk through the flow

At the top of the screen you choose who you are (fictitious `@empresa.test` identities, no password). The chat and email samples below are in Spanish because the Intake parses Spanish text. The steps:

1. **laura** (requester), in «Simulator»: send «Necesito un NDA» by chat (`T-INC`). You get «Request P-NNNN». In «My requests» it shows as «Incomplete», missing «counterparty, purpose». Below, in «Inbox», «Chat» tab, is Legal's reply asking for that data.
2. **laura**: reply in that same chat (it already says «Replying to P-NNNN») or, in «My requests», with «Reply». If you reply without the data, Legal asks again. Send «Contraparte: Acme SA» and «Propósito: evaluar integracion». You can also do it from the simulator, picking the message in «Reply to» (`T-RESP`). The request moves to «In template», Dispatch assigns it to Carla, and the chat receives «P-NNNN is in template.».
3. **carla** (Legal, templates), in «Legal»: the request is already in «Assigned to me». There are no queues and no «Take»: each person sees only what Dispatch assigned to them and the requests waiting for data.
4. **julia** (Legal, drafting) and **pablo** (Legal, templates): they do not see the request on their board. The next template request goes to Pablo, who has less load.
5. **carla**: if she escalates it, it moves to specialized review and Dispatch assigns it to Tomás.
6. **carla**: on the «Assigned to me» kanban, use «Version» with a file, «Ready» and «Deliver». Without a version, «Ready» does not advance. «View» opens the detail in a dialog over the board (Escape closes it). Only she sees the content.
7. **pablo**: open the request by ID. He sees status, assignee and what is missing, but not the content.
8. **laura**: in «My requests» she sees «Completed». In the inbox chat, Legal's reply arrives with the document attached (`P-NNNN-v1`); «Download» gets it, from the chat or from the card.
9. **diego**: send the same request twice, once by email and once by chat. There is a single ID, and in the inbox chat the second message gets «We already had this request as P-NNNN».
10. **beto** (another employee): search that ID in «Search by ID» and you get «Not found», the same as with an ID that does not exist.
11. **irene** (admin): look at «Audit», «Metrics» and, in «Notices», the full outbox (what each requester was told). On a request she is just another employee: she does not see its content and does not send messages.
12. **diego** (requester): send by email «Necesito un NDA con Beta SRL para evaluar distribucion» (subject «NDA Beta SRL», `T-DUP-1`) and by chat the same text with «por favor» (`T-DUP-2`). Both get the same ID and «My requests» has a single row.

You can also load the Intake demo inbox from the simulator («Load all»): `19 processed, 0 repeated, 1 read error`.

## Repo structure

```
docs/
  decisions.md              decisions, assumptions and v1 scope
  diagram/
    legal-requests-flow.excalidraw   editable source of the diagram
    legal-requests-flow.png          image to read on GitHub
    generate_diagram.py              old generator: the .excalidraw is now edited by hand, do not run it
    build_viewer.py                  builds an editable HTML viewer
app/             request application: one package, one module per folder
  src/contract/        types and fictitious data imported by every module, and the permissions client (#20)
  src/intake/          Intake (2): reads email and chat, validates, detects duplicates and assigns an ID
  src/triage/          track of each referred request, rules in a table, stateless mock (#21)
  src/dispatch/        assigns an assignee to whatever is left on a track with nobody: lowest load for the task
  src/manager/         status, assignee (set by Dispatch), what is missing and current document: in memory with decide (#24) and stateless mocks (#21)
  src/reader/          shared event reader (#23)
  src/notifications/   fictitious outbox (#23)
  src/audit/           append only (#23)
  src/metrics/         indicators (#23)
  src/server/          app service: the flow, its state, /api/* and the request query, which asks the permissions API (#33)
contract/        contract between app and the permissions API: internal routes, signature and shape of each question and answer; imports nobody
permissions-api/ mandatory permissions API (3): separate internal service, with the rules and the people registry; imports only contract/ (#22, #32)
front/           interface and same-origin proxy; `npm start` starts the three services (#24, #33)
metrics/         how we know it works (4)
```

## Viewing and editing the diagram

- **In excalidraw.com:** menu → Open → `docs/diagram/legal-requests-flow.excalidraw`.
- **Local viewer:**

  ```bash
  cd docs/diagram
  python3 build_viewer.py legal-requests-flow.excalidraw legal-requests-flow.html
  open legal-requests-flow.html
  ```

  The viewer runs in your browser and only downloads the Excalidraw library from a CDN.
- **README PNG:** after editing, `export_png.mjs` draws the `.excalidraw` with the same library in Playwright's Chromium (the one in `front/`) and writes the README image:

  ```bash
  cd docs/diagram
  PLAYWRIGHT=../../front/node_modules/playwright/index.js node export_png.mjs legal-requests-flow.excalidraw legal-requests-flow.png
  ```

  It only downloads the library and its fonts from the CDN; the scene never leaves the page.

## How we work

Issues are split and solved with [rstack](https://github.com/ram4-dev/pstack/tree/main/rstack). Labels, verification commands and repo rules: [`docs/issue-workflow.md`](docs/issue-workflow.md).

## Next steps

1. Intake: a real Gmail connector (see [`app/src/intake/README.md`](app/src/intake/README.md)) and a measurement of how well it detects duplicates and missing data.
2. Metrics: take the baseline with the current flow and review the pending indicators in [`metrics/README.md`](metrics/README.md).
