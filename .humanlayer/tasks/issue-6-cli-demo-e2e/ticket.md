# Intake · CLI, bandeja de demo y prueba de punta a punta

## Problema
El caso pide que la pieza se pueda probar con un ejemplo ficticio y produzca un resultado observable. Con los módulos sueltos todavía no hay forma de correr el Intake de punta a punta ni de mostrar que detecta bien duplicados y faltantes, ni que no filtra contenido.

## Resultado esperado
`npm start` lee una bandeja de demo ficticia de 20 mensajes, procesa todo e imprime un resumen sin contenido; con `--salida` escribe el reporte JSON. Un test de escenario compara contra `esperado.json` y otro verifica que eventos, avisos, errores y resumen no contienen asuntos, cuerpos, adjuntos ni valores de campos.

## Criterios de aceptación
- [ ] CA-6, CA-22 y CA-24 de la [spec funcional](https://github.com/ram4-dev/legales-pedidos/blob/main/.humanlayer/tasks/intake-recepcion/04-spec-funcional-intake.md), y de punta a punta CA-1 a CA-21 y CA-23.
- [ ] `resumen.ts` y `cli.ts` cumplen §5.10 y el reporte cumple §3.4 de la [spec técnica](https://github.com/ram4-dev/legales-pedidos/blob/main/.humanlayer/tasks/intake-recepcion/05-spec-tecnica-intake.md). Bandeja inválida → código 1; errores de lectura no cambian el código.
- [ ] Bandeja `fixtures/bandeja-demo/` con los 20 mensajes de la tabla de la spec funcional, `directorio.json` y `esperado.json`. Solo datos ficticios (`empresa.test`, razones sociales inventadas).
- [ ] `test/escenario.test.ts`: totales de la spec funcional, precisión y recall de duplicados y faltantes = 1, sin diferencias, y dos corridas dan el mismo JSON.
- [ ] `test/privacidad.test.ts` según el punto 5 de T13 de [tareas](https://github.com/ram4-dev/legales-pedidos/blob/main/.humanlayer/tasks/intake-recepcion/06-tareas-intake.md).
- [ ] `intake/README.md` actualizado: cómo instalar, correr y testear; formatos; umbrales y campos mínimos como supuestos a validar con Legales.
- [ ] `npm install && npm run typecheck && npm test && npm start` en verde dentro de `intake/`.

## Módulos y estado
- Le pertenecen: `intake/src/resumen.ts`, `intake/src/cli.ts`, `intake/fixtures/bandeja-demo/`, `intake/test/cli.test.ts`, `intake/test/escenario.test.ts`, `intake/test/privacidad.test.ts`, `intake/README.md`.
- Estado: ninguno propio; arma el `Reporte` con lo que devuelven #2, #4 y #5.
- Calibración: si un caso de la bandeja no da lo esperado, primero se ajusta la redacción del mensaje. Solo si no alcanza, puede tocar las constantes de `similitud.ts` (#5) o las reglas de `normalizar.ts`, `clasificar.ts` y `extraer.ts` (#3), actualizando sus tests en este mismo issue. Corre después de que esos issues se mergeen, así que no hay archivos compartidos en paralelo.

## Contexto
- Tareas T12 y T13 de [06-tareas-intake.md](https://github.com/ram4-dev/legales-pedidos/blob/main/.humanlayer/tasks/intake-recepcion/06-tareas-intake.md).
- Tabla «Bandeja de demo» y totales esperados en [04-spec-funcional-intake.md](https://github.com/ram4-dev/legales-pedidos/blob/main/.humanlayer/tasks/intake-recepcion/04-spec-funcional-intake.md).

Depende de: #2, #4, #5

