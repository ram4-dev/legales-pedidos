---
date: 2026-12-06
git_commit: 33ea909
branch: agent/issue-21-app-de-pedidos-triage-y-gestor-rutas-col-765z
repository: ram4-dev/legales-pedidos
topic: Hechos del Intake, contrato de la app y tooling para Triage y Gestor
type: research
tags: [intake, hechos, contrato, gestor, tooling]
status: complete
---

# Research · issue 21

## Research Question
Las 7 preguntas de `01-research-questions-triage-gestor.md`.

## Research Methodology
Tres investigadores `rstack:factory-researcher` en paralelo, solo lectura, sin ver el ticket: A (Q1–Q3, Intake y demo), B (Q4, Q7, contrato, specs de #20 y docs), C (Q5–Q6, tests, tooling y persistencia). CodeGraph no está instalado: herramientas normales. Detalle completo con citas en `02a-research-intake.md`, `02b-research-contrato.md` y `02c-research-tooling.md`.

## Summary
- **Hechos del Intake:** `abrirStore(ruta)` (`intake/src/store.ts:117`) devuelve un `Store` que implementa `FuenteHechos<HechoIntake>`; con `:memory:` en tests. Cursor `intake:<rowid>`; `leerDesde(null)` da todo en orden; sin novedades devuelve el mismo cursor; cursor ajeno o adelantado → `cursor_invalido`. Sin modo solo lectura.
- **Secuencia:** un pedido se deriva una sola vez (`derivaciones.pedido_id UNIQUE`); después de derivar pueden seguir llegando `mensaje_asociado` y `solicitante_agregado`. No hay fusión de pedidos.
- **Demo:** 11 pedidos, 9 derivados (P-0001…P-0008, P-0010), P-0009 (`plazo`) y P-0011 (`tipo`) incompletos. Tipos derivados: nda ×5 (P-0001, P-0005, P-0006, P-0007, P-0008), proveedor ×2 (P-0002, P-0004), revision_documento ×2 (P-0003, P-0010).
- **Datos para el Triage:** los hechos solo llevan `tipo`; el contenido de demo no dice nada sobre plantilla aprobada, cambios de la contraparte o revisión especializada. Solo los dos `revision_documento` tienen adjunto. `Store.leerResultado()` expone contenido completo sin restricción.
- **Contrato:** `decidir` resuelve transiciones, errores e idempotencia por `requestId` (por pedido); el `id` `gestor:<n>` del hecho lo pone quien persiste; `asignar_ruta` lo ejecuta el módulo triage sin usuario. #20 dice: `requestId` de `ingresar` = `id` del hecho del Intake (D9); ficha con hechos del Intake hasta derivar y luego con el estado del Gestor (D18); solicitantes = `pedido_creado` + `solicitante_agregado` (D7); repositorio ficticio en memoria con la misma idempotencia (D16).
- **Sin definir en #20:** solicitantes después de derivar, mapeo de `pedido_incompleto`/`datos_completados` a `recibido`/`incompleto`, relación entre el comando `subir_version` (sha256, bytes) y `RepositorioDocumentos.subirVersion` (contenido), y las reglas de ruteo.
- **Tooling:** `node --test` con type stripping, tsconfig idénticos con `erasableSyntaxOnly`, `allowImportingTsExtensions`, `verbatimModuleSyntax`, `include: [src, test]`. `reglas.test.ts` solo restringe `app/src/contrato/`. Importar `intake/src/` desde `app/test` funciona (probado: 40 hechos de la demo, tsc limpio); necesita `intake/node_modules` (`postal-mime`).
- **Persistencia:** el Intake usa SQLite con `BEGIN IMMEDIATE`, unicidad por clave y cursores en la misma transacción. `decisiones.md` deja base de datos y despliegue fuera de la v1.

## Detailed Findings
Ver 02a (Q1–Q3), 02b (Q4, Q7) y 02c (Q5–Q6).

## Open Questions
- Qué datos del pedido indican cada criterio del Triage (no hay ninguno en hechos ni en la demo).
- Las cuatro brechas de #20 listadas arriba.
