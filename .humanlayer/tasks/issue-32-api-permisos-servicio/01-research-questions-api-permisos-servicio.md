---
type: research-questions
task: issue-32-api-permisos-servicio
---

# Research questions

1. ¿Cómo está armado hoy `api-permisos/`? Qué hace cada archivo de `src/` (`consulta.ts`, `http.ts`, `registro.ts`, `main.ts`, `lectura-memoria.ts`), cuál es la forma exacta de `Dependencias`, `crearManejador`, la respuesta 404 (status, cuerpo, headers) y cómo se manejan hoy los errores o excepciones de las lecturas. Qué escribe en stderr/stdout y con qué textos.
2. ¿Qué tipos e interfaces define `app/src/contrato/` que usa la API de permisos (`LecturaEstado`, `LecturaContenido`, `FichaEstado`, `DetallePedido`, `HechoPermisos`, `FuenteHechos`, cursores, `RegistroAccesos.leerDesde`)? Cómo se exportan (`index.ts`), qué convenciones siguen los archivos del contrato (uniones de tipos, funciones puras, validadores, comentarios) y qué tests fijan sus reglas (dónde están y cómo se escriben).
3. ¿Cómo consumen Auditoría y Métricas (`app/src/auditoria`, `app/src/metricas`) los hechos hoy? Qué es `FuenteHechos`, cómo se usa el cursor, qué garantías de orden y reanudación tiene, y cómo el front (`front/src/servidor/http.ts`, cerca de las líneas 190 y 268) monta la API de permisos y le pasa el registro de accesos.
4. ¿Hay en el repo algún cliente o servidor HTTP entre procesos, validación de respuestas JSON en tiempo de ejecución, timeouts (`AbortSignal.timeout`, `fetch`), lectura de variables de entorno con arranque que falla con mensaje fijo, o comparación en tiempo constante (`crypto.timingSafeEqual`)? Citar cada patrón con archivo y línea.
5. ¿Cómo están escritos los tests de `api-permisos/test/` (en particular `http.e2e.test.ts`, `ayudas.ts`, `privacidad.test.ts`, `docs.test.ts`, `paquete.test.ts`): cómo levantan servidores, puertos, procesos hijos, cómo capturan stderr, qué afirman sobre el README y sobre el paquete (dependencias permitidas, imports)?
6. ¿Qué dicen `docs/decisiones.md` y `api-permisos/README.md` sobre la arquitectura de servicios, el secreto entre servicios, la identidad `X-User` y la privacidad de logs? ¿Qué restricciones de privacidad del contenido ya están verificadas por tests?
7. Documentación de Node ≥ 26 (versión local real con `node --version`): `fetch` con `AbortSignal.timeout`, `crypto.timingSafeEqual` con buffers de distinto largo, y `node:test` para levantar un `http.Server` en puerto 0. Devolver links.

## Key Context Pointers

- `api-permisos/src/`, `api-permisos/test/`, `api-permisos/README.md`, `api-permisos/package.json`
- `app/src/contrato/` (`permisos.ts`, `hechos.ts`, `index.ts`), `app/src/auditoria/`, `app/src/metricas/`
- `front/src/servidor/http.ts` (líneas ~190 y ~268)
- `docs/decisiones.md`, `docs/issue-workflow.md`
- Trabajo previo: `.humanlayer/tasks/issue-22-api-permisos/` (02, 03, 05)
