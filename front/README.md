# front

The web interface for requests, with one screen per role, and the command that starts the three services. Only fictitious `@empresa.test` data. Since #33 the front has no state or rules: it serves the interface and acts as a same-origin proxy: `/api/*` and `/requests/*` go to the app service (`app/src/server/`), which asks the permissions API (`permissions-api/`). The front does not talk to the permissions API. It imports nothing from `app/`, `permissions-api/` or the Intake (a test checks this over `src/`) and has no runtime dependencies.

The interface is in `web/`: React, Tailwind v4 and [Obsidian UI](https://www.obsidianui.dev) components (shadcn style, on Radix), copied into `web/src/components/ui/`. Vite builds it into `public/` (not versioned) and the server serves that build. All of that is devDependencies: the server still has no runtime dependencies.

## Commands

From `front/` (you need Node 26 or newer, and `npm ci` also done in `app/` and `permissions-api/`):

- `npm ci`
- `npm start`: builds the interface (`vite build`) and runs `node src/launch.ts`, which starts the three services (see «Three services»). The front listens on `http://127.0.0.1:8024`.
- `npm run server`: only the front (`node src/server/main.ts`), which forwards to app and the permissions API already started separately.
- `npm run build`: only builds the interface into `public/`. `npm run dev` rebuilds it on every change.
- `npm run typecheck`: the server and the tests (`tsconfig.json`) and the interface (`web/tsconfig.json`).
- `npm test`: builds the interface and runs the unit tests and the browser E2E.
- `npm run test:unit`: only the unit tests (`node --test`).
- `npm run test:e2e`: builds and runs only the E2E (Playwright), at 390×844 (phone) and 1280×800 (desktop).

The E2E uses the Chromium from `@playwright/test` `1.64.1`. If it is missing: `npx playwright install chromium`. Each project (phone and desktop) runs its own `node src/launch.ts` with its own ports and empty state.

## Three services

`npm start` launches three child processes (it does not import them) and does not finish until it is stopped with Ctrl+C:

| Process | Listens on | What it serves |
|---|---|---|
| app (`app/src/server/main.ts`) | `127.0.0.1:8023` (`APP_PORT`) | `/api/*` and `/requests/*`, asking the permissions API |
| permissions API (`permissions-api/src/main.ts`) | `127.0.0.1:8022` (`PERMISSIONS_PORT`) | only signed internal routes, for app |
| front (`src/server/main.ts`) | `127.0.0.1:8024` (`PORT`) | the interface and the proxy |

It starts app and the permissions API, waits for each one's startup line and only then starts the front: when the front answers `/`, the other two are already listening. stdout is the three startup lines; stderr, whatever the children write. `APP_URL` and `PERMISSIONS_URL` choose the URLs passed to the children that use them (the front sees `APP_URL`; app, `PERMISSIONS_URL`); by default they are `http://127.0.0.1:<APP_PORT>` and `http://127.0.0.1:<PERMISSIONS_PORT>`. The two services share `SERVICES_SECRET`; if it is not set, `launch.ts` generates a random one per start and does not print it. The front never receives it. If a child exits, it stops the other two and exits with code 1 and `launch: exited <service>`. On SIGINT or SIGTERM it stops all three.

The front alone, `npm run server`, reads:

| Variable | Default | If invalid |
|---|---|---|
| `PORT` | `8024` | `front: invalid PORT` |
| `APP_URL` | `http://127.0.0.1:8023` | `front: invalid APP_URL` |

The URL is an origin without credentials, path, query or fragment, and with `http` only to `127.0.0.1`, `[::1]` or `localhost`. With an invalid value or the port taken it exits with code 1 and a fixed line, without the value. It listens only on `127.0.0.1`, because `X-User` can be forged.

## Proxy

For `/api/*` and `/requests/*` the front forwards the method, the path and the query exactly as they arrived (without normalizing `..` or `%2e`), every copy of `X-User`, `content-type`, `content-length` and the body. It returns the status, the headers (except `connection`, `keep-alive` and `transfer-encoding`) and the body as they are, binary downloads included. No other browser header goes through. If the service does not accept the connection or sends no headers within 15 s, it answers `502 {"error":"service unavailable"}` and writes `front: app is not responding` to stderr. If the service cuts off in the middle of the body, the response is cut off. The other routes are `GET /`, `GET /assets/*` or the front's single 404.

## Everything lives in memory

Requests, messages, versions, notices and metrics are in the app service's memory, and the permissions API accesses in its own. Everything is lost on restart. There is no database and no new files. If the permissions API is restarted and app is not, audit and metrics return 500 until app is restarted: that is why `npm start` stops all three if one dies.

## Identity

It is simulated: the selector at the top picks one of the 11 fictitious users and the browser sends its id in the `X-User` header. There is no login and no cookies. The browser hides what does not apply, but the server decides: every route answers `404 {"error":"not found"}` on any denial.

## HTTP routes

The same as before #33, with the same responses. app answers them (the `/requests/*` ones with the permissions API decision); the front only forwards them.

| Method and route | What it does |
|---|---|
| `GET /api/users` | The 11 users (`id`, `name`, `role`, `task?`), without email |
| `POST /api/simulator/messages` | Sends a message by `email` or `chat` to the real Intake, with optional `repliesTo` (own messages only) and optional `attachments`: up to 5 `{ name, mimeType?, base64 }`, 1 MB in total. If it was answering a data request and completed nothing, Legal asks again (a `missing_data` notice with `repeated: true`) |
| `GET /api/simulator/sent/{m}` | Message `m` as it was stored in the sender's simulated mailbox, as `text/plain`: optional `Asunto:` and `Adjuntos:` lines, an empty line and the text. Only for that person; for anyone else, the single 404 |
| `GET /api/attachments/{id}/{n}` | Attachment `n` of the request, as `attachment`. Only for whoever sees the attachments (the Legal person who took it); otherwise, the single 404 |
| `GET /api/simulator/sent` | Sent messages: channel, request and date, without body or subject (the text comes from `GET /api/simulator/sent/{m}`) |
| `GET /api/simulator/demo` | Files of the Intake demo inbox, each with `testCase`: what it tests |
| `POST /api/simulator/demo` | Processes one file (or all) with its original sender |
| `GET /api/my-requests` | The IDs of the user's own requests |
| `GET /requests/{id}/status` | Request status: app reads it from the Manager and the permissions API decides what is shown |
| `GET /requests/{id}` | Status and, only for whoever took the request, content and attachments (decided by the permissions API) |
| `GET /api/legal/board` | Incomplete requests and «Assigned to me» (Legal only). No queues: Dispatch does the assignment |
| `POST /api/legal/actions` | `escalate`, `mark_ready` and `complete`, with `commandId` (Legal only). `mark_ready` without an uploaded version gives 409 `no_version`. `take` gives 400: after every referral or escalation, the server runs `dispatchCommands` and assigns the request |
| `POST /api/legal/versions` | Uploads a document version, up to 1 MB (Legal only) |
| `GET /api/deliveries/{id}` | The delivered document (current version, `P-NNNN-vN`, as `attachment`). Only for the requester and only once the request is completed; otherwise, the single 404 |
| `GET /api/notifications` | Notices, without request content, each with the text the requester receives (`title` and `message`). All have `channel`: the chat or email thread used for the reply (the requester's last message on that request). The `completed` ones have `attachment` (`name`, `bytes`, `version`) and the message names it. The `missing_data` ones have `replied`: `true` if another data request came later for the same request or if nothing is missing anymore |
| `GET /api/audit` | Audit, with optional `?commandId=` (admin only) |
| `GET /api/metrics` | Indicators (admin only) |

JSON bodies up to 16 KiB (1.5 MiB for versions and for messages with attachments; the text of a message is still capped at 16 KiB). Any other route or method gives the single 404.

## What each role sees

- **Requester** (`laura`, `ana`, `sofia`, `martin`, `diego`): Simulator and My requests (with «Search by ID»). There are no «Notices»: requesters do not use the platform to find out, they get replies by email or chat. They see status, assignee and what is missing, never content.
  - **Inbox** (in the Simulator): simulates their email and chat. «Email» has one thread per request, with what they sent and Legal's replies (`legales@empresa.test`). «Chat» is a single conversation with bubbles. The replies are the Notifications notices that go through that channel (`title`, `message` and `attachment`, written by `draftNotice`): data request, in progress, «we already had it» if they repeated a request, and done with the attached document and «Download».
  - They reply from the inbox, like answering the email or the chat (`POST /api/simulator/messages` with `repliesTo`, their last message on that request). In the chat, the composer already points to the last unanswered data request («Replying to P-NNNN»); the cross switches it to a new message. They can also do it from «My requests» with «Reply», which shows Legal's message and adds a «Label: » line for each missing field. It is not a form.
  - What they sent (subject, text and attachment names) can be read in their own inbox, including what came in through the demo inbox with its original sender. It is their mailbox: the server returns it only to that person (`GET /api/simulator/sent/{m}`). The request still has no content for the requester anywhere else in the app.
  - «New message» and the inbox composers have «Attach»: up to 5 files, 1 MB in total.
  - If they answer a data request without the data, it does not go silent: Legal replies «We got your reply, but … we still need…» in the same thread.
- **Legal** (`carla`, `pablo`, `julia`, `tomas`): also the board, where «Deliver» completes the request and sends the current version as a reply on the requester's thread («Ready» first requires a version): «Assigned to me» (what Dispatch assigned to them) and incomplete requests with what they are missing. They do not see queues or pick requests. «View» opens the detail in a dialog on top of everything, closed with Escape or the cross. Only whoever took a request sees its content and attachments, and in the detail each attachment has «Download» (what the requester sent from the simulator or what the demo files had).
- **Employee** (`beto`): sees their own; someone else's request gives «Not found».
- **Admin** (`irene`): Audit, Metrics and «Notices»: the outbox with what each requester was told (newest first; data requests already answered say «Replied»). On a request she is just another employee: 404 and never content. She does not send messages, but she can load the demo inbox.

## Known limits

- The Intake does not re-associate a reply from the demo inbox that is sent before its original.
- Users, requests and messages are fictitious and fixed; there is no real Gmail or chat.

## Visual guide

Color tokens in `web/src/styles.css` (light and dark following the system), on top of the shadcn variables used by the Obsidian UI components:

- Blue primary action (`--primary`), white surfaces on a very light gray background, soft borders and a 12 px radius.
- Statuses with their own tone (`TONES` in `web/src/components/common.tsx`): incomplete amber, on a track blue, ready and completed green, received and in Triage gray. The status text is always written out, never color alone.
- Geist typeface (served from `public/assets`, no CDN).
- Role navigation in tabs under the header (on phones it scrolls sideways), and the content uses the full width.
- «Assigned to me» is a three-column kanban: In progress, Ready for delivery and Completed. Each card shows only ID, type and the actions for its column; «Version» opens the file picker and uploads the file as soon as it is chosen.
- Minimal copy: no descriptions under titles and no help text; the title and the label are enough.
- Touch targets of at least 44 px and visible keyboard focus: a 2 px `#1971c2` outline, no transition.
- Selects are native, styled like the components: they work with keyboard and screen readers, and are automated with `selectOption`.
- Nothing below 13 px. Labels without spaced capitals and titles with `text-wrap: balance`.
- Hierarchy without generic metric cards: counts go next to each section title (`SectionTitle`) and there are no cards inside cards. Radii are concentric (card 16 px, row 12 px).
- Short, purposeful motion: `ease-out` `cubic-bezier(0.23, 1, 0.32, 1)`; buttons scale to 97 % when pressed and dialogs close in 150 ms. Never `transition: all`. With `prefers-reduced-motion` there are no animations.
- The view lives in the URL (`#legal`), so back and forward work. Navigation uses links, there is a «Skip to content» link and the tab title changes with the view.
- Forms: Enter submits (in the simulator, ⌘ or Ctrl + Enter). Placeholders end in «…». The spinner appears only after 150 ms and the button text does not change.
- Dates with `Intl.DateTimeFormat` in the browser language (`<Date>`), tabular numbers, and number and unit joined by a non-breaking space (`withUnit`).
- On phones, the audit table stacks into blocks with a label per field and there is no horizontal scroll. Per-person and per-track metrics are shown as lists.
- Checked with the [Impeccable](https://impeccable.style) detector (`impeccable detect`, with `DO_NOT_TRACK=1`) at 390 and 1280 px.

## CSP

`default-src 'self'`, no inline scripts. The only exception is the `<style>` the dialogs inject to lock scrolling: it is allowed with a nonce that changes on every `GET /` response (header and `<meta name="csp-nonce">`).
