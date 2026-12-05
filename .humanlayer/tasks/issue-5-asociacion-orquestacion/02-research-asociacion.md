---
date: 2026-12-05
git_commit: ad9411f3c29ecbd06bec9968d98e823582fe1261
branch: agent/issue-5-intake-asociacion-y-orquestacion-duplica-9y5v
repository: ram4-dev/legales-pedidos
topic: Estado actual de tipos, funciones de texto, lectores y evaluación del Intake
type: research
tags: [intake, tipos, normalizar, similitud]
status: complete
---

# Research: estado actual para asociación y orquestación

## Research Question
Preguntas 1–7 de [01-research-questions-asociacion.md](01-research-questions-asociacion.md).

## Research Methodology
Dos `rstack:factory-researcher` en paralelo: (A) tipos, lectores, evaluación, patrones de test, existencia de módulos (P1, P4–P7); (B) funciones de texto y medición de Jaccard con un script descartable (P2–P3, detalle completo en [02b-research-texto.md](02b-research-texto.md)). Rutas relativas a `intake/`.

## Summary
- `src/tipos.ts:1-102` es idéntico a §4 de la spec técnica (verificado con `diff`). Ya existen `VistaPedido`, `Asociacion`, `DetalleEvento` (con `cuerpo?/asunto?/adjuntos?: never`), `ResultadoIntake`.
- No existen `src/similitud.ts`, `src/asociar.ts`, `src/intake.ts`, `src/cli.ts` ni `fixtures/`. Solo hay referencias en comentarios de `tipos.ts:68,71` y en `package.json:8` (`start` → `src/cli.ts`, de T12).
- `normalizar.ts` ya ofrece `textoDe`, `palabras`, `mismaContraparte`; no hay `jaccard`.
- La bandeja entrega primero correos y después chats, en orden alfabético de archivo, no cronológico (`bandeja.ts:85,97-132`).
- `evaluar.ts` lee `pedidos`, `fusiones` (solo `motivo==='duplicado'`), `posiblesDuplicados` (`candidato` = id de pedido) y el primer `pedido_incompleto` de cada pedido.

## Detailed Findings

### Los tipos del contrato ya están y no divergen de la spec (P1)
- `Pedido` (`tipos.ts:23-32`): `id, tipo, solicitantes: string[], estado, campos, faltantes: NombreCampo[], mensajes: string[]` (idOrigen, `[0]` es el origen), `adjuntos` (sin repetir sha256). Sin opcionales ni `readonly`.
- Salidas (`tipos.ts:34-37,59-66`): `Fusion {pedidoId, idOrigen, motivo, confianza}`, `PosibleDuplicado {pedidoId, candidato, idOrigen, confianza}`, `Derivacion {pedidoId, tipo: TipoConocido, en}`, `Aviso {pedidoId, para, canal, faltantes, texto, en}`, `ResultadoIntake {pedidos, fusiones, posiblesDuplicados, derivaciones, avisos, eventos}`.
- `AccionAuditoria` (`39-41`): `pedido_creado | mensaje_asociado | solicitante_agregado | pedido_incompleto | datos_completados | derivado_a_triage | posible_duplicado`.
- `DetalleEvento` (`44-49`): todos opcionales `idOrigen, canal, motivo, confianza, campos, solicitante, candidato, tipo`; `cuerpo?/asunto?/adjuntos?: never`. `EventoAuditoria {en, actor: 'intake', pedidoId, accion, detalle}` (`50`).
- `VistaPedido` (`69-73`): `id, tipo, solicitantes: readonly string[], contraparte?, mensajes: readonly MensajeEntrante[], hashes: ReadonlySet<string>`.
- `Asociacion` (`74-76`): `{clase:'existente'; pedidoId; motivo; confianza} | {clase:'nuevo'; posibleDuplicado?: {candidato; confianza}}`.
- `MensajeEntrante` (`12-21`): `canal, idOrigen, hiloOrigen: string[], remitente, recibidoEn, asunto?, cuerpo, adjuntos: Adjunto[]`; `Adjunto = {nombre, tipoMime, sha256, bytes}`.

### Funciones de texto (P2) — ver 02b
- `textoDe(m)` = asunto + `\n` + cuerpo limpio (`normalizar.ts:47-49`). `palabras` descarta < 3 caracteres y stopwords (`39-45`). `mismaContraparte` es inclusión de tokens sin sufijos societarios (`51-67`).
- `clasificar` da `desconocido` con puntaje 0 o empate (`clasificar.ts:17-32`). `extraerCampos` etiqueta > patrón; la contraparte conserva el sufijo (`extraer.ts:98-114`). `camposFaltantes(tipo, campos, cantidadAdjuntos)` (`validar.ts:11-24`).

### Jaccard medido sobre textos reconstruidos de la tabla de demo (P3)
| Par | Jaccard | misma contraparte |
|---|---|---|
| 1-2 | 0,667 | sí |
| 3-4 | 0,700 | sí |
| 5-6 | 0,500 | sí |
| 13 vs 1 | 0,300 | sí |
| 14 vs 1 | 0,556 | no |
| 15 vs 1 | 0,143 | sí (tipos distintos: proveedor vs nda) |
| 18 vs 3 | 1,000 | sí |
No hay `fixtures/bandeja-demo`; los textos salen de la tabla (`04-spec-funcional-intake.md:188-215`) y parte se reconstruyó del resumen. Salida cruda en 02b.

### Cómo llegan los mensajes (P4)
- Correo (`lectores/correo.ts`): `idOrigen` = Message-ID sin `<>` (o `eml:<archivo>`); `hiloOrigen` = In-Reply-To + References sin `<>`, deduplicado; `remitente` en minúsculas; `recibidoEn` ISO UTC; `asunto` solo si no vacío.
- Chat (`lectores/chat.ts`): `idOrigen = 'chat:'+id`; `hiloOrigen = []` o `['chat:'+hilo]`; remitente desde `directorio.json`; sin asunto.
- Orden: correos y luego chats, alfabético (`bandeja.ts:85,97-132`).

### Cómo se evalúa el resultado (P5)
- `evaluar(r, errores, e)` (`evaluar.ts:64`). Indexa pedidos por `id` y por origen `mensajes[0]` (`11-13,67-71`). Compara `tipo`, `estado`, `solicitantes` (en orden) y `faltantes` (como conjunto) (`44-62`).
- Duplicados: solo `fusiones` con `motivo==='duplicado'`, clave `(idOrigen, origen del pedido)` (`75-79`). `posiblesDuplicados.candidato` se resuelve como id de pedido (`88-90`). Faltantes al ingresar = `detalle.campos` del primer `pedido_incompleto` (`95-98`).

### Testing patterns (P6)
- `node:test` (`test(...)` plano, sin `describe`) y `node:assert/strict`; nombres en español; E2E con prefijo `CA-n:`. Comando `node --test 'test/**/*.test.ts'`.
- `mensaje(parcial)` (`test/ayudas.ts:3-18`): `idOrigen = msg-N@empresa.test` incremental; defaults `canal:'correo'`, `hiloOrigen:[]`, `remitente:'laura.gomez@empresa.test'`, `recibidoEn:'2026-11-16T13:00:00.000Z'`, `cuerpo:''`, `adjuntos:[]`; claves `undefined` no pisan.
- Fixtures por funciones locales con parcial (`test/evaluar.test.ts:6-28`).
- `tsconfig.json`: `strict`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `allowImportingTsExtensions`, `noUncheckedIndexedAccess`. Sin `enum`/parameter properties; imports `.ts`; `import type` para tipos (§2.4).

## Code References
- `intake/src/tipos.ts:1-102`, `intake/src/normalizar.ts:20-67`, `intake/src/clasificar.ts:17-32`, `intake/src/extraer.ts:98-114`, `intake/src/validar.ts:4-24`, `intake/src/bandeja.ts:85-132`, `intake/src/evaluar.ts:11-98`, `intake/test/ayudas.ts:3-18`, `intake/package.json:6-8`.

## Architecture Documentation
`bandeja.ts` → `MensajeEntrante[]` → (falta) `procesarBandeja` → `ResultadoIntake` → `evaluar.ts`. Las funciones de texto son puras y sin estado.

## Open Questions
- Los textos exactos de la bandeja de demo no existen todavía (T13); los valores de Jaccard dependen de la redacción.
