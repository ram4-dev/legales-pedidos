# Intake

Módulo de la aplicación de pedidos que convierte mensajes del buzón `legales@` y del canal de chat de Legales en pedidos.

## Qué hace

1. Normaliza cada mensaje (correo o chat) a un pedido estándar.
2. Identifica el tipo: NDA, contrato con proveedor o revisión de documento.
3. Valida los campos mínimos de ese tipo. Si faltan, el pedido queda «Incompleto» y se le piden los datos al solicitante con el mismo ID.
4. Detecta duplicados (el mismo pedido enviado por los dos canales) y los fusiona.
5. Asigna un ID único y pasa el pedido y su tipo al Triage.

## Por qué esta pieza

Ataca tres problemas del caso a la vez (canales dispersos, información faltante y pedidos duplicados) y se puede probar con mensajes ficticios y un resultado observable.

## Requisitos y comandos

Node 26 o superior (ejecuta TypeScript directamente, sin compilar). Todo se corre desde esta carpeta (`intake/`).

| Comando | Qué hace |
|---|---|
| `npm install` | Instala las dependencias (`postal-mime` y, para desarrollo, `typescript` y `@types/node`). |
| `npm start` | Procesa la bandeja de demo (`fixtures/bandeja-demo`) e imprime el resumen. |
| `npm start -- --salida reporte.json` | Lo mismo, y además escribe el reporte completo en `reporte.json` (ignorado por git). |
| `npm test` | Corre todos los tests (`node:test`). |
| `npm run typecheck` | Chequea los tipos (`tsc --noEmit`). |

Para otra bandeja: `node src/cli.ts <carpeta> [--salida <archivo>]`.

El programa no usa la red ni servicios externos: lee archivos locales y todo el estado vive en memoria durante la corrida.

### Códigos de salida y errores

- `0`: la bandeja se procesó. Los archivos que no se pudieron leer (por ejemplo, un chat con un autor que no está en el directorio) se cuentan en «Errores de lectura» y no cambian el código.
- `1` con la bandeja inválida (ruta que no existe o no es una carpeta, falta `directorio.json` o está mal formado): mensaje en stderr con la ruta.
- `1` con argumentos inválidos (sin bandeja, opción desconocida, `--salida` sin valor): línea de uso en stderr y nada en stdout.
- `1` con `--salida` en una ruta que no se puede escribir (por ejemplo, la carpeta no existe; el programa no crea carpetas): el resumen se imprime igual y stderr dice `No se pudo escribir <ruta>: <código>` (por ejemplo `ENOENT`).

`--salida` se resuelve contra la carpeta desde la que se corre el comando y sobrescribe el archivo si ya existe.

## Estructura de la bandeja

La bandeja simula el buzón y el canal con archivos. Los formatos exactos están en [`05-spec-tecnica-intake.md`](../.humanlayer/tasks/intake-recepcion/05-spec-tecnica-intake.md), §3.

```
<bandeja>/
  directorio.json     # obligatorio: ID de usuario de chat -> email
  correo/*.eml        # un correo por archivo
  chat/*.json         # un mensaje de chat por archivo
  esperado.json       # opcional: resultado esperado, para evaluar
```

`fixtures/bandeja-demo` es la bandeja de demo: 12 correos y 8 chats ficticios (dominio `empresa.test`, empresas inventadas), con duplicados, respuestas en hilo, pedidos incompletos y un chat de un autor desconocido (`c08`). Su `esperado.json` describe los 12 pedidos que deberían salir. Los pedidos del esperado se identifican por su mensaje de origen, no por su ID.

## Qué muestra el resumen

El resumen es solo texto con cantidades, IDs, tipos, estados, motivos, nombres de campos y de archivos de la bandeja, y métricas. No imprime cuerpos, asuntos, valores de campos, adjuntos ni emails, salvo los solicitantes que aparezcan dentro de las diferencias de la evaluación. Con la demo (`npm start`):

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

- **Mensajes, pedidos y errores de lectura:** cuántos mensajes se leyeron, cuántos pedidos salieron y qué archivos no se pudieron leer, con su motivo.
- **Pedidos por estado y por tipo:** «incompleto» es un pedido al que todavía le faltan campos mínimos al final de la corrida.
- **Fusiones:** mensajes que se sumaron a un pedido existente, por hilo (respuesta al mensaje), por ID en el asunto o el texto (`P-0005`) o por duplicado (mismo pedido por otro canal u otra persona).
- **Posibles duplicados:** pedidos nuevos que se parecen a otro sin llegar a fusionarse; los decide Legales. Se indica el pedido nuevo y el candidato.
- **Avisos:** pedidos a los que se les pidieron datos (un aviso por solicitante).
- **Derivaciones a Triage:** pedidos completos y de tipo conocido.
- **Incompletos al final:** cada pedido que sigue incompleto y los campos que le faltan.
- **Evaluación:** solo si la bandeja trae `esperado.json`. Compara lo obtenido con lo esperado: duplicados detectados y falsos positivos, faltantes marcados al ingresar, pedidos con diferencias (se listan debajo de «Pedidos») y errores de lectura. Sin `esperado.json` el resumen dice `Sin esperado.json: no se evalúa`.

El reporte de `--salida` es un JSON con el detalle (pedidos con sus campos, fusiones, avisos y eventos de auditoría); su forma está en la §3.4 de la spec técnica. Con la misma bandeja siempre sale el mismo JSON.

## Supuestos a validar con Legales

Estos valores son un punto de partida calibrado con la bandeja de demo; no se midieron con mensajes reales.

**Campos mínimos por tipo** (`src/validar.ts`):

| Tipo | Campos mínimos |
|---|---|
| NDA | `contraparte`, `proposito` |
| Contrato con proveedor | `contraparte`, `proposito`, `objeto_servicio`, `plazo` |
| Revisión de documento | `contraparte`, `proposito`, `documento_adjunto` (al menos un adjunto) |
| Desconocido | `tipo` (no se puede completar sin saber qué se pide) |

**Detección de duplicados** (`src/similitud.ts`). La confianza de que un mensaje sea un duplicado de un pedido es `min(1, 0,5·texto + 0,3·contraparte + 0,2·adjunto)`: `texto` es la similitud de palabras (Jaccard), `contraparte` vale 1 si las dos contrapartes coinciden y `adjunto` vale 1 si comparten un archivo (mismo SHA-256). Se descarta (0) si los mensajes están a más de 72 h, si los tipos son conocidos y distintos o si las contrapartes son distintas.

| Constante | Valor | Uso |
|---|---|---|
| `PESO_TEXTO` | 0,5 | peso de la similitud del texto |
| `PESO_CONTRAPARTE` | 0,3 | peso de la misma contraparte |
| `PESO_ADJUNTO` | 0,2 | peso del mismo adjunto |
| `UMBRAL_FUSION` | 0,5 | desde acá se fusiona con el pedido existente |
| `UMBRAL_REVISION` | 0,35 | desde acá y por debajo de la fusión: pedido nuevo con posible duplicado |
| `VENTANA_HORAS` | 72 | los mensajes más separados que esto no se comparan |

Con la demo, los tres duplicados dan confianzas de 0,633, 0,65 y 0,7 (se fusionan) y el posible duplicado de `m07` da 0,436. La demo no hizo falta recalibrar: los valores son los de la spec técnica (§5.6).

## Pendiente

- La lectura real del buzón y del canal queda simulada con archivos. La recepción real del buzón `legales@` (Google Workspace) está planificada en tres issues:
  [#13](https://github.com/ram4-dev/legales-pedidos/issues/13) estado persistente en SQLite y procesamiento incremental,
  [#14](https://github.com/ram4-dev/legales-pedidos/issues/14) lectura desde Gmail por historial con OAuth de `legales@` (solo lectura) y
  [#15](https://github.com/ram4-dev/legales-pedidos/issues/15) avisos por Pub/Sub pull. La bandeja de demo sigue siendo la base de los tests: ningún test usa mails reales.
- El canal de chat real sigue simulado con archivos.
- Validar con Legales los campos mínimos y los umbrales de duplicados con mensajes reales.
