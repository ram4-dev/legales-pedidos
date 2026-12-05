---
date: 2026-12-05
git_commit: c9b337c
branch: main
repository: legales-pedidos
topic: Intake (recepción de pedidos) — estado actual, herramientas y formatos
type: research
tags: [intake, typescript, email, chat, duplicados]
status: complete
---

# Research: Intake

## Research Question

Ver `01-research-questions-intake.md` (7 preguntas: documentos del repo, herramientas TS/Node, formato `.eml` y parsers, formato de mensajes de chat, detección de casi duplicados, campos de formularios de recepción legal, acceso acotado a un buzón).

## Research Methodology

Dos investigadores en paralelo (`rstack:factory-researcher`): uno sobre el repo y las herramientas locales (lectura de archivos y prototipo con Node 26 en un directorio temporal), otro sobre fuentes web oficiales. Más un prototipo propio de `postal-mime` con Node 26 (directorio temporal, borrado).

## Summary

- El repo define al Intake como **módulo** de la aplicación de pedidos con cinco responsabilidades (normalizar, identificar tipo, validar campos mínimos, fusionar duplicados, asignar ID) y no tiene código todavía. Los campos mínimos, el umbral de duplicados y qué pasa al fusionar están sin definir.
- La máquina tiene Node v26.11.1, npm 11.20.0 y pnpm 11.10.0; **no tiene `tsc`**. Node 26 ejecuta `.ts` sin flags por *type stripping* y `node:test` corre tests `.ts`, con cobertura.
- `postal-mime` (MIT-0, 0 dependencias, con tipos) parsea `.eml` con Node 26 sin compilar: remitente, `Message-ID`, `In-Reply-To`, `References`, texto y adjuntos.
- Slack, Google Chat y Teams modelan autor, hilo, fecha y adjuntos con campos distintos; el caso no dice qué chat usa la empresa.
- Para casi duplicados no hay una librería JS mantenida y con tipos que sea claramente estándar (`string-similarity` está deprecada; `minhash` abandonada; `fastest-levenshtein` sin releases desde 2022).
- Microsoft 365 permite acotar la lectura de una aplicación a un buzón (RBAC for Applications). En Google Workspace no se encontró una restricción por buzón documentada para domain-wide delegation.

## Detailed Findings

### El repo define responsabilidades del Intake, pero no sus datos

- Módulo de la aplicación, no servicio aparte (`docs/decisiones.md:7`).
- Lee solo `legales@` y el canal de chat de Legales, con permiso acotado; lo que llegue a otra casilla se reenvía (`docs/decisiones.md:10`; `README.md:26`; `docs/diagrama/generar_diagrama.py:130-132`).
- Cinco pasos (`intake/README.md:5-11`): normaliza, identifica tipo (NDA / proveedor / revisión de documento), valida campos mínimos del tipo, detecta y fusiona duplicados entre canales, asigna ID y pasa pedido + tipo al Triage.
- Si falta información, pide los datos al solicitante con el mismo ID (`generar_diagrama.py:173`; `README.md:16`).
- Estados que involucran al Intake (`generar_diagrama.py:216-234`): Recibido → En triage («datos OK»); Recibido → Fusionado («mismo pedido, otro canal»); Recibido ↔ Incompleto («faltan datos» / «completa»). Cada transición es un evento de auditoría con quién, cuándo y de → a (`generar_diagrama.py:250`).
- Módulos transversales reciben eventos y nunca el contenido (`generar_diagrama.py:125`); notificaciones llevan ID + estado + link interno (`generar_diagrama.py:163`).
- Métricas que tocan al Intake: % incompletos al ingresar, duplicados detectados vs. trabajo duplicado real, pedidos fuera de `legales@` (`metricas/README.md:8-11`).

| Sin definir | Fuente |
|---|---|
| Campos mínimos de cada tipo (supuesto) | `intake/README.md:24`; `docs/decisiones.md:76` |
| Umbral de detección de duplicados | `docs/decisiones.md:77` |
| Qué pedido sobrevive al fusionar, qué ID queda, cómo se registra | No aparece en ningún documento |
| Formato del «pedido estándar» y del evento de auditoría | No aparece |
| Lectura real del buzón y del canal | Simulada con archivos (`intake/README.md:25`) |
| Permiso acotado con IT | `docs/decisiones.md:33,71,79` |

**Testing patterns:** no hay tests. Plan escrito: ~20 mensajes ficticios con duplicados y faltantes conocidos; medir duplicados detectados y falsos positivos (`intake/README.md:19`), precisión y recall (`generar_diagrama.py:313-314`).

### Node 26 ejecuta TypeScript sin build, con restricciones de sintaxis

| Comando | Resultado |
|---|---|
| `node -v` / `npm -v` / `pnpm -v` | v26.11.1 / 11.20.0 / 11.10.0 |
| `npx --no-install tsc -v` | no instalado |
| `node src/t.ts` con `export type` | rc=0, sin flags |
| `enum`, parameter properties, `namespace` con valores | `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX` |
| `--experimental-transform-types` | `bad option` en 26.11.1 |
| `node --test 'test/**/*.test.ts'` | descubre y corre tests `.ts` |
| `--experimental-test-coverage` | reporte de cobertura por archivo |

Los imports usan extensión explícita (`./x.ts`) e `import type` para tipos. Node no chequea tipos.

### `postal-mime` parsea `.eml` con Node 26 sin dependencias nativas

Prototipo propio (ESM, `node p.ts`) con un `.eml` multipart con un PDF adjunto devolvió `from {address, name}`, `subject`, `messageId`, `inReplyTo`, `references`, `text` y `attachments[{filename, mimeType, content}]`; el SHA-256 del adjunto se calculó con `node:crypto`.

| Librería | Versión | Licencia | Deps | Tipos |
|---|---|---|---|---|
| `postal-mime` | 4.2.1 (2026-11-10) | MIT-0 | 0 | Sí |
| `mailparser` | 3.15.2 (2026-12-02) | MIT | 9 | Sí |

Encadenado según RFC 5322 §3.6.4: `Message-ID` único; `In-Reply-To` = Message-ID del padre; `References` = References del padre + Message-ID del padre. Solo «Re:» está en el RFC; «FW:»/«RV:» son convención de clientes. `filename` de un adjunto es una sugerencia y hay que sanearlo (RFC 2183).

### Cada chat modela el mensaje distinto

| Aspecto | Slack | Google Chat | Teams (Graph) |
|---|---|---|---|
| Autor | `user` | `sender` | `from` |
| Canal | ID de canal | `space` | `channelIdentity` / `chatId` |
| Hilo | `thread_ts` | `thread` | `replyToId` |
| Fecha | `ts` | `createTime` | `createdDateTime` |
| Texto | `text` | `text` | `body` |
| Adjuntos | no confirmado | `attachment[]` | `attachments[]` |

En Teams el `id` es único solo dentro de su chat o hilo. El autor es un ID de usuario de la plataforma, no un email.

### No hay una librería estándar mantenida para casi duplicados

| Librería | Estado |
|---|---|
| `fastest-levenshtein` 1.0.16 | MIT, 0 deps, con tipos, sin releases desde 2022 |
| `string-similarity` 4.0.4 | deprecada |
| `minhash` 0.0.9 | abandonada, sin tipos |
| `talisman` 1.1.6 | mantenida, 6 deps, sin tipos |

Técnicas estándar: normalización, Jaccard sobre shingles, MinHash/LSH, Levenshtein, SHA-256 de adjuntos. No se encontró fuente sobre umbrales o comportamiento con textos cortos en español.

### Campos habituales en formularios públicos de recepción legal

| Tipo | Campos comunes |
|---|---|
| NDA | contraparte, propósito, solicitante, fecha requerida, NDA de la contraparte (adjunto) |
| Proveedor | razón social y contacto, valor, plazo, propósito, nuevo / modificación / renovación |
| Revisión de documento | documento adjunto, tipo de solicitud, solicitante, fecha requerida |

Fuentes: formularios de Texas A&M, MIT, CU Boulder, UAH, New Mexico Tech, Holy Cross, Thomson Reuters, ServiceNow (solo resultados de búsqueda). Ninguno es del caso.

### Acceso acotado a un buzón

- **Microsoft 365:** RBAC for Applications (reemplaza a las application access policies) asigna `Application Mail.Read` con un Management Scope o una Administrative Unit; hay que quitar el `Mail.Read` no acotado en Entra; se verifica con `Test-ServicePrincipalAuthorization`.
- **Google Workspace:** `gmail.readonly` es scope restringido; domain-wide delegation limita el tipo de dato, no a qué usuarios se suplanta; no se encontró restricción por buzón.

## Code References

- `intake/README.md:5-25`
- `docs/decisiones.md:7-15,33,67-81`
- `docs/diagrama/generar_diagrama.py:125-176,216-250,313-317`
- `metricas/README.md:8-11,24`

## Architecture Documentation

Ver `README.md` (tabla de piezas) y `docs/diagrama/legales-circuito.png`.

## Open Questions

- Qué plataforma de chat usa la empresa.
- Proveedor de correo de la empresa (Microsoft 365, Google Workspace u otro).
- Umbrales razonables de similitud para mensajes cortos en español.
