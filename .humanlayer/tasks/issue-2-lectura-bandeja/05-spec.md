# Issue 2 · Lectura de la bandeja: correo .eml, chat y directorio

Fuentes: `ticket.md`, `02-research-lectura.md`; base aprobada en `intake-recepcion/`: 04 CA-1..CA-6, 05 §3.1-§3.3, §5.1, §6, §9; 06 T5-T7 (grupo G1, un solo implementador). Firmas: las de 05 §5.1, sin cambios. Estado que escribe: ninguno. No toca `src/tipos.ts`.

## Criterios de aceptación

- **CA-1** (04 CA-1) Dado un `.eml` válido, cuando `leerCorreo` lo lee, entonces devuelve canal `correo`, remitente en minúsculas, `recibidoEn` ISO UTC, `idOrigen` = Message-ID sin `<>` ni espacios, `hiloOrigen` = In-Reply-To + References sin `<>` y sin repetidos, `asunto`, `cuerpo` y adjuntos `{nombre saneado, tipoMime, bytes, sha256}` sin contenido.
- **CA-2** (04 CA-2) Dado un `.eml` sin From, sin Date o con Date no parseable, o que hace fallar al parser, entonces lanza `ErrorDeLectura` con `sin_remitente`, `sin_fecha` o `eml_invalido`. Si solo falta Message-ID, `idOrigen` = `eml:<archivo>`.
- **CA-3** (04 CA-3) Dado un chat válido (05 §3.1), cuando `leerChat` lo lee, entonces canal `chat`, `idOrigen` `chat:<id>`, `hiloOrigen` `['chat:<hilo>']` o `[]`, sin `asunto`, `cuerpo` = `texto`, adjuntos con hash del base64 decodificado; sin `adjuntos` → `[]`.
- **CA-4** (04 CA-4) Dado `autor: "U01"` y directorio `{"U01":"laura.gomez@empresa.test"}`, entonces remitente `laura.gomez@empresa.test`.
- **CA-5** (04 CA-5) Dado autor fuera del directorio, JSON inválido o campo obligatorio faltante/de tipo incorrecto, entonces `ErrorDeLectura` con `autor_desconocido`, `json_invalido` o `campo_faltante`.
- **CA-6 (lectura)** Dada una ruta inexistente, que no es carpeta, o sin `directorio.json` válido (05 §3.2), entonces `leerBandeja` lanza `BandejaInvalida` con la ruta en el mensaje. Dada una bandeja sin `correo/` ni `chat/`, entonces devuelve 0 mensajes y 0 errores. (Código de salida y resumen: CLI, fuera.)
- **CA-7** `sanearNombre('../../x/evil\u0000.pdf')` → `evil.pdf`; `sanearNombre('')` y `sanearNombre(undefined)` → `adjunto`; corta en 120 caracteres.
- **CA-8** Dada una bandeja con un `.eml` válido, uno sin From y un chat con autor desconocido, entonces 1 mensaje y 2 `ErrorLectura` con `archivo` relativo (`correo/…`, `chat/…`); el resto sigue. Con `esperado.json` lo devuelve; sin él, `null`.
- **CA-9** `npm run typecheck` y `npm test` en verde.

Afuera: lectura real del buzón/chat, CLI, `fixtures/bandeja-demo/` (T13), validación profunda de `esperado.json` (la hace `evaluar`).

## Decisiones

1. **Import de postal-mime**: `import PostalMime from 'postal-mime'` e `import type { Email, Attachment } from 'postal-mime'`. Probado con `tsc --noEmit` (código 0) y Node; `import { PostalMime }` falla (research §3).
2. **`eml_invalido`**: solo si `PostalMime.parse` lanza. El orden es: parse (excepción → `eml_invalido`), remitente, fecha. Un archivo basura no lanza y cae en `sin_remitente` (sigue la regla de 05 §5.1). Test: multipart anidado 300 niveles → `EMAXNESTINGDEPTH`, verificado en prototipo (también `EMAXHEADERSIZE` con header de 3 MB).
3. **Remitente**: `from.address` recortado y en minúsculas; vacío, ausente o sin `@` → `sin_remitente`. From de grupo (sin `address`) → `sin_remitente`; no se elige un miembro, porque eso sería inventar un solicitante.
4. **Fecha**: `new Date(email.date)`; ausente o `NaN` → `sin_fecha` (postal-mime devuelve el header crudo cuando no parsea).
5. **Asunto**: `subject` recortado; si queda vacío o falta, se omite la clave `asunto` (es opcional en `MensajeEntrante`). Chat nunca tiene asunto.
6. **Referencias**: `inReplyTo` y `references` se parten con `/[\s,]+/` (espacios o comas; los dos pueden traer varios IDs), se quitan los vacíos y `<>`, en orden In-Reply-To y después References, se deduplica conservando la primera aparición. Sin minúsculas, igual que `idOrigen`, para que comparen igual.
7. **Adjuntos de correo**: `content` (`ArrayBuffer` por defecto) → `new Uint8Array(...)`; si es string, `Buffer.from(content)`. `filename: null` → `sanearNombre(undefined)` → `adjunto`.
8. **Chat**: JSON que no parsea, o que no es un objeto (array, `null`, primitivo) → `json_invalido`. Orden: forma → campos (`campo_faltante`) → autor (`autor_desconocido`). Obligatorios: `id` string no vacío, `autor` string, `fecha` string con `Date` válida, `texto` string. Opcionales con tipo incorrecto (`hilo` no string/null, `adjuntos` no array, adjunto sin `nombre`/`contenidoBase64` string) → `campo_faltante`. `hilo: ""` = sin hilo. Búsqueda en directorio con `Object.hasOwn`, así `"constructor"` no pasa por un autor válido. `tipoMime` del adjunto es opcional (por defecto `application/octet-stream`, vía `aAdjunto`).
9. **Directorio** (05 §3.2): JSON objeto no array, cada valor string con `@`, se guarda en minúsculas; si no, `BandejaInvalida`.
10. **`esperado.json` ilegible**: si existe y no parsea, o no es objeto con arrays `pedidos`, `posiblesDuplicados` y `erroresLectura` → `BandejaInvalida` nombrando el archivo. Motivo: es un insumo de evaluación que escribe quien arma la bandeja. Ignorarlo en silencio mostraría «Sin esperado.json» y escondería el error. Tratarlo como el directorio mantiene un solo camino de error (exit 1 en el CLI).
11. **Otros archivos**: en `correo/` solo entradas que son archivo y terminan en `.eml`; en `chat/` solo las que terminan en `.json` (sensible a mayúsculas, como el glob de 05). El resto se ignora sin error; se usa `lstat`, así que los enlaces simbólicos (y los rotos) se ignoran como otros archivos. Orden alfabético por nombre (`sort()` por defecto), correo primero y después chat. Mensajes y errores en ese mismo orden.
12. **Errores**: `ErrorDeLectura.message` = el motivo, sin contenido del archivo (05 §6). En `leerBandeja`, una excepción que no sea `ErrorDeLectura` (por ejemplo `EACCES`) se relanza para no esconder fallas de entorno. `archivo` relativo usa `/` (`correo/x.eml`). Si `correo` o `chat` existe pero no es carpeta (`ENOTDIR`) → `BandejaInvalida` con la ruta; una entrada que desaparece (`ENOENT`) se ignora. El directorio se guarda sin prototipo (`Object.create(null)`) para conservar una clave `__proto__`; `chat.ts` sigue con `Object.hasOwn`.

## Archivos

Crear: `intake/src/lectores/adjunto.ts`, `intake/src/lectores/correo.ts`, `intake/src/lectores/chat.ts`, `intake/src/bandeja.ts`, `intake/test/lectores/adjunto.test.ts`, `intake/test/lectores/correo.test.ts`, `intake/test/lectores/chat.test.ts`, `intake/test/bandeja.test.ts`. No se modifica nada existente. Convenciones: 05 §2.4 (imports `.ts`, `import type`, sin enum ni parameter properties, sin deps nuevas). Datos ficticios `@empresa.test`. Los `.eml` se arman como strings en el test y las bandejas con `fs.mkdtemp(os.tmpdir())` + `rm` en `after` (05 §9).

## CA → test

| CA | Test (unitario salvo indicación) |
|---|---|
| CA-1 | `correo.test.ts` · «lee remitente, fecha, Message-ID, hilo, asunto, texto y adjunto con hash» (From `"Laura Gómez" <Laura.Gomez@Empresa.TEST>`, References con dos IDs, uno repetido de In-Reply-To, PDF base64 cuyo hash se calcula con `node:crypto`; el resultado no trae `content`) |
| CA-2 | `correo.test.ts` · «sin From / From de grupo / sin Date / Date inválida / parser que falla lanza el motivo», «sin Message-ID usa eml:<archivo>» |
| CA-3 | `chat.test.ts` · «lee id, hilo, fecha y adjuntos con hash» (`c06` con hilo `c05`), «sin hilo ni adjuntos da []» |
| CA-4 | `chat.test.ts` · «traduce el autor con el directorio» |
| CA-5 | `chat.test.ts` · «autor desconocido / constructor / JSON inválido / array / sin fecha / fecha inválida / hilo numérico lanza el motivo» |
| CA-6 | `bandeja.test.ts` · «ruta inexistente, archivo o sin directorio.json lanza BandejaInvalida con la ruta», «directorio con valor sin @ es inválido», «sin correo/ ni chat/ da 0 y 0» |
| CA-7 | `adjunto.test.ts` · «sanearNombre descarta rutas y control», «vacío da adjunto», «corta en 120»; «aAdjunto calcula sha256 y bytes, tipo por defecto» |
| CA-8 | `bandeja.test.ts` · «un archivo con error no frena el resto y registra archivo relativo» (E2E de módulo con fs real), «devuelve esperado o null», «esperado.json ilegible lanza BandejaInvalida», «ignora otros archivos y ordena alfabéticamente» |
| CA-9 | `cd intake && npm run typecheck && npm test` |

## Tareas (G1, en orden, mismo implementador: comparten `ErrorDeLectura` y `aAdjunto`)

1. **T5a · adjunto**: `adjunto.ts` + `adjunto.test.ts`. CA-7. Verificar: `node --test test/lectores/adjunto.test.ts`. Sin dependencias.
2. **T5b · correo**: `correo.ts` (`ErrorDeLectura` + `leerCorreo`, decisiones 1-7, 12) + `correo.test.ts`. CA-1, CA-2. Verificar: `node --test test/lectores/correo.test.ts`. Depende de 1.
3. **T6 · chat**: `chat.ts` (decisión 8, importa `ErrorDeLectura` de `correo.ts`) + `chat.test.ts`. CA-3..CA-5. Verificar: `node --test test/lectores/chat.test.ts`. Depende de 1 y 2.
4. **T7 · bandeja**: `bandeja.ts` (decisiones 9-12) + `bandeja.test.ts`. CA-6, CA-8. Verificar: `node --test test/bandeja.test.ts`, después `npm run typecheck && npm test` (CA-9). Depende de 2 y 3.

## Preguntas abiertas

Ninguna.
