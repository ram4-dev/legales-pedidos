# Research A · Hechos del Intake y bandeja de demo (Q1–Q3)

Transcripción del informe del investigador (no podía escribir archivos). Sin recomendaciones.

## Q1 · Fuente de hechos
- `export function abrirStore(ruta: string): Store` (`intake/src/store.ts:117`). `Store` implementa `FuenteHechos<HechoIntake>` (`:176`) y solo se exporta como tipo (`:252`); no hay constructor público.
- Ruta: argumento o `INTAKE_BASE` (`resolverRutaBase`, `:99-106`); `:memory:` solo en tests. Rechaza rutas dentro del repo (`RutaBaseInvalida`, `:134`); crea el archivo con modo 0600 (`:138`).
- Sin modo solo lectura: `abrirBase` (`:145-174`) abre `DatabaseSync` lectura/escritura, crea esquema si es nueva, `BaseIncompatible` si es de otra versión.
- Hechos en tabla SQLite `eventos`; cursor `intake:<orden>` con `orden` = rowid (`base.ts:215`, `:262-265`).
- `leerDesde` (`store.ts:241-246`): `null` → todos en orden ascendente; mal formado / otro origen / `intake:0` / posterior al último → `cursor_invalido`; sin novedades → `{ok, hechos:[], cursor: desde}`; base vacía + `null` → cursor `null`; fila ilegible → rechaza con `BaseIncompatible` (`hechos.ts:28-67`). Tests: `intake/test/hechos.e2e.test.ts:11-43`.

## Q2 · Secuencia por pedido
- Orden de mensajes por `recibidoEn` e `idOrigen` (`intake.ts:146`). Al crear: `pedido_creado`, `posible_duplicado` si corresponde, luego `pedido_incompleto` o `derivado_a_triage` (`:86-92`).
- Al asociar: `mensaje_asociado`, `solicitante_agregado` si es nuevo, `datos_completados`, luego `derivado_a_triage` si ya no faltan o `pedido_incompleto` si cambió la lista (`:100-134`).
- Un pedido se deriva una sola vez: `derivaciones.pedido_id UNIQUE` (`intake.ts:68`, `base.ts:213`). No vuelve a incompleto después de derivarse (deducido del código, sin test).
- Hechos posteriores a la derivación (`mensaje_asociado`, `solicitante_agregado`) siguen apareciendo para el mismo pedido.
- No hay fusión de pedidos: duplicado con confianza alta se asocia (`motivo: duplicado`, `asociar.ts:33`); intermedia crea pedido nuevo con `posible_duplicado` (`:36`).

## Q3 · Demo (`cd intake && npm start`)
19 mensajes, base en memoria (`intake.ts:168`), 11 pedidos: 9 derivados, 2 incompletos, 1 error de lectura (`chat/c08.json`).

| id | tipo | canal | solicitantes | final | faltan | hechos |
|---|---|---|---|---|---|---|
| P-0001 | nda | correo | laura | derivado | - | creado, derivado, asociado(chat) |
| P-0002 | proveedor | correo | martin, sofia | derivado | - | creado, derivado, asociado, solicitante_agregado, asociado |
| P-0003 | revision_documento | correo | diego | derivado | - | creado, derivado, asociado |
| P-0004 | proveedor | correo | ana | derivado | - | creado, incompleto, asociado, completados, derivado |
| P-0005 | nda | chat | martin | derivado | - | creado, incompleto, asociado, completados, derivado |
| P-0006 | nda | chat | laura | derivado | - | creado, incompleto, asociado, completados, derivado |
| P-0007 | nda | correo | diego | derivado | - | creado, posible_duplicado(P-0001), derivado |
| P-0008 | nda | correo | sofia | derivado | - | creado, derivado |
| P-0009 | proveedor | chat | martin | incompleto | plazo | creado, incompleto |
| P-0010 | revision_documento | correo | laura | derivado | - | creado, incompleto, asociado, completados, derivado |
| P-0011 | desconocido | correo | ana | incompleto | tipo | creado, incompleto |

- Contenido vs. criterios del Triage: no hay nada sobre plantilla aprobada, cambios de la contraparte ni revisión especializada (`grep` en `fixtures/` y `src/` vacío). Datos del pedido: `tipo`, `campos` (contraparte, propósito, objeto_servicio, plazo), mensajes y adjuntos. Solo P-0003 y P-0010 (los `revision_documento`) tienen adjunto.
- Accesible desde fuera: `leerDesde` da solo hechos sin contenido (`hechos.ts:25-27`). `Store` además expone `leerResultado()` (pedidos con campos, adjuntos, eventos y avisos con texto, `base.ts:250`), `leerErroresLectura()`, `leerCursor()`, `procesarNuevos()`, `cerrar()` (`store.ts:185-249`), sin restricción. Los textos quedan en la tabla `mensajes` sin método que los lea.
- Script de reproducción de la demo: fuera del repo (scratchpad del coordinador).

## Open Questions
- No hay test que pruebe que un pedido derivado no vuelve a incompleto.
