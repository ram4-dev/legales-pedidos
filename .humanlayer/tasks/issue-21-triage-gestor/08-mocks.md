---
task: issue-21-triage-gestor
type: spec
reemplaza: 04, 05 y 06 donde contradigan
---

# Spec · Triage y Gestor como mocks sin estado

Decisión del dueño (03, Q1): Triage y Gestor no tienen lógica real. Cada función devuelve un resultado armado **solo con su input** o con datos ficticios fijos. Nada guarda estado entre llamadas.

## Qué queda
- **`app/src/triage/triage.ts`**: sin cambios (`CRITERIOS_POR_TIPO`, `rutaPara`, `comandosDeTriage`). Ya es una consulta a una tabla a partir del input.
- **`app/src/gestor/gestor.ts`**: `crearGestor(o?: { ahora?: () => string }): Gestor & LecturaEstado`, sin estado, sin `decidir`, sin cola de promesas.
  - `ejecutar(c)` siempre devuelve `{ clase: 'aplicado', pedido, hecho }`. El pedido sale de una tabla fija por tipo de comando: `ingresar` da `en_triage`; `asignar_ruta` da `ESTADO_DE[c.ruta]` con responsable `null`; `tomar`, `pedir_datos` y `subir_version` dan `en_plantilla` con responsable `c.por` (`falta` = `c.faltan` en `pedir_datos`); `escalar` da `en_revision_especializada` con responsable `null`; `marcar_listo` da `listo_para_entrega` con ruta `plantilla`; `completar` da `completado`. `tipo` es `c.tipoPedido` en `ingresar` y `nda` en el resto. `aplicados` es `[{ requestId: c.requestId, huella: huellaDe(c) }]`. El hecho es un `DatosHechoGestor` con la acción que corresponde al comando, `de: null`, `a` igual al estado del pedido y actor `{ clase: 'modulo', modulo: 'triage' }` en `asignar_ruta` o `{ clase: 'usuario', id: c.por }` en los demás (`gestor` en `ingresar`). `en` es `ahora()`, por defecto un ISO fijo.
  - `cola(ruta)` devuelve una lista fija de `PedidoGestor` ficticios por ruta, sin responsable: plantilla P-0001, P-0005, P-0006, P-0007, P-0008; redacción P-0002, P-0004; revisión especializada P-0003, P-0010 (las colas de la demo).
  - `ficha(id)` devuelve la ficha de `FICHAS` (contrato) con ese `id`, o `undefined` si no existe (404).
  - `leerDesde(desde)` devuelve `{ clase: 'ok', hechos: <los HechoGestor de HECHOS_EJEMPLO>, cursor: <id del último> }` con `null`, y `{ clase: 'ok', hechos: [], cursor: desde }` con cualquier otro cursor.
- **`app/src/gestor/documentos.ts`**: `crearRepositorioMock(ahora?)` implementa `RepositorioDocumentos` sin guardar. `subirVersion(p)` da `contenido_vacio` si `p.contenido` está vacío; si no, `subida` con la versión 1 armada con el input (`sha256` con `node:crypto`, `bytes = contenido.length`, `link = linkInterno(pedidoId, 1)`). `vigente(id)` da esa versión 1 con un contenido ficticio fijo, `historial(id)` da `[vigente]` y `contenido(id, 1)` da los bytes ficticios fijos (`undefined` con otra versión).

## Qué se borra
- `app/src/gestor/ficha.ts` y su test. Del Gestor: `sincronizar`, `subirDocumento`, `documentos`, cursor del Intake, `versionesRegistradas` y la cola de promesas.
- El error `sin_documento` del contrato (`app/src/contrato/gestor.ts`) y su test en `app/test/contrato/tipos.test.ts`. El contrato queda igual que en `main`.
- Los tests de lógica que ya no aplican (CA-T4…T25, T27, T28 de 05 §8).

## Tests que quedan (`cd app && npm run typecheck && npm test`)
- `test/triage/triage.test.ts`: sin cambios.
- `test/triage/demo.e2e.test.ts` (reemplaza a `test/gestor/demo.e2e.test.ts`): corre el Intake real sobre la bandeja de demo (importa `intake/src` solo desde el test) y aplica `comandosDeTriage` a sus hechos. Los 9 derivados reciben la ruta de la tabla (plantilla P-0001, P-0005, P-0006, P-0007, P-0008; redacción P-0002, P-0004; revisión P-0003, P-0010), y P-0009 y P-0011 no generan comandos.
- `test/gestor/gestor.test.ts`: un test por función que muestra que la salida refleja el input (tabla de comandos → estado; colas fijas; ficha existente e inexistente; `leerDesde` con `null` y con otro cursor; repositorio con contenido y vacío).
- `test/gestor/privacidad.test.ts`: los hechos de `ejecutar` y `leerDesde` tienen exactamente las claves de su acción y ninguna de `CLAVES_CONTENIDO`.
- `test/gestor/reglas.test.ts`: las mismas reglas de import (ajustá la cantidad mínima de archivos), sin `intake/`, sin `console.` y solo correos `@empresa.test`.
- `test/gestor/docs.test.ts`: las cadenas actualizadas a la nueva documentación.

## Docs
- `app/README.md`: las secciones `## Triage` y `## Gestor` dicen que son **mocks sin estado** que responden con el input o con datos ficticios fijos, y que la lógica real (estado, validaciones, idempotencia) queda pendiente.
- `README.md` raíz: en las filas de Triage y Gestor, «Mock sin estado en app/src/…» en lugar de «Construido».
