---
type: research-questions
task: issue-21-triage-gestor
---

# Preguntas de research

1. **Lectura de hechos del Intake.** ¿Cómo implementa el Intake `FuenteHechos<HechoIntake>.leerDesde(cursor)`? ¿Dónde viven los hechos (base, archivo, memoria), cómo se abre esa fuente desde fuera del paquete `intake/` (constructor, ruta de base, modo solo lectura), qué garantías de orden y de cursor da, y qué devuelve con cursor `null`, inválido o sin novedades?
2. **Secuencia de hechos de un pedido.** ¿En qué orden emite el Intake `pedido_creado`, `pedido_incompleto`, `datos_completados`, `derivado_a_triage`, `mensaje_asociado`, `solicitante_agregado` y `posible_duplicado` para un mismo pedido? ¿Un pedido puede derivarse más de una vez o derivarse y después volver a incompleto? ¿Cómo se fusionan pedidos y qué hechos quedan del pedido absorbido?
3. **Bandeja de demo.** ¿Qué contiene la bandeja de demo del Intake (`npm start`) y qué estado final deja? Para cada pedido (P-0001…): tipo, canal, solicitantes, si queda derivado o incompleto, qué faltan, y qué datos del pedido (campos, texto, adjuntos) indican si encaja en una plantilla aprobada, si la contraparte propone cambios o si requiere revisión especializada. ¿Qué partes de esos datos son accesibles desde fuera del Intake y por qué interfaz?
4. **Contrato de la app.** ¿Qué hacen y qué garantizan `decidir`, `Gestor`, `LecturaEstado`/`FichaEstado`, `RepositorioDocumentos`, `HechoGestor` y los datos ficticios de `app/src/contrato/`? ¿Qué dicen las specs de #20 (`.humanlayer/tasks/issue-20-contrato-app-pedidos/04`, `05`, `06`) sobre cómo los implementa el issue que los usa, y qué queda explícitamente sin definir?
5. **Patrones de prueba y tooling de `app/` e `intake/`.** ¿Cómo están escritos los tests (runner, helpers, fixtures, E2E, tests de privacidad que comprueban claves de los hechos), qué configuración de TypeScript y Node usan (versión, `--experimental-strip-types`, `node:sqlite`), y cómo un test de `app/` podría ejecutar el Intake sobre la bandeja de demo (imports cruzados entre paquetes, reglas del contrato sobre imports)?
6. **Persistencia y concurrencia en el repo.** ¿Qué patrones de persistencia existen (SQLite del Intake, transacciones, idempotencia por clave, cursores guardados) y cómo maneja el Intake la escritura concurrente y la repetición?
7. **Documentación de dominio.** ¿Qué dicen `docs/decisiones.md`, `README.md`, `api-permisos/README.md`, `metricas/README.md` y `docs/diagrama/` sobre Triage, Gestor, colas, repositorio de documentos, escalamiento y las reglas de ruteo?

## Key Context Pointers

- `app/src/contrato/` (`gestor.ts`, `hechos.ts`, `permisos.ts`, `documentos.ts`, `vocabulario.ts`, `usuarios.ts`, `ficticios.ts`, `index.ts`), `app/test/contrato/`, `app/README.md`, `app/package.json`, `app/tsconfig.json`
- `intake/src/hechos.ts`, `intake/src/store.ts`, `intake/src/base.ts`, `intake/src/intake.ts`, `intake/src/cli.ts`, `intake/src/bandeja.ts`, `intake/src/fuentes/`, `intake/src/evaluar.ts`, `intake/src/validar.ts`, `intake/src/asociar.ts`, `intake/src/rutas.ts`
- `intake/test/hechos.e2e.test.ts`, `intake/test/intake.e2e.test.ts`, `intake/test/bandeja.e2e.test.ts`, `intake/test/privacidad.test.ts`, `intake/test/ayudas.ts`
- `.humanlayer/tasks/issue-20-contrato-app-pedidos/` (specs del contrato)
- `docs/decisiones.md`, `docs/issue-workflow.md`, `docs/diagrama/`, `README.md`, `api-permisos/README.md`, `metricas/README.md`
