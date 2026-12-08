# Permissions API (mandatory)

A separate internal service, run by 021, that decides on the server what each user can see of each request. app asks it; the browser never talks to it directly. It is built with `node:http`, has no runtime dependencies, and imports only the neutral contract at the root (`../../contract/src/index.ts`): it imports nothing from app. The permission rules (`src/rules.ts`) and the registry of people and roles (`src/people.ts`) live only here.

## Commands

From `permissions-api/`:

- `npm ci`
- `npm run typecheck`
- `npm test`
- `npm start`: listens on `http://127.0.0.1:8022` (another port with the `PORT` variable). It needs `SERVICES_SECRET` (see «Running it»). It has no public routes: the browser and the `curl` of the tests talk to app, and app asks this API.

## Running it

```bash
SERVICES_SECRET=<secret> npm start
```

- `SERVICES_SECRET`: the same value in app and in the API. The secret never travels: every internal request carries the header `x-service-signature: t=<unix s>,f=<hex>`, where `f` is the `HMAC-SHA-256` keyed with the secret. `GET`s sign `v1\n<METHOD>\n<path with query>\n<t>`; that v1 signature is only for `GET`s. `POST`s use the v2 signature, which also covers the body bytes. The receiver accepts only a signature of that same request with `t` within `60 s` of its own clock, verifies it in constant time and answers the 404 otherwise. Neither the secret nor the signatures are written to logs or responses. If the clocks of app and the API differ by more than 60 s, the API rejects the queries and app denies (`app: permissions did not decide, denying`). A signature reused within those 60 s is accepted: for a `GET` it changes nothing, but repeating a `POST` within 60 s duplicates the event. Node 26 or newer is required (`engines`). Use a fictitious sample value in local tests.
- If something is missing, the process exits with code 1 and one line: `permissions-api: invalid PORT`, `permissions-api: missing SERVICES_SECRET` or `permissions-api: invalid SERVICES_SECRET` (the secret only allows printable ASCII characters, no spaces).
- The API calls no service: it does not need app's address. Everything it needs to decide comes in the query.

What app asks the API: `GET /internal/permissions/events?since=<cursor>` with the v1 signature, which returns `EventRead<PermissionsEvent>`; `GET /internal/permissions/people` with the v1 signature, which returns the registry of people and roles (`{"kind":"ok","people":[…]}`); and the three queries `POST /internal/permissions/visible`, `POST /internal/permissions/access` and `POST /internal/permissions/fields` with the v2 signature (see below). Without a valid signature, the answer is the same 404 as any other. app reads the events with `httpEventSource`, the people with `readPeople` and asks with `httpDecider`, all three from app's client (`app/src/contract/permissions-client.ts`), which sign internally.

## Internal queries from app

app sends the request summaries in the question and the API answers only the decision.

- `POST /internal/permissions/visible` (batch, one per screen load). Body: `{"user":"carla","summaries":[…]}`. Response: `{"kind":"ok","visible":[{"id":"P-0004","role":"legal_assignee","fields":[…]}]}`, only with the requests that user can see and the fields they see of each one.
- `POST /internal/permissions/access` (single, for attachments and delivery). Body: `{"access":"delivery","user":"ana","summary":{…}}`. Response: `{"kind":"allowed"}` or `{"kind":"denied"}`.
- `POST /internal/permissions/fields` (one request queried by ID: `GET /requests/{id}/status` and `GET /requests/{id}` in app). Body: `{"user":"ana","requestId":"P-0003","summary":{…}}`, with `"summary":null` if the Manager does not have that request: the question is still asked, so the event is recorded and the answer takes the same time. Response: `{"kind":"ok","fields":["status","assignee","missing"]}`; an empty `fields` means they see nothing and app answers the 404.
- Body cap: `1 MiB`. Beyond that, the answer is the 404.
- v2 signature: the signed text is `v2\n<METHOD>\n<path>\n<t>\n<sha256 of the body>`, with the same `HMAC-SHA-256` and the same `60 s` window. v1 is for `GET`s and v2 for `POST`s; the route picks the version, not the header. The signature is verified before reading the JSON.
- Without a valid signature, with the body over the cap, with an invalid query or with another method, the answer is the same 404 as any other. An invalid query writes `permissions-api: internal query outside the contract` to stderr.

## Rules

- app resolves the identity from the `X-User` header (ids from the people registry, exact match) and it arrives as `user`; `null` if it is missing or not a user. The API looks that id up again in its own registry.
- Deny by default: without a rule that allows it, the user sees nothing.
- `visibleFields` (in `src/rules.ts`) says what each role sees of a request:

| Role on the request | Example | Fields |
|---|---|---|
| requester | `ana` on `P-0003` | `status, assignee, missing` |
| legal_assignee | `carla` on `P-0004` | `status, assignee, missing, content, attachments` |
| legal_other | `julia` on `P-0004` | `status, assignee, missing` |
| other_employee (the admin too) | `beto` on `P-0003` | none |

With what the API decides, app answers `GET /requests/{id}/status` (never content or attachments) and `GET /requests/{id}` (content and attachments only for the assignee). The responses, the single 404 and tests A and B are in [`app/README.md`](../app/README.md#querying-a-request).

## People and roles

Assumption: the company has no LDAP or role directory, so this API keeps the people registry (`src/people.ts`). Each person has `id`, `email`, `name` and `role` (`requester` or `employee` with their `area`, `legal` with their `task`, or `admin`). Today it is the fixed mock list (11 people); adding and removing people from a front screen, with every change in the audit, is still missing. app reads the registry through `GET /internal/permissions/people` before serving each request and, if the API does not answer, keeps using the last copy it read (with no copy at all, it recognizes nobody and denies). Reading the registry records no event.

## Audit

Every query of a request by ID (`fields`) and every single query (`access`) records a `permissions:<n>` event (`user`, `requestId`, `action: access_allowed | access_denied` and `at`), without content; also when the request does not exist. A batch query records a single `listing` event (`user`, `count` and `at`, without `requestId`). `user` is `null` if it is not a known user. `AccessLog` implements `EventSource<PermissionsEvent>`: it is read with `readSince(cursor)`. It keeps events only in memory, so after a restart an old cursor gives `invalid_cursor`. If recording fails, the answer is the 404 and app denies.

## Security

The API listens only on `127.0.0.1` and serves only signed internal routes. The stderr notices are fixed texts, with no request data.

## Tests it must pass

Tests A and B from the assignment run against the public query, which app serves and this API decides: see [`app/README.md`](../app/README.md#querying-a-request).

## Out of v1

Writes, login, database, deployment, event persistence and secret rotation.
