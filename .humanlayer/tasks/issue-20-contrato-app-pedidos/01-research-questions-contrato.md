---
type: research-questions
task: issue-20-contrato-app-pedidos
---

# Research questions

## A · Estado y eventos del Intake
1. ¿Qué tipos define `intake/src/tipos.ts` para eventos, derivaciones y avisos (`EventoAuditoria`, `Derivacion`, `Aviso`, pedido, tipo de pedido, campos)? ¿Qué campos lleva cada uno y cuáles contienen texto de mensajes (asunto, cuerpo, valores de campos)?
2. ¿Cómo se persisten esos datos en `intake/src/base.ts` y `intake/src/store.ts`? Tablas, columnas, claves primarias, si hay ids autoincrementales o timestamps que den un orden total, transacciones, y qué API pública expone el store (firmas exactas).
3. ¿Cómo se representan hoy errores y resultados en el Intake (`errores.ts`, uniones discriminadas, excepciones)? ¿Cómo se maneja la idempotencia o los duplicados al guardar?
4. ¿Cómo son los tests del Intake (runner, helpers, bases en memoria o archivos temporales, fixtures) y qué patrones repiten?

## B · Documentación del dominio
5. ¿Qué dicen `docs/decisiones.md`, `README.md`, `api-permisos/README.md` y `metricas/README.md` sobre: estados del pedido después del Intake, rutas (plantilla, redacción, revisión especializada), transiciones (tomar, escalar, pedir datos, completar…), roles y personas (solicitantes de Compras y Comercial, las 4 personas de Legales y su tarea, otros empleados), la tabla «Qué ve cada uno», repositorio de documentos, notificaciones, auditoría y métricas? Citar texto literal de tablas y listas.
6. ¿Qué datos ficticios existen hoy (dominio `empresa.test`, nombres de personas, pedidos de ejemplo) en `intake/fixtures` y tests?

## C · Herramientas del repo
7. ¿Cómo se prepara y verifica `intake/` (package.json, tsconfig: `module`, `allowImportingTsExtensions`, `erasableSyntaxOnly`/strip types, `strict`, `include`), con qué versión de Node y TypeScript? ¿Hay workspaces, otro `package.json` o imports entre carpetas? ¿Cómo corre Node los `.ts` (type stripping) y qué sintaxis TS queda prohibida por eso (enums, namespaces, parameter properties)?
8. ¿Qué documenta `docs/issue-workflow.md` como perfil (preparar, verificar, probar la PR) y qué estructura de carpetas describe el README?

## Key Context Pointers
- `intake/src/tipos.ts`, `intake/src/base.ts`, `intake/src/store.ts`, `intake/src/errores.ts`, `intake/src/intake.ts`, `intake/test/`, `intake/fixtures/`
- `docs/decisiones.md`, `README.md`, `api-permisos/README.md`, `metricas/README.md`, `docs/issue-workflow.md`
- `intake/package.json`, `intake/tsconfig.json`; Node type stripping: https://nodejs.org/api/typescript.html
- Tareas previas de referencia: `.humanlayer/tasks/issue-13-estado-sqlite/`, `.humanlayer/tasks/issue-1-contrato-tipos/`
