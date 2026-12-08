# Intake

Module of the request application that turns messages from the `legales@` mailbox and the Legal chat channel into requests.

## What it does

1. Normalizes each message (email or chat) into a standard request.
2. Identifies the type: NDA, supplier contract or document review.
3. Validates the minimum fields of that type. If some are missing, the request becomes «Incomplete» and the requester is asked for the data with the same ID.
4. Detects duplicates (the same request sent through both channels) and merges them.
5. Assigns a unique ID and passes the request and its type to Triage.

## Why this piece

It tackles three problems of the case at once (scattered channels, missing information and duplicate requests) and can be tested with fictitious messages and an observable result.

## Requirements and commands

Node 26 or newer (it runs TypeScript directly, without compiling). Everything runs from `app/`.

| Command | What it does |
|---|---|
| `npm install` | Installs the dependencies (`postal-mime` and, for development, `typescript` and `@types/node`). |
| `npm run demo-intake` | Processes the demo inbox (`src/intake/fixtures/demo-inbox`) and prints the summary. |
| `npm run demo-intake -- --output report.json` | The same, and also writes the full report to `report.json` (ignored by git). |
| `npm test` | Runs all tests (`node:test`). |
| `npm run typecheck` | Checks the types (`tsc --noEmit`). |
| `npm run authorize-gmail -- --account <email> [--credentials <path>]` | Authorizes reading `legales@` (once) and stores the refresh token in the credentials file. See «Receiving from Gmail (`legales@`)». |
| `npm run receive -- [--once] [--interval <seconds>] [--base <path>] [--credentials <path>] [--import <n>]` | Reads the new emails in the `legales@` Inbox and stores them in the Intake database. See «Receiving from Gmail (`legales@`)». |

For another inbox: `node src/intake/cli.ts <folder> [--output <file>]`.

The demo CLI reads local files, does not use the network and stores nothing: it processes with the same engine as the Intake database, over an in-memory SQLite database that is discarded at the end.

### Exit codes and errors

- `0`: the inbox was processed. Files that could not be read (for example, a chat from an author not in the directory) are counted under «Read errors» and do not change the code.
- `1` with an invalid inbox (a path that does not exist or is not a folder, `directory.json` missing or malformed): message on stderr with the path.
- `1` with invalid arguments (no inbox, unknown option, `--output` without a value): usage line on stderr and nothing on stdout.
- `1` with `--output` on a path that cannot be written (for example, the folder does not exist; the program does not create folders): the summary is printed anyway and stderr says `Could not write <path>: <code>` (for example `ENOENT`).

`--output` is resolved against the folder the command runs from and overwrites the file if it already exists.

## Inbox structure

The inbox simulates the mailbox and the channel with files. The exact formats are in [`05-spec-tecnica-intake.md`](../../../.humanlayer/tasks/intake-recepcion/05-spec-tecnica-intake.md), §3.

```
<inbox>/
  directory.json     # required: chat user ID -> email
  email/*.eml        # one email per file
  chat/*.json        # one chat message per file
  expected.json      # optional: expected result, for the evaluation
```

`src/intake/fixtures/demo-inbox` is the demo inbox: 12 emails and 8 chats, fictitious and in Spanish (`empresa.test` domain, made-up companies), with duplicates, threaded replies, incomplete requests and a chat from an unknown author (`c08`). Its `expected.json` describes the 11 requests that should come out (`m11`, the same request as `m02` ten days later, is merged into P-0002). The expected requests are identified by their source message, not by their ID.

## What the summary shows

The summary is plain text with counts, IDs, types, statuses, reasons, field names, inbox file names and metrics. It does not print bodies, subjects, field values, attachments or emails, except for requesters that show up inside the evaluation differences. With the demo (`npm run demo-intake`):

```
19 messages, 11 requests
Read errors: 1
  chat/c08.json: unknown_author
Requests by status: received 9, incomplete 2
Requests by type: nda 5, supplier 3, document_review 2, unknown 1
Merges: thread 3, id_in_subject 1, duplicate 4
Possible duplicates: 1
  P-0007 with P-0001
Data requests: 6 (P-0004, P-0005, P-0006, P-0009, P-0010, P-0011)
Referrals to Triage: 9
Incomplete at end: P-0009 [term], P-0011 [type]
Evaluation
  Duplicates: tp 4, fp 0, fn 0, precision 1.00, recall 1.00
  Possible duplicates: expected 1, marked 1, matching 1
  Missing at entry: tp 8, fp 0, fn 0, precision 1.00, recall 1.00
  Requests: expected 11, got 11, differences 0
  Read errors: expected 1, got 1, matching 1
```

- **Messages, requests and read errors:** how many messages were read, how many requests came out and which files could not be read, with their reason.
- **Requests by status and by type:** «incomplete» is a request that still lacks minimum fields at the end of the run.
- **Merges:** messages added to an existing request, by thread (a reply to the message), by ID in the subject or text (`P-0005`) or as a duplicate (the same request through another channel or from another person).
- **Possible duplicates:** new requests that look like another one without being merged; Legal decides them. It shows the new request and the candidate.
- **Data requests:** requests that ended up incomplete (one `incomplete_request` event every time what is missing changes). The text each requester receives is built by the Notifications module from that event, not by the Intake.
- **Referrals to Triage:** complete requests of a known type.
- **Incomplete at end:** each request that is still incomplete and the fields it lacks.
- **Evaluation:** only if the inbox has `expected.json`. It compares the result with the expected one: duplicates detected and false positives, missing fields flagged on entry, requests with differences (listed under «Requests») and read errors. Without `expected.json` the summary says `No expected.json: not evaluated`.

The `--output` report is a JSON with the details (requests with their fields, merges, referrals and audit events); its shape is in §3.4 of the technical spec. The same inbox always gives the same JSON.

## Persistent state (for connectors)

A connector (for example, the Gmail one from #14) keeps its state in a SQLite file with `src/intake/store.ts`. The demo CLI does not use it.

```ts
import { openStore, resolveBasePath } from './src/intake/store.ts';

const store = openStore(resolveBasePath(process.argv[2])); // or the INTAKE_BASE variable
const since = store.readCursor('gmail');                      // string | null
const entries = store.processNew({ messages, errors, cursors: { gmail: newCursor } });
const { requests } = store.readResult();
store.close();
```

- `resolveBasePath(arg)` returns `arg` or, if there is none, the value of `INTAKE_BASE`. **There is no default path**: with no path, with `''` or with `:memory:` it throws `InvalidBasePath`.
- `openStore(path)` rejects with `InvalidBasePath` paths inside the repo (symlinks included), dangling symlinks and folders that do not exist. A file that is not an Intake v2 database (including a v1 database, from before the indexes) gives `BaseIncompatible` and is not modified.
- `processNew({ messages, errors?, cursors? })` returns one entry per message, in processing order, and then one per read error: `{ kind: 'processed', sourceId, requestId }`, `{ kind: 'already_processed', sourceId }` or `{ kind: 'error', file, reason }`.
- `readResult()` returns the same `IntakeResult` as `processInbox`; `readReadErrors()` returns the stored errors and `readCursor(source)` the cursor or `null`. A cursor is written with `processNew({ messages: [], cursors })`.
- `readSince(cursor)` exposes the Intake events as contract events (`EventSource<IntakeEvent>`, in `app/src/contract/`). With `null` it reads from the beginning; it returns `{ kind: 'ok', events, cursor }`, and the `cursor` is kept for next time (with nothing new, the same one comes back). A malformed cursor, one from another source or one after the last event gives `{ kind: 'invalid_cursor' }`. Events carry no subject, body, field values, attachments or `sourceId`, and reading does not write to the database. `message_associated` carries the `requester` (the email of whoever sent the message): with that, Notifications tells that person when their message was merged as a duplicate.

**Idempotency.** A message whose `sourceId` is already stored, or that already appeared earlier in the same batch, gives `already_processed` and changes nothing.

**Order and out-of-order messages.** Each batch is sorted by `(receivedAt, sourceId)` and processed after everything already stored; what is stored is not reprocessed or reordered. A message dated before the last processed one is still associated with existing requests (by thread, by ID in the subject or text, or as a duplicate), and its events carry its own `receivedAt`. **Limit:** association does not go backwards. A message that cites a request that does not exist yet, or the original of a thread that arrives after its reply, is not re-associated when the missing piece shows up.

**How it processes without loading the database.** Each message is resolved with index lookups: whether its `sourceId` is already stored, which request some message in its thread belongs to, the request of the ID it cites and which requests share some word or attachment with it (each message's words are stored in `message_words` and each request's sha256 in `request_attachments`). Only the requests that can pass the review threshold are read in full. `readResult()` does read everything, because it builds the report.

**Atomicity.** Each batch (messages, errors and cursors) is stored entirely or not at all.

**Permissions and data.** The file is created with `0600` permissions (the mode of an existing file is not changed). **The SQLite file holds the content of the messages and requests and has to live on approved infrastructure**, outside the repo. `.gitignore` ignores `*.sqlite`, `*.db` and their auxiliary files as a second barrier.

The Gmail connector (#14) uses this state with the `gmail` cursor: see «Receiving from Gmail (`legales@`)». Left out: Pub/Sub (#15), retention or purging of content, encryption at rest and several processes writing at once.

## Receiving from Gmail (`legales@`)

### What it does

`npm run receive` reads the new emails in the `legales@` Inbox with the Gmail API (`history.list` and `messages.get` in `raw` format), passes them through the same reader as the demo inbox `.eml` files and stores them in the Intake database (see «Persistent state (for connectors)»). It is read-only: it asks for the `gmail.readonly` scope and does not mark, move or reply to emails. It sends content to no service: it only talks to Google (`gmail.googleapis.com` and `oauth2.googleapis.com`).

### What to ask IT for

Once:

- a Google Cloud project in the Workspace with the Gmail API enabled;
- in Google Auth platform, Branding/Audience **Internal** and an OAuth client of type **Desktop app**;
- the `https://www.googleapis.com/auth/gmail.readonly` scope, which is restricted but does not need Google verification for an internal app;
- in Admin console > Security > Access and data control > API controls, that `legales@` can authorize internal apps;
- no service account and no domain-wide delegation: the app only reads the `legales@` inbox, authorized by that same account.

IT hands over the client id and client secret of the OAuth client.

### Credentials

Create the credentials file **outside the repo**, for example `/srv/intake/gmail.json`, with the two values IT handed over, and lock down its permissions:

```
{ "clientId": "…", "clientSecret": "…" }
```

```
chmod 600 /srv/intake/gmail.json
```

`npm run authorize-gmail` adds the `refreshToken` to it. Each value can also be passed as an environment variable:

| Variable | What it is |
|---|---|
| `GMAIL_CLIENT_ID` | client id of the OAuth client |
| `GMAIL_CLIENT_SECRET` | client secret of the OAuth client |
| `GMAIL_REFRESH_TOKEN` | refresh token of `legales@` (generated by `npm run authorize-gmail`) |
| `GMAIL_CREDENTIALS` | path of the credentials file (the `--credentials` option wins over this variable) |
| `INTAKE_BASE` | path of the SQLite database (the `--base` option wins over this variable) |

- Each defined, non-empty variable wins over the file value; the file is read only if some value is missing.
- **There are no default paths**: without `--credentials` or `GMAIL_CREDENTIALS` no file is looked for, and without `--base` or `INTAKE_BASE` there is no database.
- The following are rejected: a file inside the repo (also through a symlink), anything that is not a regular file, open permissions (it asks for `chmod 600`) and invalid JSON. Messages show the path and never the content.
- **The file is a secret.** Whoever prefers environment variables copies the `refreshToken` to their secrets manager and does not leave the file on disk.

### Authorizing

```
npm run authorize-gmail -- --account legales@empresa.test --credentials /srv/intake/gmail.json
```

With the real Workspace domain instead of `empresa.test` (`--account legales@<domain>`). The command:

1. checks the file path (outside the repo) and reads the client id and client secret (from the variables or the file) before opening anything;
2. prints a URL: open it in the browser, sign in as `legales@` and accept. It waits at most 5 minutes, listening only on `127.0.0.1` (it does not open the browser itself);
3. checks that the granted access is only `gmail.readonly` and that the authorized account is the one in `--account`. **If the account does not match, nothing is saved** (`Authorization failed: different_account`);
4. saves the refresh token to the file, with `0600` permissions, next to the client id and client secret. The refresh token is never printed.

It ends with `Authorization saved to /srv/intake/gmail.json (permissions 0600). You can now run npm run receive.`

### Running

- One run: `npm run receive -- --once [--base <path>] [--credentials <path>]`, for example `npm run receive -- --once --base /srv/intake/intake.sqlite --credentials /srv/intake/gmail.json`.
- In a loop: `npm run receive -- --interval 60` (10 to 3600 s; 60 by default). It waits the interval after finishing each round, without overlapping rounds. It stops with Ctrl+C or SIGTERM and keeps everything up to the last complete batch: a half-done run saves nothing. A second signal kills the process. `--interval` does not go together with `--once`.
- `--import <n>` (1–500): reads the `n` most recent emails in the Inbox. **It is only valid on the first run**, with a database without a Gmail cursor; with a cursor it exits with 1. In a loop it applies only to the first round.
- **First run** (without `--import`): it does not import the history. It stores the mailbox's current `historyId` as the starting point and, from there, each run reads only what arrived afterwards.
- Only emails in the **Inbox** (`INBOX`, «Recibidos» in a Spanish Gmail) are read. Sent mail, spam, trash and emails that a filter moves out of the Inbox on arrival are not read.
- If the stored `historyId` expired (Gmail no longer accepts it), the run resyncs: it takes the current `historyId`, rereads the 500 most recent emails in the Inbox (the ones already stored give «already processed» and change nothing) and warns if there were more than that limit.
- All the emails of a run and the new cursor are stored together in a single batch: if something fails halfway, nothing is stored and the next run starts again from the same cursor.
- Each run that prints shows a report line and then the summary of the database's accumulated state (the same format as «What the summary shows», without evaluation). In a loop, a round with no new emails prints nothing. Example:

  ```
  gmail incremental: historyId 1000 -> 1013; 13 read (12 processed, 0 already processed, 1 errors), 0 skipped
  ```

  The mode is `initial`, `incremental`, `resync` or `import`; then come the `historyId` read at the start (`-` if there was none) and the one stored. «Read» are the Inbox emails that went through the batch: processed (new), already processed (already in the database) and read errors (in the summary they show up as `gmail:<id>: no_sender`, for example). «Skipped» are the emails that appeared in the history but were no longer in the Inbox (sent, spam, trash, archived) or were deleted before being downloaded: they are not stored and are not errors. If the resync or the import hit the limit, the line ends with `; limit reached: there may be more unread messages`.
- A single `receive` process per database: there is no cross-process lock of its own.
- `receive` and the app service (`app/src/server/`, #33) do not share a database. The app Intake lives in `:memory:` and app does not accept a database path, so `receive` writes only to its own (`--base`) and app never opens it: there are never two processes writing the same database. When app has a persistent database, the `receive` loop will run inside the app process, as the only writer, and not as a process next to it.

### Exit codes and errors

| Situation | stdout | stderr | Code |
|---|---|---|---|
| invalid usage | — | `Usage: npm run receive -- [--once] [--interval <seconds>] [--base <path>] [--credentials <path>] [--import <n>]` | 1 |
| database, credentials or `--import` with a cursor | — | the message of the problem (for example, `INTAKE_BASE` missing or the missing `GMAIL_…` variables) | 1 |
| `--once` finished | report line and summary | — | 0 |
| transient error in a loop (`network`, `quota_or_server`, `daily_quota`) | — | `<error message>; retrying in <interval> s` | keeps going |
| error that stops it (any error with `--once`, or a non-transient one in a loop) | whatever was already printed | the error message | 1 |
| Ctrl+C or SIGTERM | whatever was already printed and `Stopped: saved up to the last complete batch` | — | 0 |
| `authorize-gmail` succeeds | `Open this URL in the browser and sign in as <account> (maximum wait: 5 minutes):`, the URL and `Authorization saved to <path> (permissions 0600). You can now run npm run receive.` | — | 0 |
| `authorize-gmail` fails | whatever was already printed | `Authorization failed: <code>` or the message of the credentials problem | 1 |

- Gmail errors are `Gmail: <code>`, plus ` (HTTP <status>)` if there was a response. Codes: `network`, `quota_or_server` and `daily_quota` (transient), `not_authorized`, `invalid_refresh`, `permission` and `http`. Network failures, 429s, 500, 502, 503 and 504, and 403s for rate limits are retried up to 5 times with waits of 1, 2, 4 and 8 s before giving the error.
- `Gmail: invalid_refresh` means the refresh token no longer works (it was revoked, the password changed or it expired): run `npm run authorize-gmail` again.
- An error the program does not expect is shown as `Unexpected error: <name>` and, if it has one, its system code.
- To revoke access: in the Google account of `legales@` (Security > Third-party apps with account access), or by deleting the OAuth client in Cloud Console. Then delete the credentials file.

### Privacy

The console and the errors show only IDs, `historyId`, counts, codes and paths. Never subjects, bodies, attachments, field values or tokens. From Gmail only the `id`, the labels, the `raw` and the `historyId` are used; the content of `raw` goes to the database, which has to live on approved infrastructure (see «Persistent state (for connectors)»). The access token lives only in memory and the refresh token only in the variables or in the `0600` file.

## Assumptions to validate with Legal

These values are a starting point calibrated with the demo inbox; they were not measured with real messages.

**Minimum fields per type** (`src/intake/validate.ts`):

| Type | Minimum fields |
|---|---|
| NDA | `counterparty`, `purpose` |
| Supplier contract | `counterparty`, `purpose`, `service_scope`, `term` |
| Document review | `counterparty`, `purpose`, `attached_document` (at least one attachment) |
| Unknown | `type` (it cannot be completed without knowing what is asked for) |

**Duplicate detection** (`src/intake/similarity.ts`). The confidence that a message is a duplicate of a request is `min(1, 0.5·text + 0.3·counterparty + 0.2·attachment)`: `text` is the word similarity (Jaccard), `counterparty` is 1 if both counterparties match and `attachment` is 1 if they share a file (same SHA-256). It is discarded (0) if the types are known and different or if the counterparties are different. **The date does not count:** the same request is merged even if it arrives months after the original, also if that request was already referred to Triage.

| Constant | Value | Use |
|---|---|---|
| `TEXT_WEIGHT` | 0.5 | weight of the text similarity |
| `COUNTERPARTY_WEIGHT` | 0.3 | weight of the same counterparty |
| `ATTACHMENT_WEIGHT` | 0.2 | weight of the same attachment |
| `MERGE_THRESHOLD` | 0.5 | from here on it merges into the existing request |
| `REVIEW_THRESHOLD` | 0.35 | from here and below the merge threshold: new request with a possible duplicate |

With the demo, the four duplicates give confidences of 0.633, 0.65, 0.7 and 0.717 (`m11`, ten days after `m02`; they are merged) and the possible duplicate of `m07` gives 0.436. The demo did not need recalibration: the values are the ones in the technical spec (§5.6).

## Pending

- The demo inbox simulates the mailbox and the channel with files. Real receiving from the `legales@` mailbox (Google Workspace) is split into three issues:
  [#13](https://github.com/ram4-dev/legales-pedidos/issues/13) persistent state in SQLite and incremental processing (done, see «Persistent state (for connectors)»),
  [#14](https://github.com/ram4-dev/legales-pedidos/issues/14) reading from Gmail by history with OAuth for `legales@` (read-only) (done, see «Receiving from Gmail (`legales@`)») and
  [#15](https://github.com/ram4-dev/legales-pedidos/issues/15) notices through Pub/Sub pull and watch renewal (done as a simulated cycle in `src/intake/sources/gmail-notices.ts`: with no connection to Google and no integration into `receive`; the real integration is out of scope). The demo inbox is still the basis of the tests: no test uses real emails.
- The real chat channel is still simulated with files.
- Validate the minimum fields and the duplicate thresholds with Legal, using real messages.
