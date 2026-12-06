---
task: issue-23-notificaciones-auditoria-metricas
type: spec-funcional
precedencia: 03-design-discussion-notificaciones-auditoria-metricas.md > 02-research-notificaciones-auditoria-metricas.md > ticket.md
---

# Spec funcional · notificaciones, auditoría y métricas

Qué puede observar quien usa los tres módulos nuevos de `app/src/` (un integrador de la aplicación, #24 o una persona que mire un informe) y quien mantiene el repo. No hay UI: no aplican anchos de pantalla. Las firmas exactas, los archivos y la tabla CA → test están en `05-spec-tecnica-notificaciones-auditoria-metricas.md`; las decisiones D1–D19, en `03-design-discussion-notificaciones-auditoria-metricas.md`.

Nombres usados abajo:
- **hecho**: `HechoIntake`, `HechoGestor` o `HechoPermisos` del contrato (`app/src/contrato/`). Nunca llevan contenido de contratos.
- **fuente**: un `FuenteHechos<H>` (el Intake, el Gestor de #21 o la API de #22). Los módulos solo la leen.
- **cursor propio**: cada módulo guarda su cursor por origen. Ninguno comparte ni toca el de otro.
- **`sincronizar()`**: lee lo nuevo de las fuentes y lo aplica. Los tres módulos lo tienen y devuelve un `ResultadoSync`: `{ clase: 'ok', nuevos }`, `{ clase: 'cursor_invalido', origen }` o `{ clase: 'hecho_invalido', origen }`. `nuevos` es la cantidad de hechos que no se habían visto.
- **bandeja**: la lista de notificaciones de `crearNotificaciones(...)`. Es ficticia: no envía nada.
- **escena de notificaciones / de métricas / trampa**: conjuntos de hechos ficticios de los tests (05 §6): 23, 81 y 27 hechos. Los números de abajo salen de esas escenas.

## Criterios de aceptación

### Lectura y sincronización (los tres módulos)

**CA-N1 · Primera lectura y lecturas siguientes.**
Dado un módulo recién creado y fuentes con hechos, cuando se llama `sincronizar()` por primera vez, entonces:
- pide a cada fuente que le toca `leerDesde(null)` (todo desde el principio), aplica los hechos y devuelve `{ clase: 'ok', nuevos: n }` con `n` igual a la cantidad de hechos leídos;
- la siguiente llamada pide `leerDesde(<último cursor leído de ese origen>)` y, sin novedades, devuelve `{ clase: 'ok', nuevos: 0 }` y deja todo igual;
- con una fuente vacía el cursor sigue en `null` y el resultado es `{ clase: 'ok', nuevos: 0 }`;
- las **notificaciones** leen solo Intake y Gestor (nunca piden nada a la fuente de permisos y no necesitan recibirla); **auditoría** y **métricas** leen los tres orígenes;
- `leerNuevos` (la función de `app/src/lectura/`) lee los orígenes en el orden pedido y devuelve los hechos separados por origen y los cursores nuevos.

**CA-N2 · Releer no duplica: idempotente por cursor y `requestId`.**
Dado el mismo conjunto de hechos, cuando se lee en una sola tanda, en tandas de a un hecho (agregando a la fuente y sincronizando cada vez), o se repite `sincronizar()` varias veces seguidas, entonces la bandeja, las entradas de auditoría y los indicadores son idénticos en los tres casos.
Además, si un hecho del Gestor reaparece con otro cursor pero con el mismo `pedidoId` y `requestId` (el productor lo re-emitió), entonces no genera otra notificación, ni otra entrada, ni se cuenta de nuevo en las métricas, y no suma a `nuevos`. Los hechos del Intake y de permisos se identifican por su `id`.
La clave de un hecho es `id` para Intake y permisos, y `gestor|<pedidoId>|<requestId>` para el Gestor.

**CA-N3 · `cursor_invalido` no confirma nada ni se reinicia solo.**
Dado un módulo que ya leyó y una fuente que perdió datos (un cursor guardado queda posterior a su último hecho), cuando se llama `sincronizar()`, entonces devuelve `{ clase: 'cursor_invalido', origen }` con el origen que falló, **no** aplica ningún hecho nuevo (ni de los otros orígenes), no cambia ningún cursor y no cambia la salida. La llamada siguiente vuelve a pedir desde los mismos cursores, así que mientras la fuente siga rota repite el mismo resultado (falla ruidosa). No hay operación para reiniciar un cursor.

**CA-N4 · `hecho_invalido` no confirma nada y no repite el hecho.**
Dada una fuente que devuelve un hecho con `origen` distinto del de la fuente, con un `id` que no es un cursor de ese origen, con `en` que no es una fecha o con una `accion` que el contrato no define para ese origen, cuando se llama `sincronizar()`, entonces devuelve `{ clase: 'hecho_invalido', origen }`, no confirma nada (cursores ni salida, incluidos los hechos válidos de la misma tanda y de los otros orígenes), y el resultado no contiene ningún valor del hecho rechazado (solo `clase` y `origen`).

**CA-N5 · Una sincronización a la vez y fallo de la fuente.**
- Dado un `sincronizar()` en curso, cuando se llama de nuevo antes de que termine, entonces devuelve la misma promesa y la fuente recibe una sola lectura por origen.
- Dada una fuente cuyo `leerDesde` rechaza, cuando se llama `sincronizar()`, entonces la promesa rechaza con ese mismo error, no se confirma nada, y una llamada posterior (con la fuente ya sana) funciona y devuelve lo mismo que habría devuelto sin el fallo.

### Notificaciones

**CA-N6 · «Faltan datos» al solicitante, con el mismo ID de pedido.**
Dado un hecho `pedido_incompleto` del Intake, cuando se sincroniza, entonces la bandeja tiene una notificación por cada solicitante que el Intake tenía dado de alta para ese pedido hasta ese hecho (en el orden del cursor del Intake): `motivo: 'faltan_datos'`, `estado: 'incompleto'`, `faltan` (la lista del hecho), `pedidoId` (el mismo del Intake), `para` (el email del solicitante tal cual lo dio el Intake), `en` (el del hecho) y `hechoId` (el `id` del hecho). Los solicitantes salen de `pedido_creado.solicitante` y `solicitante_agregado.solicitante`, sin repetir emails. Un solicitante agregado después del hecho no recibe esa notificación.
Con la escena de notificaciones (05 §6.2): `intake:2` notifica solo a `laura.gomez@empresa.test` (`faltan: ['contraparte']`) e `intake:6` a laura y a `sofia.paz@empresa.test` (`faltan: ['plazo']`).

**CA-N7 · «Tomado» y «completado» al solicitante; lo demás no notifica.**
Dado un hecho `tomado` o `completado` del Gestor, cuando se sincroniza, entonces hay una notificación por cada solicitante con alta (`en` del hecho de alta) anterior o igual al `en` del hecho del Gestor, con `motivo` `tomado` (`estado` = el `a` del hecho) o `completado` (`estado: 'completado'`), `pedidoId`, `para`, `en` y `hechoId` del hecho del Gestor. Solo se usan los solicitantes del mismo `pedidoId`.
Ningún otro hecho genera notificación: del Gestor, `ingresado`, `ruta_asignada`, `escalado`, `datos_pedidos`, `version_subida` y `listo`; del Intake, todos menos `pedido_incompleto`. Un segundo `tomado` del mismo pedido (otra persona, otro `requestId`) genera otra notificación: es otro cambio real.
Con la escena de notificaciones: `gestor:3` (`tomado`, estado `en_plantilla`) y `gestor:6` (`completado`) notifican a laura y a sofia; `gestor:9` (`tomado`, `P-0201`, estado `en_redaccion`) notifica solo a `martin.ruiz@empresa.test`. En total la bandeja tiene 8 notificaciones.

**CA-N8 · Hecho del Gestor sin solicitante conocido: no queda en silencio.**
Dado un hecho `pedido_incompleto`, `tomado` o `completado` de un pedido que no tiene ningún solicitante en los hechos del Intake leídos, cuando se sincroniza, entonces no hay notificación y el resultado incluye `sinDestinatario` con la cantidad de esos hechos nuevos. Releer no lo vuelve a contar. Cuando no hay ninguno, el resultado no trae la clave `sinDestinatario`.
Con la escena de notificaciones, el primer `sincronizar()` devuelve `{ clase: 'ok', nuevos: 20, sinDestinatario: 1 }` (el `tomado` `gestor:12` de `P-0202`) y el segundo `{ clase: 'ok', nuevos: 0 }`.

**CA-N9 · La bandeja es ficticia, ordenada y de solo lectura.**
Dada la bandeja, entonces:
- `bandeja()` devuelve una copia congelada (el array y cada notificación, con su `faltan`) en el orden `(instante de en, origen, número del cursor del hecho, para)`; antes de sincronizar es `[]`;
- el objeto devuelto por `crearNotificaciones` expone solo `sincronizar` y `bandeja`: no hay operación de enviar, marcar enviada, editar ni borrar, y el módulo no importa nada que pueda enviar (CA-N26);
- cada notificación tiene exactamente las claves `hechoId`, `pedidoId`, `para`, `en`, `motivo`, `estado` y, solo en `faltan_datos`, `faltan`. Sin `texto`, asunto, cuerpo, responsable ni valores de campos;
- el `en` es el del hecho, no el reloj: dos corridas con los mismos hechos dan la misma bandeja.

### Auditoría

**CA-N10 · Una entrada por hecho, sin contenido ni datos de más.**
Dado un hecho de cualquiera de los tres orígenes, cuando se sincroniza, entonces `entradas()` tiene una entrada con `id` (el del hecho), `origen`, `en`, `pedidoId`, `quien` y `accion`; las del Gestor además `de` y `a`. `quien` es: en el Gestor, el `actor` del hecho (`{ clase: 'usuario', id }` o `{ clase: 'modulo', modulo }`); en permisos, `{ clase: 'usuario', id }` o `{ clase: 'sin_identificar' }` si `usuario` es `null`; en el Intake siempre `{ clase: 'modulo', modulo: 'intake' }`.
Las entradas no llevan emails de solicitantes, `requestId`, `faltan`, `completados`, `candidato`, `confianza`, `canal`, `tipo`, `motivo` ni `ruta`: la auditoría responde «qué pasó, a qué pedido, quién y cuándo», no el detalle. Con la escena de notificaciones (23 hechos) hay 23 entradas, una por hecho.

**CA-N11 · Orden total y filtro por pedido.**
Dadas las entradas, entonces:
- están ordenadas por `(instante de en, origen en el orden intake, gestor, permisos, número del cursor)`, aunque los hechos hayan llegado en otro orden o en otras tandas (por ejemplo, los del Gestor después de los de permisos). Con la escena de notificaciones, el orden es el de la lista de 05 §6.2;
- `entradas({ pedidoId: 'P-0004' })` devuelve solo las de ese pedido (14 entradas), `entradas({ pedidoId: 'P-0201' })` 6 y `entradas({ pedidoId: 'P-0202' })` 3, cada una en el mismo orden total; el filtro es igualdad exacta (`'P-004'` o `'P-00'` no devuelven nada, ni un pedido que no existe);
- `entradas()` y `entradas({})` devuelven todas.

**CA-N12 · Solo agregar.**
Dada la auditoría, entonces:
- el objeto expone exactamente `sincronizar` y `entradas`: no hay forma de editar, borrar ni reemplazar una entrada;
- lo que devuelve `entradas()` está congelado (el array, cada entrada y su `quien`): `push`, asignar un campo o borrarlo lanzan `TypeError`;
- tras intentar mutar, una lectura nueva conserva todas las entradas anteriores sin cambios, y tras otra `sincronizar()` con hechos nuevos las entradas anteriores siguen y solo se suman las nuevas.

### Métricas

Las definiciones exactas (y su texto para `metricas/README.md`) están en 05 §7. Los valores de abajo son los de la **escena de métricas** (05 §6.3): 81 hechos (26 del Intake, 47 del Gestor, 8 de permisos). Tiempos en milisegundos (`N min` = `N × 60000`). Mediana: valor central, o promedio de los dos centrales si la cantidad es par. p90: el valor en la posición `ceil(0,9·n)` de la lista ordenada (con `n = 1`, ese mismo valor). Sin muestras: `null`, no cero.

**CA-N13 · Tiempo de ciclo y tiempo en cola por ruta (mediana y p90).**
Dada la escena de métricas, cuando se calcula, entonces:

| Ruta | `cicloPorRuta` (n, mediana, p90) | `colaPorRuta` (n, mediana, p90) |
|---|---|---|
| `plantilla` | 4, 150 min, 240 min | 5, 20 min, 40 min |
| `redaccion` | 2, 500 min, 600 min | 2, 60 min, 90 min |
| `revision_especializada` | 2, 200 min, 300 min | 2, 50 min, 60 min |

Reglas que esos números ejercitan: el ciclo va de `ingresado` a `completado` y se agrupa por la **ruta final** (un pedido de plantilla que se escaló cuenta en `revision_especializada`); la cola va de `ruta_asignada` o `escalado` hasta el **primer** `tomado` siguiente, en la ruta de esa cola (el pedido escalado aporta una cola a `plantilla` y otra a `revision_especializada`; un segundo `tomado` no cuenta); las colas todavía abiertas no entran; un pedido `completado` sin `ingresado` o sin ruta no entra en el ciclo.

**CA-N14 · Porcentaje resuelto por plantilla.**
Dada la escena de métricas, entonces `resueltosPorPlantilla` es `{ numerador: 4, denominador: 8, porcentaje: 50 }`: completados cuya ruta final es `plantilla` (no escalados) sobre completados con ruta conocida. El completado sin ruta no cuenta en ninguno de los dos.

**CA-N15 · Porcentaje de incompletos al ingresar.**
Dada la escena de métricas, entonces `incompletosAlIngresar` es `{ numerador: 3, denominador: 10, porcentaje: 30 }`: pedidos con `pedido_creado` que tuvieron algún `pedido_incompleto`, sobre pedidos con `pedido_creado`. Un pedido con dos `pedido_incompleto` (la escena tiene uno) cuenta una vez.

**CA-N16 · Duplicados detectados.**
Dada la escena de métricas, entonces `duplicadosDetectados` es `2` (hechos `posible_duplicado`). Releer o repetir los hechos no lo aumenta.

**CA-N17 · Porcentaje de escalamientos.**
Dada la escena de métricas, entonces `escalamientos` es `{ numerador: 1, denominador: 5, porcentaje: 20 }`: pedidos escalados sobre pedidos con alguna vez `ruta_asignada = plantilla` (más los escalados, para no pasar de 100 %).

**CA-N18 · Accesos denegados.**
Dada la escena de métricas, entonces `accesosDenegados` es `{ numerador: 2, denominador: 8, porcentaje: 25 }`: `acceso_denegado` sobre `acceso_permitido + acceso_denegado`. Un `acceso_denegado` con `usuario: null` cuenta igual.

**CA-N19 · Completados por persona por semana.**
Dada la escena de métricas, entonces `completadosPorPersonaSemana` es, en este orden (semana, luego usuario; la semana es el lunes UTC `YYYY-MM-DD` del `completado.en`):

| semana | usuario | completados |
|---|---|---|
| `2026-11-30` | `carla` | 1 |
| `2026-12-07` | `carla` | 2 |
| `2026-12-07` | `julia` | 1 |
| `2026-12-07` | `pablo` | 2 |
| `2026-12-07` | `tomas` | 2 |
| `2026-12-14` | `julia` | 1 |

Cuenta el primer `completado` de cada pedido cuando lo hizo una persona (no un módulo); no depende de `ingresado` ni de la ruta (el completado sin ruta de la escena aparece en `2026-11-30`; el domingo `2026-12-06` cae en esa semana).

**CA-N20 · Sin datos: `null`, no cero.**
Dadas métricas recién creadas (o sincronizadas con fuentes vacías), cuando se calcula, entonces `completadosPorPersonaSemana` es `[]`, cada ruta de `cicloPorRuta` y `colaPorRuta` es `{ n: 0, medianaMs: null, p90Ms: null }`, cada proporción es `{ numerador: 0, denominador: 0, porcentaje: null }` y `duplicadosDetectados` es `0`. La función `resumir` da `mediana([1,2,3,4]) = 2,5`, `p90([1…10]) = 9`, `p90([7]) = 7` y, para `[]`, `null`.

**CA-N21 · `calcular()` es puro.**
Dado el mismo estado, cuando se llama `calcular()` dos veces, entonces devuelve valores iguales en objetos distintos (cambiar uno no afecta al otro ni a las métricas), y no lee el reloj (el módulo no usa `Date.now()` ni `new Date()` sin argumentos: CA-N26). `sincronizar()` entre dos `calcular()` es lo único que cambia el resultado.

### Documentación

**CA-N22 · Cada indicador tiene su definición escrita.**
Dado `metricas/README.md`, entonces conserva las listas actuales de «Capacidad» y «Calidad» y suma una sección «Cómo se calcula» con una fila por cada clave de `Indicadores` (los 8 nombres exactos entre acentos graves: `completadosPorPersonaSemana`, `cicloPorRuta`, `colaPorRuta`, `resueltosPorPlantilla`, `incompletosAlIngresar`, `duplicadosDetectados`, `escalamientos`, `accesosDenegados`), qué hechos usa y la regla de mediana, p90, `null` y semana. Un test comprueba que cada clave que devuelve `calcular()` aparece en esa sección, y los CA-N13 a CA-N19 son el test de cada definición con números.

**CA-N23 · Lo que no se puede calcular queda listado con el motivo.**
Dado el módulo de métricas, entonces `PENDIENTES` (lista exportada) tiene una entrada `{ indicador, motivo }` por cada indicador de las listas del README que los hechos no permiten calcular, con motivo no vacío, y `metricas/README.md` los lista en una sección «Todavía no se calcula» con el mismo nombre. Los nombres son: `consultas_en_que_quedo`, `pedidos_fuera_de_legales`, `trabajo_duplicado_real`, `retrabajo`, `revision_por_muestreo`, `desvios_de_plantillas`, `incidentes_de_acceso_indebido`, `accesos_denegados_correctamente`, `linea_de_base`. Cada punto de las listas originales del README queda cubierto por un indicador calculado o por un pendiente (el test lo recorre). La sección «Pendiente» del README conserva solo la línea de base.

**CA-N24 · Los documentos del repo reflejan los módulos.**
Dado el repo, entonces:
- el `README.md` raíz ubica `src/lectura/` y los tres módulos en «Estructura del repo», y la fila «Notificaciones, auditoría, métricas» de «Piezas» ya no dice «Pendiente»;
- `app/README.md` explica `src/lectura/`, `crearNotificaciones`, `crearAuditoria`, `crearMetricas`, `sincronizar`, que viven en memoria y que no envían nada;
- `docs/decisiones.md` marca «Auditoría de solo agregar» y «Logs y notificaciones sin contenido» como «Hecho en la app (en memoria)».

### Privacidad (área de riesgo alto)

**CA-N25 · Ninguna salida tiene contenido: test con mensajes trampa.**
Dada la escena trampa (05 §6.4: cubre las 7 acciones del Intake, las 8 del Gestor y las 2 de permisos, y **cada hecho trae en el objeto** `asunto`, `cuerpo`, `campos`, `adjuntos`, `texto`, `idOrigen`, `detalle` y `extra`, con valores `TRAMPA_*`, más `requestId`, `candidato` y `confianza` marcados), cuando los tres módulos sincronizan, entonces en **todas** las salidas (`bandeja()`, `entradas()` con y sin filtro, `calcular()`, `PENDIENTES` y los `ResultadoSync` de los tres):
- el `JSON.stringify` no contiene `TRAMPA`, y ninguna salida tiene una clave de `CLAVES_CONTENIDO` ni `detalle` ni `extra`;
- las claves de cada objeto son exactamente las del tipo (lista cerrada: 05 §6.4);
- las auditorías y métricas no contienen `@` (los emails de solicitantes solo salen como `para` de la bandeja);
- las salidas no están vacías (el test no pasa por vacío);
- un hecho inválido con valores `TRAMPA_*` produce un resultado con solo `clase` y `origen`.

**CA-N26 · Reglas de código de los módulos nuevos.**
Dados los archivos de `app/src/lectura/`, `app/src/notificaciones/`, `app/src/auditoria/` y `app/src/metricas/`, entonces:
- solo importan `./x.ts` de su propia carpeta, `../contrato/index.ts` y, los tres módulos, `../lectura/index.ts`; `lectura/` no importa a ningún módulo y ningún módulo importa a otro; ni `node:*` ni paquetes ni `import()` dinámico ni `require`;
- no contienen `any`, `TODO`, `enum` ni `namespace` (como palabras);
- no escriben logs ni leen el entorno (`console`, `process`), no leen el reloj (`Date.now`, `new Date()` sin argumento) ni usan azar (`Math.random`);
- cada carpeta tiene un `index.ts`.

### Verificación

**CA-N27 · Los comandos del perfil pasan.**
Dado el repo con los cambios, cuando se corre `cd intake && npm run typecheck && npm test && cd ../app && npm run typecheck && npm test`, entonces termina con código 0, sin saltar ni modificar los tests existentes. Los cambios no tocan `app/src/contrato/`, `app/test/contrato/`, `intake/`, `docs/issue-workflow.md` ni `.github/`.

## Errores y estados vacíos

| Situación | Resultado observable |
|---|---|
| Fuente vacía | `{ clase: 'ok', nuevos: 0 }`; `bandeja()` y `entradas()` son `[]`; indicadores en `null`/0 (CA-N1, CA-N20) |
| Cursor propio posterior al último de la fuente | `cursor_invalido` con el origen; nada cambia (CA-N3) |
| Hecho con origen, id, fecha o acción fuera del contrato | `hecho_invalido` con el origen; nada cambia; el hecho no se repite (CA-N4) |
| La fuente rechaza la lectura | `sincronizar()` rechaza con ese error; nada cambia (CA-N5) |
| Hecho del Gestor de un pedido sin solicitante conocido | Sin notificación; `sinDestinatario` (CA-N8) |
| Dos `sincronizar()` solapadas | La segunda recibe la promesa de la primera (CA-N5) |
| Filtro por un pedido que no existe | `entradas({ pedidoId: 'P-9999' })` es `[]` (CA-N11) |

## Qué queda afuera

- Enviar nada (correo, chat, push) y «marcar enviada». Persistir bandeja, auditoría o cursores: viven en memoria y se pierden al reiniciar.
- Cambiar el contrato, el Intake, el Gestor (#21) o la API de permisos (#22); exponer los avisos del Intake como hechos.
- Notificar `escalado`, `listo`, `datos_pedidos` o `version_subida` (D5; `datos_pedidos` queda como seguimiento).
- Reiniciar un cursor tras `cursor_invalido` (D8). Reintentos automáticos.
- Un tablero o una pantalla de métricas; la línea de base del circuito actual.
- Los indicadores de CA-N23: se listan, no se calculan.
- Leer contenido de contratos, bases de los módulos o el reloj.
