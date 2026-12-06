# Research issue 6: estado actual (síntesis)

## Código existente (intake/)
- `src/bandeja.ts`: `BandejaInvalida`, `leerBandeja(ruta): Promise<{mensajes, errores: ErrorLectura[], esperado: Esperado|null}>`. Correo `.eml` primero, chat `.json` después; falta de `correo/` o `chat/` = vacía; sin `directorio.json` válido lanza `BandejaInvalida`.
- `src/intake.ts`: `procesarBandeja(mensajes): ResultadoIntake` (síncrona).
- `src/evaluar.ts`: `evaluar(r, errores, esperado): Evaluacion`.
- `src/tipos.ts`: `Reporte extends ResultadoIntake {mensajesLeidos, erroresLectura, evaluacion: Evaluacion|null}` (l.98) existe solo como tipo. `EventoAuditoria`, `Aviso`, `ErrorLectura {archivo, motivo}`, `Directorio`.
- NO existen: `src/resumen.ts`, `src/cli.ts`, `fixtures/`, `test/cli|escenario|privacidad.test.ts`. `npm start` (`node src/cli.ts fixtures/bandeja-demo`) falla hoy.
- `tsconfig`: include src, test; `allowImportingTsExtensions`, `erasableSyntaxOnly`. `.gitignore` no ignora fixtures. `README.md` tiene 25 líneas, sin instalar/correr/testear; «Pendiente» incluye «Elegir el stack» y «Definir los campos mínimos».
- 168 tests pasan, typecheck ok.

## Specs (en .humanlayer/tasks/intake-recepcion/)
- 05 §3.1 chat: `id`, `autor` (en directorio, si no `autor_desconocido`), `fecha` ISO, `texto`; opcionales `hilo`, `canal`, `adjuntos[{nombre,tipoMime,contenidoBase64}]`. §3.2 directorio `{"U01":"email"}`. §3.3 esperado (pedidos por mensaje de origen, posiblesDuplicados, erroresLectura). §3.4 reporte JSON indentado 2.
- 05 §5.10: `resumen(reporte): string` solo con cantidades, IDs, tipos, estados, motivos, nombres de campos, nombres de archivo, métricas. Con 0 mensajes: línea `0 mensajes, 0 pedidos`. Sin evaluación: `Sin esperado.json: no se evalúa`. `cli.ts`: `parseArgs`, `uso: node src/cli.ts <bandeja> [--salida <archivo>]`; `BandejaInvalida`/sin argumento → stderr con la ruta, código 1; si no, código 0 aunque haya errores de lectura.
- 04 CA-6, CA-22, CA-24 y tabla «Bandeja de demo» (l.188-219): 20 archivos, 1 error (c08, U99), 19 mensajes, 12 pedidos, 3 fusiones duplicado, 3 hilo, 1 ID, 1 posible duplicado, 2 incompletos finales (P-0009, P-0012), 10 derivaciones, 6 con faltantes al ingresar. m11 a 10 días de m02 (en el e2e en memoria usa 14 días); resto dentro de 72 h de m01. Se permite ajustar la redacción.
- 06 T13 punto 5: privacidad junta asuntos, líneas de cuerpo >12 chars, nombres y base64 de adjuntos, valores de `campos`; verifica ausencia en JSON de eventos, avisos, errores y `resumen()`. Cuerpos sin líneas que sean solo un email.

## Tests existentes reutilizables
- `test/intake.e2e.test.ts` ya arma en memoria 19 filas de la demo (textos `T_M01..T_M12`, `T_C01..T_C07`, asuntos l.47-68, `ESPERADO` l.83-100, adjuntos sha ficticios) y valida CA-7..CA-21 de #5. Es la fuente de redacción de los mensajes de la bandeja en disco.
- `test/bandeja.e2e.test.ts`: `mkdtemp`, `escribir`, helper `eml()` con `\r\n`, multipart con adjunto PDF base64.
- `test/ayudas.ts`: `mensaje(parcial)`.

## Lectura
- Correo: Message-ID sin `<>` → `idOrigen` (sino `eml:<archivo>`); `hiloOrigen` = In-Reply-To ∪ References; remitente en minúsculas; requiere From con `@` y Date válida. Adjuntos por postal-mime, sha256 sobre bytes.
- Chat: `idOrigen = chat:<id>`; `hiloOrigen = [chat:<hilo>]`; fecha `recibidoEn`. Errores: `eml_invalido, sin_remitente, sin_fecha, json_invalido, campo_faltante, autor_desconocido` (campo faltante gana sobre autor desconocido).

## Constantes de calibración (similitud.ts)
PESO_TEXTO .5, PESO_CONTRAPARTE .3, PESO_ADJUNTO .2, UMBRAL_FUSION .5, UMBRAL_REVISION .35, VENTANA_HORAS 72. Orden de asociación: hilo, ID P-NNNN (solicitante), duplicado.
