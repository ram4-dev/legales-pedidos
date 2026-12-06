---
type: research-questions
---

# Preguntas de research

1. ¿Qué tipos exporta hoy `intake/src/tipos.ts` para pedidos, mensajes y salidas (`MensajeEntrante`, `Pedido`, `VistaPedido`, `Asociacion`, `Fusion`, `PosibleDuplicado`, `Aviso`, `Derivacion`, `Evento`, `DetalleEvento`, `ResultadoIntake`, `TipoPedido`, `Campos`…)? Forma exacta de cada uno, campos opcionales/readonly, uniones discriminadas, y en qué difieren de §4 de la spec técnica.
2. ¿Qué firmas y comportamiento tienen las funciones ya implementadas de `normalizar.ts`, `clasificar.ts`, `extraer.ts` y `validar.ts` (`textoDe`, `palabras`, `mismaContraparte`, `clasificar`, `extraerCampos`, `camposFaltantes` u otras)? Entradas, salidas, casos borde (vacíos, mayúsculas, tildes), y qué devuelven sobre los textos de ejemplo de la tabla de la bandeja de demo de la spec funcional.
3. ¿Qué valor de Jaccard (sobre `palabras(textoDe(m))`) dan hoy los pares de textos de la tabla de la bandeja de demo de la spec funcional (filas 1–2, 3–4, 5–6, 13, 14, 15, 18 y las que se comparen entre sí)? Medirlo corriendo código descartable fuera de `intake/src`.
4. ¿Cómo produce `bandeja.ts` y los lectores los `MensajeEntrante` (orden, `idOrigen`, `hiloOrigen`, `recibidoEn`, `adjuntos` con hash, `remitente`, `asunto`)? ¿Qué valores reales salen para correo y para chat?
5. ¿Cómo consume `evaluar.ts` un `ResultadoIntake` (qué campos lee, qué espera de `pedidos`, `fusiones`, `posiblesDuplicados`, eventos)?
6. ¿Qué patrones de test usa `intake/test` (helper `mensaje()` de `test/ayudas.ts`, `node:test`, asserts, nombres, cómo se arman fixtures) y qué restricciones de sintaxis impone el `tsconfig.json`/Node strip-only?
7. ¿Existe ya algo de `similitud.ts`, `asociar.ts`, `intake.ts` o `cli.ts`, o referencias a ellos en el código, tests, README o `package.json`?

## Key Context Pointers

- `intake/src/`, `intake/test/`, `intake/package.json`, `intake/tsconfig.json`, `intake/README.md`
- `.humanlayer/tasks/intake-recepcion/04-spec-funcional-intake.md` (tabla de la bandeja de demo, CA-7..CA-21)
- `.humanlayer/tasks/intake-recepcion/05-spec-tecnica-intake.md` §1, §2.4, §4, §5.2–§5.9, §6
- `docs/decisiones.md`
- Node 26 `node:test`, TypeScript 7 con `erasableSyntaxOnly`/strip-only
