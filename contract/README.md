# Contrato entre app y la API de permisos

Paquete neutro: lo importan los dos servicios y no importa a ninguno. Tiene solo lo que viaja entre ellos:

- **Rutas internas**: `VISIBLE_PATH`, `ACCESS_PATH`, `FIELDS_PATH`, `EVENTS_PATH` y `PEOPLE_PATH`, más `QUERY_CAP`.
- **Firma**: `signRequest` y `verifySignature` (v1, para los `GET`), `signWithBody` y `verifySignatureWithBody` (v2, para los `POST`), `SIGNATURE_HEADER`, `SIGNATURE_WINDOW_S` y `SECRET_ENV`.
- **Forma de cada pregunta y respuesta**, con su validador clave por clave: `visibleQuery`, `accessQuery`, `fieldQuery` (las valida permisos), `visibleResponse`, `accessResponse`, `fieldResponse`, `peopleResponse` y `permissionsEventRead` (las valida app).
- **Los tipos que esas formas usan**: `RequestSummary`, `VisibleField`, `RoleOnRequest`, `VisibleDecision`, `Acceso`, `Usuario` y sus roles, `PermissionsEvent`, los estados del pedido, los faltantes, las tareas de Legales y el formato del cursor (`cursor`, `cursorNumber`).

Lo que no está acá, a propósito:

- Las reglas de permisos (`WHAT_SEES`, `roleOn`, `visibleFields`) y el registro de personas viven solo en `permissions-api/`.
- El cliente HTTP (`callInternal`, `httpDecider`, `httpEventSource`, `readPeople`) y lo que hace app cuando permisos falla viven en `app/src/contract/permissions-client.ts`.

## Cómo se importa

Por ruta relativa y con extensión, desde un paquete con `"type": "module"`:

```ts
import { FIELDS_PATH, fieldQuery } from '../../contract/src/index.ts';
```

## Comandos

Desde `contract/`: `npm ci`, `npm run typecheck` y `npm test`. Los tests verifican que `src` no importe nada fuera de su carpeta ni tenga reglas de permisos o un cliente HTTP.
