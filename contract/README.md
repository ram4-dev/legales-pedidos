# Contract between app and the permissions API

A neutral package: both services import it and it imports neither. It holds only what travels between them:

- **Internal routes**: `VISIBLE_PATH`, `ACCESS_PATH`, `FIELDS_PATH`, `EVENTS_PATH` and `PEOPLE_PATH`, plus `QUERY_CAP`.
- **Signature**: `signRequest` and `verifySignature` (v1, for `GET`s), `signWithBody` and `verifySignatureWithBody` (v2, for `POST`s), `SIGNATURE_HEADER`, `SIGNATURE_WINDOW_S` and `SECRET_ENV`.
- **Shape of each question and answer**, with its key-by-key validator: `visibleQuery`, `accessQuery`, `fieldQuery` (validated by permissions), `visibleResponse`, `accessResponse`, `fieldResponse`, `peopleResponse` and `permissionsEventRead` (validated by app).
- **The types those shapes use**: `RequestSummary`, `VisibleField`, `RoleOnRequest`, `VisibleDecision`, `Access`, `User` and its roles, `PermissionsEvent`, the request statuses, the missing fields, the Legal tasks and the cursor format (`cursor`, `cursorNumber`).

What is not here, on purpose:

- The permission rules (`WHAT_SEES`, `roleOn`, `visibleFields`) and the people registry live only in `permissions-api/`.
- The HTTP client (`callInternal`, `httpDecider`, `httpEventSource`, `readPeople`) and what app does when permissions fails live in `app/src/contract/permissions-client.ts`.

## How to import it

By relative path with the extension, from a package with `"type": "module"`:

```ts
import { FIELDS_PATH, fieldQuery } from '../../contract/src/index.ts';
```

## Commands

From `contract/`: `npm ci`, `npm run typecheck` and `npm test`. The tests check that `src` imports nothing outside its folder and has no permission rules or HTTP client.
