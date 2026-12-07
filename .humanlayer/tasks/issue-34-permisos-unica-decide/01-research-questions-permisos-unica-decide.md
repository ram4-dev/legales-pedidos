---
type: research-questions
task: issue-34-permisos-unica-decide
---

# Research questions

1. **Reglas de visibilidad del contrato.** ¿Cómo están definidas hoy `camposVisibles`, `rolSobre` y `QUE_VE` en `app/src/contrato/permisos.ts`? ¿Qué roles y campos existen, qué tipos usan, cómo se testean (`app/test/contrato/permisos.test.ts`, `reglas.test.ts`) y quién las importa en todo el repo (app, api-permisos, front)?
2. **Contrato entre servicios y firma.** ¿Cómo funciona `app/src/contrato/servicios.ts`: formato del texto firmado (versión, método, ruta, momento), HMAC, ventana de tiempo, comparación en tiempo constante, cabeceras, validadores de ida y vuelta (fichas, detalle, respuestas de permisos)? ¿Cómo son los tipos (uniones, denegación) y cómo se testea (`app/test/contrato/servicios.test.ts`)?
3. **Servicio api-permisos.** ¿Cómo enruta `api-permisos/src/http.ts` (rutas públicas `/pedidos/*`, rutas `/interno/*`, 404 por firma inválida), cómo decide `consulta.ts`, cómo lee de app (`app-http.ts`, `lectura-memoria.ts`), cómo registra auditoría (`registro.ts`), si hay lectura de cuerpos de requests y límites de tamaño, y qué patrones usan los tests (`api-permisos/test/*`, en especial `interno.e2e.test.ts`, `privacidad.test.ts`, `docs.test.ts`)? ¿Qué documenta `api-permisos/README.md`?
4. **Servicio app y sus usos de permisos.** ¿Dónde y cómo usa `app/src/servidor/circuito.ts` las reglas del contrato (tablero de Legales, descarga de adjuntos, entrega del documento final, «mis pedidos»)? ¿Cómo está la cola `enSerie` y qué tests la protegen? ¿Qué hace `espejo-permisos.ts`, `ficha.ts`, `http.ts` (endpoints `/api/*` e internos), y cómo app hoy llama a permisos (cliente HTTP, firma, manejo de errores, URL por entorno)? ¿Cómo se testea `app/test/servidor/*`?
5. **Hechos, auditoría y métricas.** ¿Cómo están definidos los hechos en `app/src/contrato/hechos.ts` (en especial los de permisos), quién los emite (permisos vs app), cómo los procesan `app/src/auditoria/index.ts` y `app/src/metricas/index.ts`, y cómo viajan de permisos a app (si viajan)?
6. **Front y pruebas visibles.** ¿Qué rutas reenvía el proxy de `front/src/servidor/` y cuáles bloquea? ¿Qué tests cubren tablero, solicitante, adjuntos, entrega y privacidad, y cómo es el E2E del README (`front` con `node src/levantar.ts`)?
7. **Documentación.** ¿Qué dicen `docs/decisiones.md` (quién decide permisos, tabla de controles de privacidad) y los tests que verifican docs (`*/test/docs.test.ts`)?
8. **Test que verifica importaciones sobre fuentes.** ¿Existen hoy tests que recorran fuentes para prohibir imports o patrones (p. ej. `estructura.test.ts`, `paquete.test.ts`, el test de `enSerie`)? ¿Cómo están escritos?

## Key Context Pointers

- `app/src/contrato/permisos.ts`, `app/src/contrato/servicios.ts`, `app/src/contrato/hechos.ts`, `app/src/contrato/index.ts`
- `api-permisos/src/*`, `api-permisos/test/*`, `api-permisos/README.md`
- `app/src/servidor/{circuito,http,espejo-permisos,ficha,entorno,demo,main}.ts`, `app/test/servidor/*`
- `app/src/auditoria/index.ts`, `app/src/metricas/index.ts`
- `front/src/servidor/*`, `front/test/*`, `README.md`
- `docs/decisiones.md`, `docs/issue-workflow.md`
- Trabajo previo: `.humanlayer/tasks/issue-32-api-permisos-servicio/`, `.humanlayer/tasks/issue-33-app-servicio/`
- Node con `--experimental-strip-types`/TS nativo, `node:test`, `node:crypto` (sin librerías externas nuevas)
