# Decisions, assumptions and scope

First review. Anything marked «assumption» has to be validated with the Legal team (or with IT, where noted).

## Main decisions

- **One request application with modules, not one service per piece.** Intake, Triage, Manager, Notifications, Audit and Metrics share the same data (the request) and the same status changes. Splitting them into services forces syncing them and adds nothing at this volume. They run together in a single service, app (`app/src/server/`), which serves `/api/*`.
- **The permissions API is a separate service, run by 021.** It is a security boundary: authorization is decided on the server, never in the interface or in an agent. It is no longer embedded in the front: it is its own internal process, which app queries over HTTP with requests signed with a secret shared between services. app reads the access events from it for audit and metrics.
- **The permissions API decides what each person sees of each request.** app picks the candidates, composes the screens and controls access to screens by role (`isLegal`, admin). To know what each user sees, it sends the request summaries to the API in the question: a **batch query** (`POST /internal/permissions/visible`, one per screen load), a single one (`POST /internal/permissions/access`, for attachments and delivery) or one by ID (`POST /internal/permissions/fields`, for querying a request). The API answers only decisions, never request data. app sends the summaries (**B3**) because with **B2** the API still had to trust app's data and it cost a round trip, a list endpoint and the risk of a deadlock between the two services; **A** left the decision in app and **B1** meant N calls per screen. If the API does not answer or answers outside the contract, app denies.
- **The permissions API is independent in the code too.** The rules (`WHAT_SEES`, `roleOn`, `visibleFields`, `canAccess`) and the registry of people and roles live only in `permissions-api/`; app does not have that code and asks. The only shared thing is the neutral `contract/` package at the root: internal routes, signature and the shape of each question and answer, which both import and which imports neither. app reads the people registry through `GET /internal/permissions/people` before serving each request; if permissions does not answer, it keeps the last copy, and with no copy it recognizes nobody and denies. Before, permissions imported the contract from app's folder and the rules lived there: it could not be deployed on its own and a change in app changed what it decided.
- **Querying a request goes through app.** `GET /requests/{id}/status` and `GET /requests/{id}` are served by app: it reads the Manager summary and asks the permissions API which fields that user sees. Before, the permissions API served them and asked app for the summary, the only case going the other way from B3: two paths for the same thing and an extra round trip. This way the permissions API stays internal only, without public routes and without calling app, and the assignment demo runs against app.
- **The front is only interface and proxy.** It serves the interface and, on the same origin and without CORS, forwards `/api/*` and `/requests/*` to app. It has no state, no rules and no inter-service secret, and it imports nothing from app or the permissions API. `cd front && npm start` starts the three processes, which listen only on `127.0.0.1`.
- **A single writer per Intake database.** The app Intake lives in memory and nobody else can open it; the Gmail `receive` runs separately with its own database. When app has a persistent database, `receive` runs inside app, not next to it, because there is no cross-process lock.
- **The document repository is an existing, approved system.** It is integrated, not built. A single current version per request and no public links.
- **Input through dedicated channels.** The Intake reads only the `legales@` mailbox and the Legal chat channel, with access limited to that mailbox and that channel. It does not read personal inboxes; whatever reaches another inbox is forwarded to `legales@`.
- **The Intake identifies the type and Triage decides the track.** The type (NDA, supplier, document review) is *what is asked for* and defines the minimum fields. The track (template, drafting, specialized review) is *how Legal works on it*.
- **Triage criteria, all taken from the case:** whether the request fits an approved template, whether the counterparty proposes major changes and whether it needs specialized review.
- **Automatic assignment.** Legal does not see queues or pick requests: when a request is left on a track with no assignee, Dispatch assigns it to a person with that task. Today it picks whoever has the fewest active requests (`app/src/dispatch/`); the real logic is left for the dispatcher.
- **Seeing the status does not give access to the contract.** Whoever has no permission gets 404, the same as if the request did not exist.
- **Demo admin.** Sees the audit, the metrics and all notices. On a request they are just another employee: 404 and never content.
- **Notifications, logs and audit never carry contract content.** Only ID, status, who, what action and when.

## What each person sees of a request

| Role (on request P) | Status | Who took it | What is missing | Content | Attachments |
|---|---|---|---|---|---|
| Requester of P | ✔ | ✔ | ✔ | ✘ | ✘ |
| Other employee | ✘ | ✘ | ✘ | ✘ | ✘ (404) |
| Legal person who took P | ✔ | ✔ | ✔ | ✔ | ✔ |
| Another Legal person (assumption) | ✔ | ✔ | ✔ | ✘ | ✘ |

## Delivery

When Legal completes a request, the current version of the document travels as an attachment of the reply on the requester's thread: the same chat or email they used to ask or to reply last. The requester does not log into the application to look for it. That is why «Ready» requires an uploaded version (`no_version`): a request cannot be delivered without a document. Before completion, the requester receives no drafts. The table above does not change: delivery is not reading the request through the permissions API, but the final version that reaches the requester on their thread, and nobody else receives it. The rule lives in `canAccess` in `permissions-api/src/rules.ts`, and the permissions API applies it.

## Requester's simulated mailbox

The requester does not use the platform: they get replies by email or chat. The simulator builds that mailbox for them with what they sent and what Legal answered. What they sent (subject, text and attachment names) is returned only to the person who sent it: it is their mailbox, not the request. The request content, its fields and the downloadable attachments still belong to the Legal person who took it, as the table above says.

## Assumptions

- The four people split across templates, drafting and review; the ratio has to be validated.
- Assigning by lowest load within the task is enough for the demo; the dispatcher has to add availability, specialty and priority.
- A high percentage of requests fits a template. The real number is unknown and has to be measured.
- The requester receives only the final version, attached to the «completed» reply; drafts stay with Legal.
- Requests arrive at the `legales@` mailbox or the Legal chat channel.
- The email provider allows granting read access to a single mailbox (validate with IT).
- The people authorized to see the content are the Legal person who took the request (validate).
- Documents stay only on approved infrastructure; nothing is sent to external services.
- If the template percentage turns out low, the main lever becomes Triage and early escalation.
- The company has no LDAP or role directory. The permissions API manages the registry of people and roles: the admin adds and removes Legal people and their task from a front screen, and every change is recorded in the audit. Any `@empresa` email can make requests without signing up. Today it is a fixed mock list; it still has to be built.

## In v1

- Intake of the `legales@` mailbox and the Legal chat channel
- Validation of minimum fields per type
- Duplicate detection and unique ID
- Triage by simple rules
- Manager with statuses and who took each request
- Integration with the single versioned repository
- Permissions API (status reads and, for whoever took the request, its content)
- Event audit
- Notifications without content

## Out of v1

- Electronic signature
- AI-assisted drafting or review
- Integration with CRM or procurement ERP
- Negotiation with the counterparty inside the system
- Write endpoints in the permissions API
- Real login (SSO), database and deployment
- Advanced metrics dashboard

## Privacy controls

| Control | Status |
|---|---|
| Per-request authorization in the API | Done in the permissions API |
| Indistinguishable 404 for unauthorized users | Done in the permissions API and in app |
| Seeing status ≠ seeing content | Done in the permissions API |
| Append-only audit | Done in the app (in memory) |
| Encryption in the repository | Pending (provided by the existing system) |
| Internal links that require a session | Pending |
| Logs and notifications without content | Done in the app (in memory) |
| Read access limited to `legales@` and the channel | Pending (with IT) |
| Leak control toward external services | Pending |

## To validate before using it with real requests

- Triage rules and minimum fields of each type, with Legal.
- Duplicate detection threshold, with real messages.
- Who the «authorized people» for the content are, with the team.
- Read access limited to the mailbox and the channel, with IT.
- Real identity (SSO) instead of the simulated one.
- Whether someone sets priorities today or requests are handled in order of arrival.
