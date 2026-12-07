---
date: 2026-12-07
git_commit: b6bdacf797b50c82a254dd8846d2a2383d646bf5
branch: agent/issue-24-front-y-servidor-local-flujo-de-punta-a-q65e
repository: ram4-dev/legales-pedidos
topic: Estado actual de los módulos que un servidor local y un front tendrían que conectar
type: research
tags: [intake, gestor, triage, api-permisos, notificaciones, auditoria, metricas, tooling, ui]
status: complete
---

# Research · estado actual para conectar los módulos

## Research Question
Las ocho preguntas de `01-research-questions-front-servidor-local.md` (A contrato/Gestor/Triage, B Intake, C permisos y transversales, D tooling/UI y README).

## Research Methodology
Cuatro `rstack:factory-researcher` en paralelo, uno por sección, con lectura de código y ejecución de tests y CLIs locales (sin servicios externos). CodeGraph no está instalado en la máquina: se usaron herramientas de filesystem. El detalle con firmas exactas está en:
- `02a-research-contrato-gestor.md` (A)
- `02b-research-intake.md` (B)
- `02c-research-permisos-transversales.md` (C)
- `02d-research-tooling-ui.md` (D)

Este archivo es la síntesis.

## Summary
- El **contrato** (`app/src/contrato/index.ts`) trae tipos, reglas puras y datos ficticios sin I/O: 10 usuarios (`laura`, `ana`, `sofia`, `martin`, `diego` solicitantes; `carla`, `pablo` plantilla, `julia` redacción, `tomas` revisión especializada; `beto` empleado), permisos (`QUE_VE`, `rolSobre`, `camposVisibles`), hechos sin contenido, comandos del Gestor y `decidir` (función pura con transiciones, roles e idempotencia, testeada). Ver 02a §1.
- **Triage** es una tabla (`rutaPara`, `comandosDeTriage`: un `derivado_a_triage` da `ingresar` + `asignar_ruta`). **Gestor y repositorio de documentos son mocks sin estado** por decisión del dueño en #21 (`issue-21-triage-gestor/08-mocks.md:9`, `03-design-discussion…:156`): `ejecutar` siempre devuelve `aplicado` sin validar, `cola` y `ficha` devuelven datos fijos (`FICHAS` P-0001…P-0008, colas fijas que no coinciden con esas fichas), `leerDesde` devuelve siempre los 4 hechos de ejemplo, `subirVersion` no guarda. `decidir` existe pero el mock no la usa. Ver 02a §2.
- El **Intake** tiene estado real: `abrirStore(':memory:')` + `store.procesarNuevos({ mensajes })` con `MensajeEntrante` armados en memoria; detecta faltantes por tipo, genera `Aviso` (solo como dato), asocia por hilo / ID en asunto / similitud (fusión ≥ 0,5), y expone `leerResultado()` y `leerDesde(cursor)` (`HechoIntake` sin contenido). No llama a Triage ni al Gestor. Los lectores `leerCorreo`/`leerChat` convierten `.eml`/JSON de la bandeja de demo (12 correos, 8 chats, `directorio.json`). Ver 02b.
- La **API de permisos** es `node:http` en `127.0.0.1:8022`, una ruta `GET /pedidos/{id}/estado`, identidad por `X-User`, 200 `{id,estado,responsable,falta}` o el mismo 404 `{"error":"no encontrado"}` para ajeno/inexistente/sin header. `escuchar(deps, puerto)` y `consultarEstado(id, xUser, deps)` reciben una `LecturaEstado` inyectable, pero `main.ts` la alimenta con `FICHAS` fijas. `RegistroAccesos` emite `HechoPermisos` solo dentro del proceso. Sin CORS. Ver 02c P5.
- **Notificaciones, auditoría y métricas** son librerías (`crearNotificaciones`, `crearAuditoria`, `crearMetricas`) sobre `Fuentes` (`leerDesde` por origen), sin HTTP; hoy solo se usan en tests con hechos de ejemplo. Ver 02c P6.
- **Tooling:** Node instalado 24.23.0 (los paquetes piden ≥26, los tests pasan igual), TypeScript 7.0.2, type stripping (`erasableSyntaxOnly`, `allowImportingTsExtensions`), `node --test`. No hay `front/`, bundler, framework de UI, guía de diseño ni `package.json` raíz. Playwright no está en el repo; el caché de la máquina tiene chromium revisión 1248 = `@playwright/test` 1.64.1. Ver 02d.

## Detailed Findings

### Nada cablea hoy los módulos en un proceso
| Pieza | Estado entre llamadas | Lectura de hechos | Expuesto por |
|---|---|---|---|
| Intake `Store` | Sí (SQLite, `:memory:` posible) | `leerDesde` `intake:<n>` | librería + CLI `npm start` |
| Triage | No aplica (tabla) | — | librería |
| Gestor `crearGestor` | No (mock) | `leerDesde` fijo (`gestor:1..4`) | librería |
| Repositorio `crearRepositorioMock` | No (mock) | — | librería |
| API de permisos | Fichas fijas; registro en memoria | `RegistroAccesos.leerDesde` `permisos:<n>` | HTTP `127.0.0.1:8022` |
| Notificaciones / Auditoría / Métricas | Sí (en memoria, por `sincronizar`) | consumen `Fuentes` | librería |

Solo los tests unen piezas: `app/test/triage/demo.e2e.test.ts` (Intake real + `comandosDeTriage`) y `app/test/modulos/e2e.test.ts` (transversales sobre `HECHOS_EJEMPLO`).

### Flujo observado de un pedido incompleto en el Intake
`chat:a1` "Necesito un NDA" → `pedido_creado`, `pedido_incompleto{faltan:[contraparte,proposito]}`, `Aviso` con texto «Pedido P-0001: faltan datos (…). Responda en este mismo hilo…». `chat:a2` con `hiloOrigen:['chat:a1']` → `mensaje_asociado{motivo:'hilo'}`, `datos_completados`, `derivado_a_triage{tipo:'nda'}`, estado `recibido`. Ver 02b «Responder en el hilo».

### Tabla «Qué ve cada uno» (`docs/decisiones.md:17-24`) = `QUE_VE`
Solicitante: estado, responsable, falta. Otro empleado: nada (404). Legales que tomó P: todo, incluido contenido y adjuntos. Otra persona de Legales (supuesto): estado, responsable, falta. `decisiones.md` también dice: autorización solo en el servidor; notificaciones, logs y auditoría sin contenido; login real, base de datos y despliegue fuera de la v1; endpoints de escritura en la API de permisos fuera de la v1.

### README raíz
`README.md:7` dice «El código de las piezas todavía no está». La tabla de piezas marca Intake «pendiente», Triage/Gestor «Mock sin estado», API de permisos «hecha», transversales «Hecho en la app, en memoria»; la estructura lista `front/ … (#24, pendiente)`. No explica cómo correr nada salvo el visor del diagrama. Hay tests que leen READMEs (`app/test/gestor/docs.test.ts`, `api-permisos/test/docs.test.ts`).

### Testing patterns
`node --test 'test/**/*.test.ts'` + `node:assert/strict` en los tres paquetes; HTTP real con `escuchar(deps, 0)` en `api-permisos/test/http.e2e.test.ts`; helpers `intake/test/ayudas.ts` (`mensaje()`), `app/test/ayudas/{fuente,escena}.ts`, `api-permisos/test/ayudas.ts`. Tests de privacidad verifican claves exactas sin `CLAVES_CONTENIDO`. Resultados: intake 315/315, app 172/172, api-permisos 39/39.

## Code References
- `app/src/contrato/gestor.ts:74` `decidir`; `:174` `interface Gestor`
- `app/src/contrato/permisos.ts:15-37` `QUE_VE`, `rolSobre`, `camposVisibles`
- `app/src/contrato/ficticios.ts:8-41` usuarios y `FICHAS`
- `app/src/gestor/gestor.ts:44-64`, `app/src/gestor/documentos.ts:10-28` (mocks)
- `app/src/triage/triage.ts:1-27`
- `intake/src/store.ts:49,117,133,173`; `intake/src/tipos.ts:187-196,230`; `intake/src/lectores/{correo,chat}.ts`; `intake/src/bandeja.ts:97`
- `api-permisos/src/{http,consulta,registro,lectura-memoria,main}.ts`
- `app/src/{lectura,notificaciones,auditoria,metricas}/index.ts`

## Architecture Documentation
```mermaid
flowchart LR
  M[MensajeEntrante] --> I[Intake Store]
  I -- HechoIntake --> T[Triage comandosDeTriage]
  T -. ComandoGestor .-> G[Gestor mock sin estado]
  G -. LecturaEstado .-> P[API permisos]
  F[FICHAS fijas] --> P
  I & G & P -- leerDesde --> X[Notificaciones / Auditoría / Métricas]
```
Las flechas punteadas existen como tipos pero ningún proceso las une; la API real lee `FICHAS`.

## Open Questions
- El Gestor y el repositorio no guardan estado: ningún componente actual conserva el resultado de `tomar`, `subir_version` o `completar` entre llamadas.
- No hay endpoints para notificaciones, auditoría, métricas ni para leer el registro de accesos de la API.
- La tabla «Qué ve cada uno» cubre campos de un pedido; no dice quién ve la bandeja de notificaciones, la auditoría o las métricas.
- `Store` no expone buscar un pedido por ID (solo `leerResultado().pedidos`).
- Playwright 1.64.1 no se probó instalado en este repo.
