# Spec issue 6: CLI, bandeja de demo y escenario de punta a punta

Base: specs madre en `../intake-recepcion/`. Funcional: CA-6, CA-22, CA-24 y tabla «Bandeja de demo» (04). Técnica: §3.1–§3.4, §5.10, §6 (05). Tareas madre: T12, T13 (06). Acá solo va lo que esas specs no fijan. Todo dentro de `intake/`. Sin migraciones ni estado persistente.

## Criterios de aceptación
- **CA-6, CA-22, CA-24** tal como están en 04, y CA-1…CA-21 y CA-23 de punta a punta sobre la bandeja en disco.
- **CA-I1** (del ticket): `--salida` con una ruta que no se puede escribir → resumen impreso igual, stderr `No se pudo escribir <ruta>: <code>`, código 1.
- **CA-I2**: argumentos inválidos (sin bandeja, opción desconocida, `--salida` sin valor) → stderr con la línea de uso, código 1, nada en stdout.
- **CA-I3**: los errores de lectura (c08) no cambian el código: la demo termina con 0.
- Fuera de alcance: colores, `--json` a stdout, crear carpetas padre de `--salida`, otras bandejas que la demo.

## Decisiones menores
1. **Forma de `resumen(reporte)`.** Líneas en este orden fijo (determinista); las categorías van siempre, con 0 si no hay:
   ```
   19 mensajes, 12 pedidos
   Errores de lectura: 1
     chat/c08.json: autor_desconocido
   Pedidos por estado: recibido 10, incompleto 2
   Pedidos por tipo: nda 5, proveedor 4, revision_documento 2, desconocido 1
   Fusiones: hilo 3, id_en_asunto 1, duplicado 3
   Posibles duplicados: 1
     P-0007 con P-0001
   Avisos: 6 (P-0004, P-0005, P-0006, P-0009, P-0010, P-0012)
   Derivaciones a Triage: 10
   Incompletos al final: P-0009 [plazo], P-0012 [tipo]
   Evaluación
     Duplicados: vp 3, fp 0, fn 0, precisión 1.00, recall 1.00
     Posibles duplicados: esperados 1, marcados 1, coinciden 1
     Faltantes al ingresar: vp 8, fp 0, fn 0, precisión 1.00, recall 1.00
     Pedidos: esperados 12, obtenidos 12, diferencias 0
     Errores de lectura: esperados 1, obtenidos 1, coinciden 1
   ```
   - Los conteos por estado/tipo/motivo siguen el orden de los tipos de `src/tipos.ts`. Las cifras del ejemplo son ilustrativas; las manda la corrida real.
   - Las diferencias se listan como `  - <origen> <pedidoId?>: <problema>` debajo de «Pedidos».
   - Sin evaluación, el bloque «Evaluación» se reemplaza por `Sin esperado.json: no se evalúa`.
   - Métricas con `toFixed(2)`. No se imprimen confianzas, emails, rutas absolutas, `campos` ni el texto de los avisos.
   - Función pura, sin E/S.
2. **`cli.ts`.**
   - `parseArgs({ allowPositionals: true, strict: true, options: { salida: { type: 'string' } } })` dentro de try. Si falla o no hay positional → CA-I2.
   - `BandejaInvalida` → `console.error(e.message)` (ya nombra la ruta) y código 1. Cualquier otro error se relanza (bug, no se oculta).
   - Termina con `process.exitCode = n` y vuelve de `main()`: nunca `process.exit()`, así no se corta stdout.
   - El `Reporte` se arma en este orden de claves: `mensajesLeidos, erroresLectura, ...resultado, evaluacion` (§3.4). Se escribe con `JSON.stringify(reporte, null, 2) + '\n'`.
   - `--salida` resuelve contra el cwd, sobrescribe el archivo y no crea carpetas. Si falla → CA-I1.
   - `reporte.json` se agrega a `intake/.gitignore` (nuevo) para el ejemplo del README.
3. **Bandeja en disco.** La redacción sale de `test/intake.e2e.test.ts`: `T_M01…T_M12` como cuerpo, los asuntos de `bandeja()`. Remitentes `nombre.apellido@empresa.test`, `To: legales@empresa.test`, `Message-ID: <mNN@empresa.test>`. m05 y m10 llevan `In-Reply-To` y `References` a m04 y m09; c06 lleva `"hilo": "c05"`.
   - **Fechas** (UTC, 16-nov-2026): la fila *i* de la tabla (1–18, sin m11 ni m12) a las 12:00 + 10·*i* min. Las `.eml` usan RFC 2822 (`Mon, 16 Nov 2026 12:10:00 +0000`); los chats, ISO. m11 = m02 + 10 días (`Thu, 26 Nov 2026 12:30:00 +0000`, como pide 04, no los 14 días del e2e en memoria); m12 = m11 + 60 min; c08 a las 15:30 del 16.
   - **Adjuntos**: `contrato-gamma.pdf` con los mismos bytes en m03 (multipart base64, como el helper `eml()` de `test/bandeja.e2e.test.ts`) y en c03 (`contenidoBase64`). `acuerdo-delta.pdf` con otros bytes en m10. Los PDFs son mínimos y ficticios (`%PDF-1.4` + comentario + `%%EOF`).
   - c08: `autor: "U99"` y un texto ficticio con otra razón social inventada.
   - Ningún cuerpo tiene una línea que sea solo un email. Las `.eml` van con `\r\n`.
   - `esperado.json` = `ESPERADO` del e2e más `erroresLectura: [{archivo: "chat/c08.json", motivo: "autor_desconocido"}]`.
4. **Cadenas sensibles en `privacidad.test.ts`.** Salen del disco, no hay listas fijas en el test:
   - asuntos, líneas de cuerpo de más de 12 caracteres (después de `trim`) y nombres de adjuntos: de `leerBandeja(...).mensajes`;
   - texto de c08: de `JSON.parse` del archivo crudo;
   - base64 de los adjuntos: `contenidoBase64` de los chats, y las líneas base64 de 16 caracteres o más de las `.eml` crudas;
   - valores: todos los `Object.values(p.campos)` de `reporte.pedidos`.

   Se verifica la ausencia en `JSON.stringify` de `eventos`, `avisos`, `erroresLectura`, `evaluacion` y en `resumen(reporte)`. El test también exige que cada lista tenga al menos un elemento, para que no pase vacío.
5. **Calibración** (si `escenario.test.ts` falla):
   - (a) Primero se cambia la redacción del fixture, sin cambiar el caso ni el resultado esperado. Si el texto equivalente del e2e en memoria también cambia, se actualiza para que no diverjan.
   - (b) Solo si (a) no alcanza: constantes de `src/similitud.ts` o reglas de `normalizar/clasificar/extraer`, actualizando sus tests y los valores en el README.
   - Nunca se edita `esperado.json` para tapar un resultado que contradice la tabla de 04. Cada ajuste queda anotado en `07-progreso.md`.

## Archivos
Nuevos: `src/resumen.ts`, `src/cli.ts`, `test/cli.test.ts`, `test/escenario.test.ts`, `test/privacidad.test.ts`, `fixtures/bandeja-demo/{correo/m01..m12.eml, chat/c01..c08.json, directorio.json, esperado.json}`, `.gitignore`. Se modifica: `README.md`. Solo con calibración (b): `src/similitud.ts`, `src/normalizar.ts`, `src/clasificar.ts`, `src/extraer.ts` y sus tests.

## CA → test
| CA | Test | Tipo |
|---|---|---|
| CA-6 | `cli.test.ts` · «bandeja vacía: código 0, `0 mensajes, 0 pedidos`, `Sin esperado.json`»; «ruta inexistente: código 1 y stderr con la ruta»; «sin directorio.json: código 1» | E2E proceso |
| CA-I1 | `cli.test.ts` · «--salida en carpeta inexistente: código 1, stdout con resumen» | E2E proceso |
| CA-I2 | `cli.test.ts` · «sin argumentos / opción desconocida: uso en stderr, código 1» | E2E proceso |
| CA-24, CA-I3 | `cli.test.ts` · «demo: código 0, stdout con cada sección de la decisión 1, `precisión 1.00`, `diferencias 0`; --salida escribe JSON §3.4 igual en dos corridas» | E2E proceso |
| §3.4 | `cli.test.ts` · «bandeja chica con --salida: claves en orden §3.4, `evaluacion: null`» | E2E proceso |
| CA-1…CA-5 | `escenario.test.ts` · «lee 19 mensajes y 1 error (c08 autor_desconocido); m03 y c03 mismo sha256; m05/m10/c06 con hiloOrigen» | E2E disco |
| CA-7…CA-21 | `escenario.test.ts` · «totales de 04: 12 pedidos P-0001..P-0012, fusiones 3/3/1, 1 posible duplicado, 10 derivaciones, 6 con faltantes al ingresar, incompletos P-0009 y P-0012» | E2E disco |
| CA-23 | `escenario.test.ts` · «evaluación: precisión y recall de duplicados y faltantes = 1, diferencias vacía, errores coinciden 1; dos corridas mismo JSON» | E2E disco |
| CA-22 | `privacidad.test.ts` · «ninguna cadena sensible del disco aparece en eventos, avisos, errores, evaluación ni resumen» | E2E disco |
