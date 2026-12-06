---
date: 2026-12-06
git_commit: d323349a611f735ec7846202424e642a834a75d2
branch: agent/issue-23-app-de-pedidos-notificaciones-auditoria-7i9z
repository: ram4-dev/legales-pedidos
topic: estado actual de hechos, avisos, tests y docs
type: research
tags: [contrato, hechos, intake, metricas]
status: complete
---
# Research: estado actual (solo descriptivo)

## Research Question
Ver `01-research-questions-notificaciones-auditoria-metricas.md`.

## Research Methodology
2 investigadores (`rstack:factory-researcher`): contrato+tests+Gestor (preguntas 1-5, 8, 10) e Intake+docs (6, 7, 9, 10). Lectura directa; no hay `.codegraph/`.

## Summary
`app/` solo tiene `src/contrato/` y `test/contrato/`; no existen `src/notificaciones|auditoria|metricas`. El contrato define tres tipos de hecho sin contenido y la interfaz `FuenteHechos<H>`.

## Detailed Findings

### Hechos (`app/src/contrato/hechos.ts`)
- `Cursor = "<origen>:<n>"` (n entero seguro ≥1), origen ∈ `intake|gestor|permisos`; `cursor()` lanza RangeError, `numeroDeCursor(origen,c)` devuelve número o `undefined` (`hechos.ts:4-22`). El `id` de cada hecho es su cursor.
- `FuenteHechos<H>.leerDesde(desde: Cursor|null)` → `{clase:'ok', hechos, cursor}` o `{clase:'cursor_invalido'}` (mal formado, de otro origen o posterior al último). Sin novedades devuelve el cursor recibido. Con `null` no está especificado en el contrato; en el Intake `null` lee desde 0 (`intake/src/store.ts:173-178`).
- `HechoIntake` (`id, origen:'intake', en, pedidoId, accion` + por acción): `pedido_creado{canal,tipo,solicitante}`, `mensaje_asociado{canal,motivo,confianza}`, `solicitante_agregado{solicitante,motivo,confianza}`, `pedido_incompleto{faltan}`, `datos_completados{motivo,completados}`, `derivado_a_triage{tipo}`, `posible_duplicado{candidato,confianza}`. `motivo` ∈ `hilo|id_en_asunto|duplicado`.
- `HechoGestor` (`id, origen:'gestor', en, pedidoId, requestId, actor, de|null, a` + cambio): `ingresado{tipo}`, `ruta_asignada{ruta}`, `tomado`, `escalado`, `datos_pedidos{faltan}`, `version_subida`, `listo`, `completado`. `actor` = `{clase:'usuario',id}` o `{clase:'modulo',modulo:'gestor'|'triage'}`. **No lleva solicitante ni ruta salvo en `ruta_asignada`**; `completado`/`tomado` no llevan ruta (se deduce del estado `a`, `ESTADO_DE`/`RUTA_DE` en `vocabulario.ts:18-34`).
- `HechoPermisos` (`id, origen:'permisos', en, pedidoId, usuario|null, accion: acceso_permitido|acceso_denegado`); sin `requestId`.
- Sin contenido: `SinContenido` prohíbe con `never` `asunto,cuerpo,campos,adjuntos,texto,idOrigen`; `CLAVES_CONTENIDO` los lista; `CLAVES_HECHO_INTAKE` da claves exactas por acción (`hechos.ts:29-58`).
- `en` es string ISO. Solo el Gestor tiene `requestId`; el del hecho `ingresado` de ejemplo es `intake:5` (convención).

### Gestor (`app/src/contrato/gestor.ts`)
- Estados: `en_triage, en_plantilla, en_redaccion, en_revision_especializada, listo_para_entrega, completado`. `decidir` pura; `requestId` repetido con misma huella → `sin_cambio` (no emite hecho). `escalar` solo desde `en_plantilla` (a `en_revision_especializada`, sin responsable). `tomar` mantiene `de = a`. `completar` solo desde `listo_para_entrega` (por el responsable).
- `Gestor extends FuenteHechos<HechoGestor>` (`gestor.ts:174`), lo implementa #21 (no existe aún).

### Quién es el solicitante
Solo en hechos del Intake (`pedido_creado.solicitante`, `solicitante_agregado.solicitante`, emails) y en `FichaEstado.solicitantes` (`permisos.ts`). Nexo con los hechos del Gestor: `pedidoId`.

### Datos ficticios (`ficticios.ts`)
- `HECHOS_EJEMPLO` (11 hechos, todos P-0004, 2026-12-01 09:00→09:10, un minuto de a uno): intake:1 pedido_creado(correo, nda, laura.gomez), intake:2 pedido_incompleto(contraparte), intake:3 solicitante_agregado(sofia), intake:4 datos_completados, intake:5 derivado_a_triage; gestor:1 ingresado, :2 ruta_asignada(plantilla), :3 tomado(carla), :4 version_subida(carla); permisos:1 acceso_permitido(laura), :2 acceso_denegado(beto). **No hay** `escalado`, `listo`, `completado`, `mensaje_asociado`, `posible_duplicado`, ni otros pedidos.
- `USUARIOS` (10, `@empresa.test`), `usuarioPorId`, `contextoFicticio(ahora)`, `FICHAS` (P-0001..P-0008, una por estado).

### Avisos del Intake
- `Aviso{pedidoId,para,canal,faltantes,texto,en}` (`intake/src/tipos.ts:34`); se guarda en tabla `avisos` y **no** se expone como hecho (`hechos.ts:43-67` mapea solo 7 acciones). Se genera solo en `marcarIncompleto` (`intake.ts:58-65`), junto con un evento `pedido_incompleto`: 1 evento y un aviso por solicitante. Se relacionan por `pedidoId`, mismo `en` y `faltantes == faltan`. Id de pedido: `P-NNNN` (`/^P-\d{4,}$/`, `intake/src/hechos.ts:12`). `texto` contiene el ID y los faltantes (no contenido del contrato).
- El Intake emite `pedido_incompleto` de nuevo si la lista de faltantes cambia (`intake.ts:133-134`).

### Tests y convenciones
- Node ≥26 corre `.ts` directo; `node --test 'test/**/*.test.ts'`, `node:test` + `node:assert/strict`; tests nombrados `CA-Cnn: ...`; imports relativos con `.ts`, `import type` aparte (`verbatimModuleSyntax`, `erasableSyntaxOnly`: sin enum/namespace). Sin dependencias en runtime. tsconfig idéntico al de `intake` (verificado en `paquete.test.ts`).
- `reglas.test.ts` vigila `src/contrato/*.ts` (imports solo `./x.ts`, sin any/TODO/enum/namespace/boolean por regex), no los módulos nuevos. `docs.test.ts` exige que `README.md` raíz mencione `src/notificaciones/`, `src/auditoria/`, `src/metricas/`.
- Mensajes trampa: patrón en `intake/test/hechos.test.ts:146-173` (marcas `TRAMPA_*` en asunto, cuerpo, contraparte, adjunto; se verifica que el JSON de salida no las contenga y que no haya `CLAVES_CONTENIDO`). No hay equivalente en `app/test`.
- `ficticios.test.ts:50-65` verifica cursores contiguos, `en` creciente por origen, sin contenido y cadena de `de`/`a`.

### Docs
- `metricas/README.md` (25 líneas): Capacidad (completados por persona por semana; ciclo y cola por ruta mediana/p90; % resueltos por plantilla; % incompletos al ingresar; duplicados detectados vs trabajo duplicado real; consultas «¿en qué quedó?»; pedidos fuera de `legales@`), Calidad (% escalamientos; retrabajo; muestreo; desvíos de plantillas; incidentes de acceso indebido; % accesos denegados correctamente en tests), Pendiente (definir cómo se calcula cada uno; línea de base).
- `docs/decisiones.md:15`: «Notificaciones, logs y auditoría nunca llevan contenido del contrato. Solo ID, estado, quién, qué acción y cuándo»; control «Auditoría de solo agregar» y «Logs y notificaciones sin contenido» figuran Pendiente (`:67,:70`). `README.md:31,47,76` marcan los módulos como pendientes (#23).
- `docs/diagrama/generar_diagrama.py:125-165,209-212`: módulos transversales reciben eventos, notifican al solicitante «ID + estado + link interno».

### Señales disponibles vs ausentes (para métricas)
Hay: ingreso (`pedido_creado`/`ingresado`), `ruta_asignada` (ruta), `tomado` (actor), `completado` (actor), `escalado`, `pedido_incompleto`, `posible_duplicado`, `acceso_denegado`. Ausentes: consultas «¿en qué quedó?»; pedidos fuera de `legales@` (Canal solo `correo|chat`); retrabajo/versiones devueltas (`version_subida` sin número, no hay «devuelta»); muestreo y desvíos de plantillas; incidentes de acceso indebido; «trabajo duplicado real»; «resuelto por plantilla» no es evento (se deduce de ruta+no escalado+completado); % de accesos denegados correctamente es resultado de tests.

## Code References
`app/src/contrato/{hechos,gestor,vocabulario,ficticios,permisos}.ts`, `app/test/contrato/*.test.ts`, `intake/src/{tipos,intake,hechos,store}.ts`, `intake/test/hechos.test.ts`, `metricas/README.md`, `docs/decisiones.md`.

## Open Questions
- `leerDesde(null)` no está definido en el contrato (el Intake lo trata como «desde el inicio»).
- Cómo mapear el email del solicitante a un destinatario de notificación no está definido (la bandeja es ficticia).
