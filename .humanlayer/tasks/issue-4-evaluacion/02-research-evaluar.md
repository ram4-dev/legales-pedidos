# Research issue 4 (resumen)
Fuentes: 05-spec-tecnica §3.3 (l.159-190), §5.9 (l.502-513), §6 (l.531); 04-spec-funcional CA-23 (l.172-181); 06-tareas T11 (l.130-141); intake/src/tipos.ts l.78-102.
- Firmas: `evaluar(r: ResultadoIntake, errores: readonly ErrorLectura[], e: Esperado): Evaluacion`, `metrica(vp,fp,fn): Metrica` (denominador 0 → 1).
- Tipos `Esperado`, `Metrica`, `Diferencia{origen,pedidoId?,problema}`, `Evaluacion` ya están en tipos.ts. evaluar.ts y test no existen.
- Emparejamiento: pedido.mensajes[0] == idOrigen esperado con motivo 'origen'.
- Duplicados: obtenidos = pares (idOrigen, origen del pedido destino) de fusiones motivo 'duplicado'; esperados = (mensaje motivo 'duplicado', origen de su pedido). VP/FP/FN por conjuntos.
- Posibles duplicados: pares (idOrigen, origen del candidato) vs esperado.posiblesDuplicados; salida {esperados, marcados, coinciden}.
- Faltantes al ingresar: pares (origen, campo) de eventos.detalle.campos del primer evento 'pedido_incompleto' de cada pedido vs faltantesAlIngresar.
- Diferencias: 'falta pedido', 'pedido sobrante', y por tipo/estado/solicitantes(mismo orden)/faltantes, p.ej. 'tipo: esperado nda, obtenido desconocido'.
- Errores de lectura: coincidencia por (archivo, motivo); {esperados, obtenidos, coinciden}.
- Privacidad: Diferencia solo IDs, tipos, estados, emails, nombres de campos.
- Tests: node:test + assert/strict, imports con .ts, import type; test/ayudas.ts solo tiene `mensaje()`. Scripts: `npm test`, `npm run typecheck`. Node >=26, erasableSyntaxOnly.
Huecos a decidir: 0/0 por lado (CA-23: cada denominador 0 → 1); pedido sin evento incompleto → 0 obtenidos; `candidato` de PosibleDuplicado: ID de pedido o idOrigen (resolver vía pedidos); formato de `problema` para estado/solicitantes/faltantes; orden de faltantes; pedidos.obtenidos incluye sobrantes.
