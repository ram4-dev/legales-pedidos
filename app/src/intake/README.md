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

Node 26 o superior (ejecuta TypeScript directamente, sin compilar). Todo se corre desde `app/`.

| Comando | Qué hace |
|---|---|
| `npm install` | Instala las dependencias (`postal-mime` y, para desarrollo, `typescript` y `@types/node`). |
| `npm run demo-intake` | Procesa la bandeja de demo (`src/intake/fixtures/bandeja-demo`) e imprime el resumen. |
| `npm run demo-intake -- --salida reporte.json` | Lo mismo, y además escribe el reporte completo en `reporte.json` (ignorado por git). |
| `npm test` | Corre todos los tests (`node:test`). |
| `npm run typecheck` | Chequea los tipos (`tsc --noEmit`). |
| `npm run autorizar-gmail -- --cuenta <email> [--credenciales <ruta>]` | Autoriza la lectura de `legales@` (una vez) y guarda el refresh token en el archivo de credenciales. Ver «Recepción desde Gmail (`legales@`)». |
| `npm run recibir -- [--una-vez] [--intervalo <segundos>] [--base <ruta>] [--credenciales <ruta>] [--importar <n>]` | Lee los mails nuevos de Recibidos de `legales@` y los guarda en la base del Intake. Ver «Recepción desde Gmail (`legales@`)». |

Para otra bandeja: `node src/intake/cli.ts <carpeta> [--salida <archivo>]`.

El CLI de demo lee archivos locales, no usa la red y no guarda nada: procesa con el mismo motor que la base del Intake, sobre una base SQLite en memoria que se descarta al terminar.

### Códigos de salida y errores

- `0`: la bandeja se procesó. Los archivos que no se pudieron leer (por ejemplo, un chat con un autor que no está en el directorio) se cuentan en «Errores de lectura» y no cambian el código.
- `1` con la bandeja inválida (ruta que no existe o no es una carpeta, falta `directorio.json` o está mal formado): mensaje en stderr con la ruta.
- `1` con argumentos inválidos (sin bandeja, opción desconocida, `--salida` sin valor): línea de uso en stderr y nada en stdout.
- `1` con `--salida` en una ruta que no se puede escribir (por ejemplo, la carpeta no existe; el programa no crea carpetas): el resumen se imprime igual y stderr dice `No se pudo escribir <ruta>: <código>` (por ejemplo `ENOENT`).

`--salida` se resuelve contra la carpeta desde la que se corre el comando y sobrescribe el archivo si ya existe.

## Estructura de la bandeja

La bandeja simula el buzón y el canal con archivos. Los formatos exactos están en [`05-spec-tecnica-intake.md`](../../../.humanlayer/tasks/intake-recepcion/05-spec-tecnica-intake.md), §3.

```
<bandeja>/
  directorio.json     # obligatorio: ID de usuario de chat -> email
  correo/*.eml        # un correo por archivo
  chat/*.json         # un mensaje de chat por archivo
  esperado.json       # opcional: resultado esperado, para evaluar
```

`src/intake/fixtures/bandeja-demo` es la bandeja de demo: 12 correos y 8 chats ficticios (dominio `empresa.test`, empresas inventadas), con duplicados, respuestas en hilo, pedidos incompletos y un chat de un autor desconocido (`c08`). Su `esperado.json` describe los 11 pedidos que deberían salir (`m11`, el mismo pedido de `m02` diez días después, se fusiona con P-0002). Los pedidos del esperado se identifican por su mensaje de origen, no por su ID.

## Qué muestra el resumen

El resumen es solo texto con cantidades, IDs, tipos, estados, motivos, nombres de campos y de archivos de la bandeja, y métricas. No imprime cuerpos, asuntos, valores de campos, adjuntos ni emails, salvo los solicitantes que aparezcan dentro de las diferencias de la evaluación. Con la demo (`npm run demo-intake`):

```
19 mensajes, 11 pedidos
Errores de lectura: 1
  chat/c08.json: autor_desconocido
Pedidos por estado: recibido 9, incompleto 2
Pedidos por tipo: nda 5, proveedor 3, revision_documento 2, desconocido 1
Fusiones: hilo 3, id_en_asunto 1, duplicado 4
Posibles duplicados: 1
  P-0007 con P-0001
Pedidos de datos: 6 (P-0004, P-0005, P-0006, P-0009, P-0010, P-0011)
Derivaciones a Triage: 9
Incompletos al final: P-0009 [plazo], P-0011 [tipo]
Evaluación
  Duplicados: vp 4, fp 0, fn 0, precisión 1.00, recall 1.00
  Posibles duplicados: esperados 1, marcados 1, coinciden 1
  Faltantes al ingresar: vp 8, fp 0, fn 0, precisión 1.00, recall 1.00
  Pedidos: esperados 11, obtenidos 11, diferencias 0
  Errores de lectura: esperados 1, obtenidos 1, coinciden 1
```

- **Mensajes, pedidos y errores de lectura:** cuántos mensajes se leyeron, cuántos pedidos salieron y qué archivos no se pudieron leer, con su motivo.
- **Pedidos por estado y por tipo:** «incompleto» es un pedido al que todavía le faltan campos mínimos al final de la corrida.
- **Fusiones:** mensajes que se sumaron a un pedido existente, por hilo (respuesta al mensaje), por ID en el asunto o el texto (`P-0005`) o por duplicado (mismo pedido por otro canal u otra persona).
- **Posibles duplicados:** pedidos nuevos que se parecen a otro sin llegar a fusionarse; los decide Legales. Se indica el pedido nuevo y el candidato.
- **Pedidos de datos:** pedidos que quedaron incompletos (un hecho `pedido_incompleto` cada vez que cambia lo que falta). El texto que recibe cada solicitante lo arma el módulo de Notificaciones a partir de ese hecho, no el Intake.
- **Derivaciones a Triage:** pedidos completos y de tipo conocido.
- **Incompletos al final:** cada pedido que sigue incompleto y los campos que le faltan.
- **Evaluación:** solo si la bandeja trae `esperado.json`. Compara lo obtenido con lo esperado: duplicados detectados y falsos positivos, faltantes marcados al ingresar, pedidos con diferencias (se listan debajo de «Pedidos») y errores de lectura. Sin `esperado.json` el resumen dice `Sin esperado.json: no se evalúa`.

El reporte de `--salida` es un JSON con el detalle (pedidos con sus campos, fusiones, derivaciones y eventos de auditoría); su forma está en la §3.4 de la spec técnica. Con la misma bandeja siempre sale el mismo JSON.

## Estado persistente (para conectores)

Un conector (por ejemplo, el de Gmail de #14) guarda el estado en un archivo SQLite con `src/intake/store.ts`. El CLI de demo no lo usa.

```ts
import { abrirStore, resolverRutaBase } from './src/intake/store.ts';

const store = abrirStore(resolverRutaBase(process.argv[2])); // o la variable INTAKE_BASE
const desde = store.leerCursor('gmail');                      // string | null
const entradas = store.procesarNuevos({ mensajes, errores, cursores: { gmail: nuevoCursor } });
const { pedidos } = store.leerResultado();
store.cerrar();
```

- `resolverRutaBase(arg)` devuelve `arg` o, si no hay, el valor de `INTAKE_BASE`. **No hay ruta por defecto**: sin ruta, con `''` o con `:memory:` lanza `RutaBaseInvalida`.
- `abrirStore(ruta)` rechaza con `RutaBaseInvalida` las rutas dentro del repo (enlaces simbólicos incluidos), los enlaces simbólicos colgantes y las carpetas que no existen. Un archivo que no es una base del Intake v2 (incluida una base v1, de antes de los índices) da `BaseIncompatible` y no se modifica.
- `procesarNuevos({ mensajes, errores?, cursores? })` devuelve una entrada por mensaje, en orden de procesamiento, y después una por error de lectura: `{ clase: 'procesado', idOrigen, pedidoId }`, `{ clase: 'ya_procesado', idOrigen }` o `{ clase: 'error', archivo, motivo }`.
- `leerResultado()` devuelve el mismo `ResultadoIntake` que `procesarBandeja`; `leerErroresLectura()` devuelve los errores guardados y `leerCursor(fuente)` el cursor o `null`. Un cursor se escribe con `procesarNuevos({ mensajes: [], cursores })`.
- `leerDesde(cursor)` expone los eventos del Intake como hechos del contrato (`FuenteHechos<HechoIntake>`, en `app/src/contrato/`). Con `null` lee desde el principio; devuelve `{ clase: 'ok', hechos, cursor }`, y el `cursor` se guarda para la próxima vez (sin novedades vuelve el mismo). Un cursor mal formado, de otro origen o posterior al último evento da `{ clase: 'cursor_invalido' }`. Los hechos no llevan asunto, cuerpo, valores de campos, adjuntos ni `idOrigen`, y leer no escribe en la base. `mensaje_asociado` lleva el `solicitante` (el email de quien mandó el mensaje): con eso Notificaciones le avisa a esa persona cuando su mensaje se fusionó por duplicado.

**Idempotencia.** Un mensaje cuyo `idOrigen` ya está guardado, o que ya apareció antes en la misma tanda, da `ya_procesado` y no cambia nada.

**Orden y mensajes fuera de orden.** Cada tanda se ordena por `(recibidoEn, idOrigen)` y se procesa después de todo lo guardado; lo guardado no se reprocesa ni se reordena. Un mensaje con fecha anterior al último procesado se asocia igual con los pedidos existentes (por hilo, por ID en el asunto o texto, o por duplicado), y sus eventos llevan su propio `recibidoEn`. **Límite:** la asociación no va hacia atrás. Un mensaje que cita un pedido que todavía no existe, o el original de un hilo que llega después de su respuesta, no se reasocia cuando aparece lo que faltaba.

**Cómo procesa sin cargar la base.** Cada mensaje se resuelve con consultas por índice: si su `idOrigen` ya está guardado, a qué pedido pertenece algún mensaje de su hilo, el pedido del ID que cita y qué pedidos comparten alguna palabra o adjunto con él (las palabras de cada mensaje se guardan en `mensaje_palabras` y los sha256 de cada pedido en `pedido_adjuntos`). Solo se leen enteros los pedidos que pueden superar la revisión. `leerResultado()` sí lee todo, porque arma el reporte.

**Atomicidad.** Cada tanda (mensajes, errores y cursores) queda guardada entera o no queda nada.

**Permisos y datos.** El archivo se crea con permisos `0600` (el modo de un archivo existente no se cambia). **El archivo SQLite contiene el contenido de los mensajes y de los pedidos y tiene que vivir en infraestructura aprobada**, fuera del repo. El `.gitignore` ignora `*.sqlite`, `*.db` y sus archivos auxiliares como segunda barrera.

El conector de Gmail (#14) usa este estado con el cursor `gmail`: ver «Recepción desde Gmail (`legales@`)». Quedan afuera: Pub/Sub (#15), la retención o purga del contenido, el cifrado en reposo y varios procesos escribiendo a la vez.

## Recepción desde Gmail (`legales@`)

### Qué hace

`npm run recibir` lee los mails nuevos de Recibidos de `legales@` con la Gmail API (`history.list` y `messages.get` en formato `raw`), los pasa por el mismo lector que los `.eml` de la bandeja de demo y los guarda en la base del Intake (ver «Estado persistente (para conectores)»). Es solo lectura: pide el scope `gmail.readonly` y no marca, mueve ni responde mails. No envía contenido a ningún servicio: solo habla con Google (`gmail.googleapis.com` y `oauth2.googleapis.com`).

### Qué pedirle a IT

Una sola vez:

- un proyecto de Google Cloud del Workspace con la Gmail API habilitada;
- en Google Auth platform, Branding/Audience **Internal** y un cliente OAuth de tipo **Desktop app**;
- el scope `https://www.googleapis.com/auth/gmail.readonly`, que es restringido pero no requiere verificación de Google en una app interna;
- en Admin console > Security > Access and data control > API controls, que `legales@` pueda autorizar apps internas;
- nada de cuenta de servicio ni delegación de dominio: la app solo lee la casilla `legales@`, autorizada por esa misma cuenta.

IT entrega el client id y el client secret del cliente OAuth.

### Credenciales

Crear el archivo de credenciales **fuera del repo**, por ejemplo `/srv/intake/gmail.json`, con los dos valores que entregó IT, y cerrarle los permisos:

```
{ "clientId": "…", "clientSecret": "…" }
```

```
chmod 600 /srv/intake/gmail.json
```

`npm run autorizar-gmail` le agrega el `refreshToken`. Cada valor también se puede pasar por variable de entorno:

| Variable | Qué es |
|---|---|
| `GMAIL_CLIENT_ID` | client id del cliente OAuth |
| `GMAIL_CLIENT_SECRET` | client secret del cliente OAuth |
| `GMAIL_REFRESH_TOKEN` | refresh token de `legales@` (lo genera `npm run autorizar-gmail`) |
| `GMAIL_CREDENCIALES` | ruta del archivo de credenciales (la opción `--credenciales` gana sobre esta variable) |
| `INTAKE_BASE` | ruta de la base SQLite (la opción `--base` gana sobre esta variable) |

- Cada variable definida y no vacía gana sobre el valor del archivo; el archivo solo se lee si falta alguna.
- **No hay rutas por defecto**: sin `--credenciales` ni `GMAIL_CREDENCIALES` no se busca ningún archivo, y sin `--base` ni `INTAKE_BASE` no hay base.
- Se rechazan el archivo dentro del repo (también por enlace simbólico), lo que no es un archivo regular, los permisos abiertos (pide `chmod 600`) y el JSON inválido. Los mensajes muestran la ruta y nunca el contenido.
- **El archivo es un secreto.** Quien prefiera variables de entorno copia el `refreshToken` a su gestor de secretos y no deja el archivo en disco.

### Autorizar

```
npm run autorizar-gmail -- --cuenta legales@empresa.test --credenciales /srv/intake/gmail.json
```

Con el dominio real del Workspace en lugar de `empresa.test` (`--cuenta legales@<dominio>`). El comando:

1. comprueba la ruta del archivo (fuera del repo) y lee el client id y el client secret (de las variables o del archivo) antes de abrir nada;
2. imprime una URL: hay que abrirla en el navegador, entrar como `legales@` y aceptar. Espera como máximo 5 minutos, escuchando solo en `127.0.0.1` (no abre el navegador solo);
3. comprueba que el acceso concedido sea solo `gmail.readonly` y que la cuenta autorizada sea la de `--cuenta`. **Si la cuenta no coincide, no se guarda nada** (`Autorización fallida: cuenta_distinta`);
4. guarda el refresh token en el archivo, con permisos `0600`, junto al client id y el client secret. El refresh token nunca se imprime.

Termina con `Autorización guardada en /srv/intake/gmail.json (permisos 0600). Ya podés correr npm run recibir.`

### Correr

- Una corrida: `npm run recibir -- --una-vez [--base <ruta>] [--credenciales <ruta>]`, por ejemplo `npm run recibir -- --una-vez --base /srv/intake/intake.sqlite --credenciales /srv/intake/gmail.json`.
- En bucle: `npm run recibir -- --intervalo 60` (de 10 a 3600 s; 60 por defecto). Espera el intervalo después de terminar cada vuelta, sin vueltas solapadas. Se corta con Ctrl+C o SIGTERM y guarda hasta la última tanda completa: una corrida a medias no guarda nada. Una segunda señal mata el proceso. `--intervalo` no va junto con `--una-vez`.
- `--importar <n>` (1–500): lee los `n` mails más recientes de Recibidos. **Solo vale en la primera corrida**, con la base sin cursor de Gmail; con cursor sale con 1. En bucle se aplica solo a la primera vuelta.
- **Primera corrida** (sin `--importar`): no importa el histórico. Guarda el `historyId` actual del buzón como punto de partida y, desde ahí, cada corrida lee solo lo que llegó después.
- Solo se leen los mails de **Recibidos** (`INBOX`). Los enviados, el spam, la papelera y los mails que un filtro saca de Recibidos al llegar no se leen.
- Si el `historyId` guardado venció (Gmail ya no lo acepta), la corrida resincroniza: toma el `historyId` actual, relee los 500 mails más recientes de Recibidos (los ya guardados dan «ya procesado» y no cambian nada) y avisa si había más que ese tope.
- Todos los mails de una corrida y el cursor nuevo se guardan juntos en una sola tanda: si algo falla a mitad, no se guarda nada y la corrida siguiente vuelve a empezar desde el mismo cursor.
- Cada corrida que imprime muestra una línea de informe y después el resumen del estado acumulado de la base (el mismo formato de «Qué muestra el resumen», sin evaluación). En bucle, una vuelta sin mails nuevos no imprime nada. Ejemplo:

  ```
  gmail incremental: historyId 1000 -> 1013; 13 leídos (12 procesados, 0 ya procesados, 1 errores), 0 omitidos
  ```

  El modo es `inicial`, `incremental`, `resincronizacion` o `importacion`; después vienen el `historyId` leído al empezar (`-` si no había) y el guardado. «Leídos» son los mails de Recibidos que pasaron por la tanda: procesados (nuevos), ya procesados (estaban en la base) y errores de lectura (en el resumen salen como `gmail:<id>: sin_remitente`, por ejemplo). «Omitidos» son los mails que aparecieron en el historial pero ya no estaban en Recibidos (enviados, spam, papelera, archivados) o se borraron antes de bajarlos: no se guardan y no son errores. Si la resincronización o la importación llegaron al tope, la línea termina con `; tope alcanzado: puede haber más mensajes sin leer`.
- Un solo proceso `recibir` por base: no hay lock propio entre procesos.
- `recibir` y el servicio app (`app/src/servidor/`, #33) no comparten base. El Intake de app vive en `:memory:` y app no acepta una ruta de base, así que `recibir` escribe solo en la suya (`--base`) y app nunca la abre: nunca hay dos procesos escribiendo la misma base. Cuando app tenga base persistente, el bucle de `recibir` va a correr dentro del proceso de app, como único escritor, y no como un proceso al lado.

### Códigos de salida y errores

| Situación | stdout | stderr | Código |
|---|---|---|---|
| uso inválido | — | `Uso: npm run recibir -- [--una-vez] [--intervalo <segundos>] [--base <ruta>] [--credenciales <ruta>] [--importar <n>]` | 1 |
| base, credenciales o `--importar` con cursor | — | el mensaje del problema (por ejemplo, la falta de `INTAKE_BASE` o las variables `GMAIL_…` que faltan) | 1 |
| `--una-vez` terminada | línea de informe y resumen | — | 0 |
| error transitorio en bucle (`red`, `cuota_o_servidor`, `cuota_diaria`) | — | `<mensaje del error>; se reintenta en <intervalo> s` | sigue |
| error que corta (cualquier error con `--una-vez`, o uno no transitorio en bucle) | lo ya impreso | el mensaje del error | 1 |
| Ctrl+C o SIGTERM | lo ya impreso y `Corte: se guardó hasta la última tanda completa` | — | 0 |
| `autorizar-gmail` correcto | `Abrí esta URL en el navegador e iniciá sesión con <cuenta> (espera máxima: 5 minutos):`, la URL y `Autorización guardada en <ruta> (permisos 0600). Ya podés correr npm run recibir.` | — | 0 |
| `autorizar-gmail` falla | lo ya impreso | `Autorización fallida: <código>` o el mensaje del problema con las credenciales | 1 |

- Los errores de Gmail son `Gmail: <código>`, más ` (HTTP <estado>)` si hubo respuesta. Códigos: `red`, `cuota_o_servidor` y `cuota_diaria` (transitorios), `no_autorizado`, `refresh_invalido`, `permiso` y `http`. Los fallos de red, los 429, los 500, 502, 503 y 504 y los 403 por límite de frecuencia se reintentan hasta 5 veces con esperas de 1, 2, 4 y 8 s antes de dar el error.
- `Gmail: refresh_invalido` significa que el refresh token ya no sirve (se revocó, se cambió la contraseña o venció): volver a correr `npm run autorizar-gmail`.
- Un error que el programa no espera se muestra como `Error inesperado: <nombre>` y, si tiene, su código de sistema.
- Para revocar el acceso: en la cuenta de Google de `legales@` (Seguridad > Apps de terceros con acceso), o borrando el cliente OAuth en Cloud Console. Después, borrar el archivo de credenciales.

### Privacidad

La consola y los errores muestran solo IDs, `historyId`, cantidades, códigos y rutas. Nunca asuntos, cuerpos, adjuntos, valores de campos ni tokens. De Gmail solo se usan el `id`, las etiquetas, el `raw` y el `historyId`; el contenido del `raw` va a la base, que tiene que vivir en infraestructura aprobada (ver «Estado persistente (para conectores)»). El access token vive solo en memoria y el refresh token solo en las variables o en el archivo `0600`.

## Supuestos a validar con Legales

Estos valores son un punto de partida calibrado con la bandeja de demo; no se midieron con mensajes reales.

**Campos mínimos por tipo** (`src/intake/validar.ts`):

| Tipo | Campos mínimos |
|---|---|
| NDA | `contraparte`, `proposito` |
| Contrato con proveedor | `contraparte`, `proposito`, `objeto_servicio`, `plazo` |
| Revisión de documento | `contraparte`, `proposito`, `documento_adjunto` (al menos un adjunto) |
| Desconocido | `tipo` (no se puede completar sin saber qué se pide) |

**Detección de duplicados** (`src/intake/similitud.ts`). La confianza de que un mensaje sea un duplicado de un pedido es `min(1, 0,5·texto + 0,3·contraparte + 0,2·adjunto)`: `texto` es la similitud de palabras (Jaccard), `contraparte` vale 1 si las dos contrapartes coinciden y `adjunto` vale 1 si comparten un archivo (mismo SHA-256). Se descarta (0) si los tipos son conocidos y distintos o si las contrapartes son distintas. **La fecha no cuenta:** el mismo pedido se fusiona aunque llegue meses después del original, también si ese pedido ya se derivó a Triage.

| Constante | Valor | Uso |
|---|---|---|
| `PESO_TEXTO` | 0,5 | peso de la similitud del texto |
| `PESO_CONTRAPARTE` | 0,3 | peso de la misma contraparte |
| `PESO_ADJUNTO` | 0,2 | peso del mismo adjunto |
| `UMBRAL_FUSION` | 0,5 | desde acá se fusiona con el pedido existente |
| `UMBRAL_REVISION` | 0,35 | desde acá y por debajo de la fusión: pedido nuevo con posible duplicado |

Con la demo, los cuatro duplicados dan confianzas de 0,633, 0,65, 0,7 y 0,717 (`m11`, diez días después de `m02`; se fusionan) y el posible duplicado de `m07` da 0,436. La demo no hizo falta recalibrar: los valores son los de la spec técnica (§5.6).

## Pendiente

- La bandeja de demo simula el buzón y el canal con archivos. La recepción real del buzón `legales@` (Google Workspace) se divide en tres issues:
  [#13](https://github.com/ram4-dev/legales-pedidos/issues/13) estado persistente en SQLite y procesamiento incremental (hecho, ver «Estado persistente (para conectores)»),
  [#14](https://github.com/ram4-dev/legales-pedidos/issues/14) lectura desde Gmail por historial con OAuth de `legales@` (solo lectura) (hecho, ver «Recepción desde Gmail (`legales@`)») y
  [#15](https://github.com/ram4-dev/legales-pedidos/issues/15) avisos por Pub/Sub pull y renovación del watch (hecho como ciclo simulado en `src/intake/fuentes/gmail-avisos.ts`: sin conexión a Google ni integración en `recibir`, la integración real queda fuera de alcance). La bandeja de demo sigue siendo la base de los tests: ningún test usa mails reales.
- El canal de chat real sigue simulado con archivos.
- Validar con Legales los campos mínimos y los umbrales de duplicados con mensajes reales.
