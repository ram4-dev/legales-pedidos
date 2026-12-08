# app

`app/` is the Legal request application. Today it has the contract (`src/contract/`: the types and fictitious data imported by every module, plus the contract with the permissions API, which lives in the neutral [`contract/`](../contract/README.md) package at the root), Triage (`src/triage/`, stateless mock) and the request Manager (`src/manager/`, in memory and with stateless mocks for tests), the shared event reader (`src/reader/`), the cross-cutting modules from #23 (`src/notifications/`, `src/audit/`, `src/metrics/`) and the app service (`src/server/`, #33), which wires them into an HTTP server. Each new module goes in its own folder under `src/`.

## Commands

```bash
cd app
npm ci
npm run typecheck
npm test
```

## What the contract exports

`src/contract/index.ts` re-exports everything, including the neutral `contract/` package at the root (what app shares with the permissions API: statuses, missing fields, `User` and roles, `RequestSummary`, `PermissionsEvent`, `cursor`/`cursorNumber`, the internal routes, the signature and the shape of each question and answer):

- **Vocabulary**: channels, request types, merge reasons, Intake actions and the tracks of each status.
- **Events**: `IntakeEvent`, `ManagerEvent` and `PermissionsEvent`, the `EventSource<H>` interface with `readSince(cursor)`, and `cursor`/`cursorNumber` for the cursor format. Events never carry content.
- **Manager**: `decide` (pure transition function, idempotent by `commandId`), `fingerprintOf`, `ManagerCommand`, `ManagerRequest` and the `Manager` interface.
- **Reads for the query**: `StatusRead` and `ContentRead` (with `RequestDetail`, `RequestContent` and `VisibleAttachment`: the content only the person who took the request sees). The permission rules (`WHAT_SEES`, `roleOn`, `visibleFields`) are not in app: they live only in `permissions-api/src/rules.ts`.
- **Permissions client** (`permissions-client.ts`): `callInternal`, `httpDecider`, `httpEventSource` and `readPeople`, which sign internally and deny if permissions fails.
- **Documents**: `DocumentRepository`, `DocumentVersion` and `internalLink`.
- **Fictitious data**: `SUMMARIES` and `EXAMPLE_EVENTS`, with `empresa.test` emails. The 11 people (including the admin `irene`) are no longer here: they are the permissions API registry (`permissions-api/src/people.ts`), and app receives a copy through `GET /internal/permissions/people`.

## Triage (`src/triage/`)

It is a stateless mock: a lookup in a table based on the input, with fixed fictitious data.

`triageCommands(event)` turns an Intake `referred_to_triage` event into two Manager commands: `enter` and `assign_track`. Any other event gives an empty list. The rules are an assumption to validate with Legal and are changed in `CRITERIA_BY_TYPE`:

| Type | Approved template | Counterparty changes | Specialized review | Track |
|---|---|---|---|---|
| `nda` | yes | no | no | `template` |
| `supplier` | no | no | no | `drafting` |
| `document_review` | no | yes | yes | `specialized_review` |

## Dispatch (`src/dispatch/`)

`dispatchCommands(requests, users)` is pure and stateless; `users` is the copy of the permissions API people registry. For every Manager request that is on a track with no assignee (just referred by Triage or escalated), it returns a `take` for the Legal person of that task with the fewest active requests (on a track or ready for delivery; completed ones do not count). On a tie, the first one in the registry wins. The `commandId` is `dispatch:<request>:<status>`, so running dispatch again does not assign twice. If nobody has that task, the request stays without an assignee. It is a starting point: the real dispatcher (availability, specialty, priority) replaces it.

## Manager (`src/manager/`)

There are two versions of the Manager.

**In memory** (`memory.ts`, the one the app service uses): `createManagerInMemory` and `createRepositoryInMemory` keep requests, events and versions in the process, apply `decide` (transitions, idempotency by `commandId`) and are lost on restart.

**Request log** (`query.ts`, mock): the Manager is the one that answers for a request. The Intake hands it every request it creates or changes (`processNew(batch, deliver)`), including incomplete ones, and `createMockLog` keeps a copy and answers `request(id)`, `requests()`, `detail(id)` and `attachment(id, i)`, adding the status from the in-memory Manager. Nobody asks the Intake about a request.

**Stateless mocks** (for tests): `createManager` and `createMockRepository` remain stateless mocks: they answer with the input or with fixed fictitious data, and nothing is kept between calls. Triage is also a stateless mock.

```ts
const g = createManager({ now: () => new Date().toISOString() });
```

- `run(command)` always returns `applied`, with the request and the event built from the command.
- `queue(track)` returns a fixed list of fictitious requests per track.
- `summary(id)` returns the `SUMMARIES` entry with that id, or `undefined`.
- `readSince(cursor)` returns the Manager events from `EXAMPLE_EVENTS` with `null`, and an empty list with any other cursor.
- `createMockRepository()` (`documents.ts`) implements `DocumentRepository` without storing anything: it uploads version 1 from the input and reads fixed fictitious data.

## How the contract is shared

No sibling package imports `app/`. What app shares with the permissions API is in the neutral `contract/` package at the root, with `"type": "module"`, which both import by relative path with the extension. `front/` imports nothing: it talks to the app service over HTTP.

```ts
import { FIELDS_PATH, fieldQuery } from '../../contract/src/index.ts';
```

`npm ci` in `contract/` is enough for its typecheck and tests (`npm run typecheck`, `npm test`). The app tests use the permissions API in-process (`test/fake-permissions.ts`: its rules and its people registry, without HTTP); `app/src` never imports `permissions-api/` (checked by `test/modules/independence.test.ts`).

## Notifications, audit and metrics

The three modules from #23 receive the event sources (`EventSource`) and expose `sync()`:

```ts
import { createNotifications } from './src/notifications/index.ts';
import { createAudit } from './src/audit/index.ts';
import { createMetrics } from './src/metrics/index.ts';

const notifications = createNotifications({ intake, manager });          // reads intake and manager
const audit = createAudit({ intake, manager, permissions });             // reads the three sources
const metrics = createMetrics({ intake, manager, permissions });         // reads the three sources

await notifications.sync();   // { kind: 'ok', fresh }
notifications.inbox();        // who would be told what
await audit.sync();
audit.entries({ requestId: 'P-0001' });
await metrics.sync();
metrics.compute();            // the indicators
```

- **`sync()`** reads the new events from each source's cursor, applies them and only then commits the cursors. Reading the same events twice changes nothing (an event counts only once), and two concurrent calls share the same read.
- **`invalid_cursor` and `invalid_event`** commit nothing: neither the cursors nor the events from the other sources. A failing source leaves the state as it was.
- **`src/reader/`** is the shared reader: pure, stateless functions (`readNew`, `eventKey`, `compareEvents`, `oneAtATime`) used by the three modules.
- **Notifications**: the outbox is fictitious. Notifications are only recorded and send nothing: no email, no chat. `draftNotice(n)` (`src/notifications/message.ts`) builds the text the requester would receive (`title` and `message`): for `missing_data`, one line per field with the label the Intake reads in the reply («Contraparte:», «Propósito:», «Objeto del servicio:», «Plazo:») and, if the type is missing, the three options. A `missing_data` with `repeated: true` is the follow-up: the requester answered the data request without completing anything, and `draftNotice` builds «We got your reply, but … we still need…». It is produced by the app service flow, which is the one that knows the message was answering that request (the Intake does not ask again: a «gracias» in the thread is not an answer). A duplicate merge (`message_associated` with reason `duplicate`) notifies the person who sent the message with reason `duplicate`: «We already had this request as P-0001. We added your message to it…», without content. Merges by thread or by ID do not notify, because the person already replied on that request. For `completed`, `draftNotice(n, attachment)` names the document attached to the reply. It uses only the ID, the status and field names.
- **Audit**: append only. There is no way to edit, delete or replace an entry.
- **Metrics**: compute the indicators from the events; the ones that cannot be computed yet are in `PENDING` and in [`../metrics/README.md`](../metrics/README.md).
- **Everything lives in memory** and is lost on restart; there is no database.
- **Privacy**: no output carries contract content (subject, body, field values or attachments). Only ID, status, who, what action and when; `empresa.test` emails only appear as the recipient (`to`) in the outbox.

## App service (`src/server/`)

An HTTP server with the flow and its state (#33). `createCircuit` (`circuit.ts`) builds the Intake in `:memory:`, the in-memory Manager and repository, Triage, Dispatch, Notifications, Audit and Metrics, and keeps what belongs to no module: the simulated mailbox, the attachment bytes and the follow-up requests. Whatever changes state, and the reads that must not see a half-done state, run one at a time in a single promise chain (`inSeries`), including the summary and the detail of a query. Inside `inSeries` there is only local work: no operation holds the queue while waiting for an HTTP call to the permissions API, so the others keep going while one waits for its decision (tested in `test/server/queue.test.ts`). The permissions API never asks app for anything: there is no way for the two services to wait on each other.

`http.ts` serves:

- `/api/*`: the interface routes, with `X-User` (see the table in [`front/README.md`](../front/README.md)). The board, attachments, delivery and «my requests» are decided by the permissions API through `PermissionsDecider` (the contract's `httpDecider`, via `/internal/permissions/visible` and `/internal/permissions/access`): app takes a snapshot in `inSeries`, releases the queue and asks. If the API does not answer or answers outside the contract, those screens stay empty or return 404, and stderr says `app: permissions did not decide, denying`. **Known limit:** with more than ~4000 requests the batch query goes over the 1 MiB cap (`QUERY_CAP`), permissions answers 404 and app denies: the board and «my requests» stay empty.
- `GET /requests/{id}/status` and `GET /requests/{id}`: the query of one request (see «Querying a request»).
- Any other route, including `/` and `/internal/*`: `404 {"error":"not found"}`. app does not serve the interface or internal routes: it is the one that asks.

### Querying a request

`GET /requests/{id}/status` and `GET /requests/{id}` (`query.ts`) are the public routes from the assignment. app reads the Manager summary in `inSeries`, releases the queue and asks the permissions API which fields that user sees (`POST /internal/permissions/fields`, with the summary in the question, or `null` if the request does not exist). Permissions decides and records the access event; app answers with those fields only. The detail (content and attachments) is read only if permissions allowed `content` or `attachments`, and it is copied key by key.

- The identity comes from `X-User` (ids from the permissions API people registry, exact match). With no `X-User`, an unknown one or a repeated one, the question goes with `user: null` and the answer is the 404.
- Whoever cannot see the request gets `404 {"error":"not found"}`, with the same status, body and headers (except `Date`) as a nonexistent ID, a malformed ID or a method other than `GET`. It is also the 404 if the permissions API does not answer or answers outside the contract (`app: permissions did not decide, denying`) and on any error (`app: unexpected error`): never a 500.
- `/status` never includes content or attachments, not even for the assignee. The document bytes are never served.

```bash
curl -i -H 'X-User: laura' http://127.0.0.1:8023/requests/P-0001/status   # or through the front, on 127.0.0.1:8024
curl -i -H 'X-User: carla' http://127.0.0.1:8023/requests/P-0001
```

| Test | Request | Expected response |
|---|---|---|
| A · authorized | `GET /requests/{id}/status` as its requester | 200 with `{id, status, assignee, missing}`, no content or attachments |
| B · unauthorized | `GET /requests/{id}/status` as `beto` (another area) | 404 `{error: "not found"}`, with the same status, body and headers (except `Date`) as `GET /requests/P-9999/status` |

`GET /requests/{id}` also returns `content` (fields and versions) and `attachments` (name, type and size) only for the person the request is assigned to.

Audit and Metrics read the permissions API access events with `httpEventSource` (`EventSource<PermissionsEvent>`, from `/internal/permissions/events`), through a local mirror (`permissions-mirror.ts`): `/api/audit` and `/api/metrics` first check that the user is an admin, then pull what is new into the mirror outside the queue (one read at a time) and only then, in `inSeries`, sync and answer. If the permissions API does not answer, `/api/audit` and `/api/metrics` return `500 {"error":"internal error"}` and stderr says `app: unexpected error`.

`main.ts` reads the environment and listens only on `127.0.0.1`. It is started by `cd front && npm start` together with the other two services; on its own: `SERVICES_SECRET=<secret> node src/server/main.ts`.

| Variable | Default | If missing or invalid |
|---|---|---|
| `PORT` | `8023` | `app: invalid PORT` |
| `PERMISSIONS_URL` | `http://127.0.0.1:8022` | `app: invalid PERMISSIONS_URL` |
| `SERVICES_SECRET` | none | `app: missing SERVICES_SECRET` or `app: invalid SERVICES_SECRET` |

On an error it exits with code 1 and that line, without the value; with the port taken, `app: could not listen on port <n>`. On start it prints `app listening on http://127.0.0.1:<port>`.

**`receive` and the Intake database.** The app Intake lives in `:memory:` and app does not accept a database path, so no other process can open it. `npm run receive` is still a separate process with its own database (`--base`), which app never opens: there are never two processes writing the same database, and no cross-process lock is needed. When app has a persistent database, the `receive` loop will run inside the app process (a single writer), not next to it.

## Rules

- The contract imports nothing outside its folder, except the neutral `contract/` package at the root: no `node:*` and no packages.
- The #23 modules import only the contract and `src/reader/`; none imports another.
- Events never carry content (subject, body, fields, attachments, text or `sourceId`).
- If the permissions API allows no field, it is the 404: «does not exist» and «you have no permission» look the same.
- Only the current assignee of a request sees its content and attachments.
