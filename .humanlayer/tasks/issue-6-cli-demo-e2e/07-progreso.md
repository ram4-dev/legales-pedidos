# Progreso issue 6
- Tamaño: completo (complexity:medium). Specs madre en `.humanlayer/tasks/intake-recepcion/` (04, 05 §3.4/§5.10, 06 T12/T13); sin Design Questions nuevas.
- Etapa 0: ticket, `npm ci`, typecheck + 168 tests ok. Dependencias #2, #4, #5 cerradas.
- Etapa 1: research hecho (02-research-cli-demo.md). Faltan resumen.ts, cli.ts, fixtures, 3 tests, README.
- Etapa 2: 05-spec.md y 06-tareas.md (T-A..T-D, un solo implementador).
- Etapa 3: T-A..T-D implementadas por un solo implementador, sin calibración. typecheck ok, 180 tests, `npm start` exit 0.
- Próximo: etapa 4 review.
- Etapa 3: T-A (resumen.ts, cli.ts, cli.test.ts, .gitignore), T-B (fixtures/bandeja-demo), T-C (escenario.test.ts, privacidad.test.ts) y T-D (README) implementadas.
  - Calibración: ninguna. La redacción del e2e en memoria dio el resultado de la tabla de 04 a la primera con los fixtures en disco; constantes de similitud.ts, reglas y esperado.json sin cambios (confianzas: duplicados 0,633 / 0,65 / 0,7; posible duplicado 0,436).
  - `eml()` se movió de test/bandeja.e2e.test.ts a test/ayudas.ts. m11 se fechó 10 días después de m02 (el e2e en memoria usa 14; no se tocó).
