---
type: research-questions
task: issue-23-notificaciones-auditoria-metricas
---
# Preguntas de research (descriptivas)

## Área A: contrato y datos ficticios (`app/`)
1. ¿Qué forma tiene cada hecho (`HechoIntake`, `HechoGestor`, `HechoPermisos`) y qué campos tiene cada acción/cambio? ¿Cómo se componen `id`, cursor, `en` y `requestId`?
2. ¿Cómo funciona `FuenteHechos.leerDesde(cursor)`: qué devuelve sin novedades, con cursor inválido, y cómo se formatea/valida el cursor?
3. ¿Qué datos ficticios hay (`HECHOS_EJEMPLO`, `FICHAS`, `USUARIOS`, `contextoFicticio`) y qué escenarios cubren (qué acciones, qué pedidos, qué orden temporal)?
4. ¿Cómo `decidir` genera hechos del Gestor, qué hace con `requestId` repetido y qué estados/rutas/transiciones existen? ¿Quién es el solicitante de un pedido en los hechos del Gestor (no lleva solicitante)?
5. ¿Cómo están organizados los tests del contrato (runner, estructura, helpers de "mensajes trampa"/privacidad, `CLAVES_CONTENIDO`)?

## Área B: Intake y avisos (`intake/`)
6. ¿Qué es `Aviso` en `intake/src/tipos.ts`, cuándo lo genera el Intake, qué campos lleva y cómo se relaciona con los hechos `pedido_incompleto` y el ID de pedido?
7. ¿Cómo expone el Intake sus hechos (`intake/src/hechos.ts`, store) y cómo se prueba la ausencia de contenido en ellos?
8. ¿Qué convenciones de módulo/test/ESM/TypeScript usa el repo (imports con extensión, tsconfig, node --test, strip-types) y cómo está organizado `app/` para sumar módulos?

## Área C: métricas y documentación
9. ¿Qué dice `metricas/README.md` hoy y qué indicadores se mencionan? ¿Qué dice `docs/decisiones.md` y `docs/diagrama` sobre notificaciones, auditoría y métricas?
10. ¿Qué eventos hay para derivar tiempos (ingreso, ruta asignada, tomado, completado) y qué eventos no existen (ej. consultas «¿en qué quedó?», canales fuera del buzón, retrabajo/versiones, incidentes)?

## Key Context Pointers
- `app/src/contrato/*.ts`, `app/test/contrato/`, `app/README.md`, `app/package.json`, `app/tsconfig.json`
- `intake/src/tipos.ts` (Aviso), `intake/src/hechos.ts`, `intake/src/store.ts`, `intake/src/intake.ts`
- `metricas/README.md`, `docs/decisiones.md`, `docs/diagrama/`
