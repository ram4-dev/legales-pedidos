## Problema
Los pedidos llegan en texto libre. Para saber qué se pide y si falta información, el Intake tiene que reconocer el tipo de pedido, sacar los datos del texto y saber cuáles son obligatorios para cada tipo.

## Resultado esperado
Funciones puras, con reglas en castellano, que a partir del texto de un mensaje devuelven: texto normalizado, tipo de pedido (`nda`, `proveedor`, `revision_documento` o `desconocido`), campos extraídos y campos faltantes según el tipo.

## Criterios de aceptación
- [ ] CA-8, la parte de clasificación de CA-9, y CA-10 de la [spec funcional](https://github.com/ram4-dev/legales-pedidos/blob/main/.humanlayer/tasks/intake-recepcion/04-spec-funcional-intake.md).
- [ ] `normalizar.ts` cumple §5.2 de la [spec técnica](https://github.com/ram4-dev/legales-pedidos/blob/main/.humanlayer/tasks/intake-recepcion/05-spec-tecnica-intake.md): limpia citas y firmas, quita acentos, descarta stopwords y compara contrapartes (`'Acme Logística'` = `'Acme Logística S.A.'`, distinta de `'Beta Transportes S.A.'`).
- [ ] `clasificar.ts` cumple §5.4: sin señales o empate → `desconocido`.
- [ ] `extraer.ts` cumple §5.3: la etiqueta gana al patrón; texto sin datos → `{}`.
- [ ] `validar.ts` cumple §5.5 con los campos mínimos decididos (Q2 de la [discusión de diseño](https://github.com/ram4-dev/legales-pedidos/blob/main/.humanlayer/tasks/intake-recepcion/03-design-discussion-intake.md)).
- [ ] Las expresiones regulares no tienen cuantificadores anidados sobre el mismo grupo (§6).
- [ ] Tests de T2, T3 y T4 de [tareas](https://github.com/ram4-dev/legales-pedidos/blob/main/.humanlayer/tasks/intake-recepcion/06-tareas-intake.md) en verde, más `npm run typecheck`.

## Módulos y estado
- Le pertenecen: `intake/src/normalizar.ts`, `intake/src/clasificar.ts`, `intake/src/extraer.ts`, `intake/src/validar.ts` y sus tests.
- Estado: ninguno; funciones puras. Las reglas (`STOPWORDS`, `SEÑALES`, `ETIQUETAS`, `CAMPOS_MINIMOS`) son constantes de este issue; el issue de integración (bandeja de demo) puede recalibrarlas más adelante, después de que esto se mergee.
- No toca `src/tipos.ts` (contrato de #1).

## Contexto
- Tareas T2, T3 y T4 de [06-tareas-intake.md](https://github.com/ram4-dev/legales-pedidos/blob/main/.humanlayer/tasks/intake-recepcion/06-tareas-intake.md).
- Decisiones del usuario: reglas en castellano, sin modelos de lenguaje (Q1); campos comunes + por tipo (Q2). Los campos mínimos son un supuesto a validar con Legales.

Depende de: #1

