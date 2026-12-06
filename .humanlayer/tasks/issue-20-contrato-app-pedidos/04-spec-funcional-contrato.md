---
task: issue-20-contrato-app-pedidos
type: spec-funcional
precedencia: 03-design-discussion-contrato.md > 02-research-contrato.md > ticket.md
---

# Spec funcional · contrato de la app de pedidos

Qué tiene que poder observar quien usa el contrato: los módulos que vienen después (#21 Triage y Gestor, #22 API de permisos, #23 notificaciones, auditoría y métricas, #24 front), el Intake y quien prepara o verifica el repo. No hay UI: no aplican anchos de pantalla.

Nombres usados abajo (las firmas exactas están en `05-spec-tecnica-contrato.md`):
- **contrato**: `app/src/contrato/`, importado con `app/src/contrato/index.ts`.
- **usuarios ficticios** (D12): solicitantes `laura`, `ana` y `sofia` (Compras), `martin` y `diego` (Comercial); Legales `carla` y `pablo` (plantilla), `julia` (redacción) y `tomas` (revisión especializada); otro empleado `beto`. Todos con email `@empresa.test`.
- **`decidir`**: la función pura que aplica un comando del Gestor a un pedido y devuelve `aplicado`, `sin_cambio` o `error`.
- **`camposVisibles`**: la función pura de «Qué ve cada uno». Si devuelve `[]`, la API responde 404.

## Criterios de aceptación

### Estructura, perfil y documentación

**CA-C1 · Paquete `app/`.**
Dado un clon limpio del repo, cuando se corre `cd app && npm ci && npm run typecheck && npm test`, entonces los tres pasos terminan con código 0. `app/package.json` es ESM (`"type": "module"`), pide Node `>=26`, no tiene `dependencies` y sus `devDependencies` son exactamente las de `intake/` (`typescript 7.0.2`, `@types/node 26.6.11`). Existen `app/package-lock.json` y `app/.gitignore` con `node_modules/`.

**CA-C2 · Perfil de `docs/issue-workflow.md`.**
Dado el perfil rstack, cuando un agente lo lee, entonces:
- `preparar` dice `cd intake && npm ci && cd ../app && npm ci`;
- `verificar` dice `cd intake && npm run typecheck && npm test && cd ../app && npm run typecheck && npm test`, y de punta a punta `cd intake && npm start`;
- `probar la PR` dice `gh pr checkout <PR> && (cd intake && npm ci && npm test && npm start) && (cd app && npm ci && npm test)`;
- una fila `paquetes` dice que cada paquete nuevo (`api-permisos/`, `front/`) tiene `"type": "module"`, `package-lock.json`, `npm ci`, `npm run typecheck` y `npm test`, y que la PR que lo crea lo suma a `preparar`, `verificar` y `probar la PR`. Los módulos nuevos dentro de `app/src/` no tocan el perfil.

**CA-C3 · Dónde vive cada módulo.**
Dado el repo, cuando alguien busca dónde va su módulo, entonces:
- la sección «Estructura del repo» del `README.md` raíz lista `app/` con `src/contrato/` (#20), `src/triage/` y `src/gestor/` (#21), `src/notificaciones/`, `src/auditoria/` y `src/metricas/` (#23), `api-permisos/` como paquete aparte que importa el contrato (#22) y `front/` (#24);
- `app/README.md` explica qué exporta el contrato (`leerDesde`, `decidir`, `camposVisibles`, datos ficticios `empresa.test`), cómo lo importa un paquete hermano (`../../app/src/contrato/index.ts`) y que el contrato no importa nada fuera de su carpeta;
- `intake/README.md`, en «Estado persistente (para conectores)», documenta `leerDesde(cursor)`, el `cursor_invalido` y que los hechos no llevan asunto, cuerpo, valores de campos, adjuntos ni `idOrigen`.

### Reglas de la interfaz

**CA-C4 · El contrato está aislado.**
Dado cualquier archivo `.ts` de `app/src/contrato/`, cuando se revisan sus imports, entonces solo importa archivos de la misma carpeta (`./x.ts`): ni `node:*`, ni paquetes, ni `..`. `index.ts` re-exporta todos los demás archivos de la carpeta.

**CA-C5 · Sin `any`, `TODO`, `enum` ni `namespace`.**
Dados los archivos de `app/src/contrato/` e `intake/src/hechos.ts`, cuando se buscan las palabras `any`, `TODO`, `enum` y `namespace`, entonces no aparecen.

**CA-C6 · Uniones cerradas, nada de `string` suelto ni booleanos combinados.**
Dado el typecheck de `app/`:
- un valor fuera del conjunto no compila en `Ruta`, `EstadoGestor`, `EstadoPedido`, `Area`, `Rol`, `Origen`, `Faltante`, `RolSobrePedido`, `CampoVisible`, el `tipo` de `ComandoGestor`, la `clase` de `Decision`, `LecturaHechos` y `ResultadoSubida`, y el `error` de `ErrorGestor`;
- no compilan: un `PedidoGestor` en `completado` sin `responsable`, uno en `en_triage` con `responsable` o con `ruta`, una persona de Legales sin `tarea`, un solicitante con `area: 'otra'`, un `ComandoGestor` sin `requestId`, un hecho (del Intake, del Gestor o de permisos) con `cuerpo`, `asunto`, `campos`, `adjuntos`, `texto` o `idOrigen`, y un `LinkInterno` que empieza con `https://`;
- ningún tipo del contrato tiene un campo `boolean`.

**CA-C7 · Las listas en tiempo de ejecución coinciden con las uniones.**
Dadas las constantes `RUTAS`, `ESTADOS_EN_RUTA`, `ESTADOS_GESTOR`, `ESTADOS_PEDIDO`, `NOMBRES_CAMPO` y `TIPOS_COMANDO`, cuando un test las recorre, entonces no tienen repetidos, `ESTADOS_PEDIDO` son los 2 estados del Intake más los 6 del Gestor, y `RUTA_DE` y `ESTADO_DE` son inversas en las 3 rutas.

**CA-C8 · El vocabulario tiene un solo dueño.**
Dado `intake/src/tipos.ts`, cuando se lee, entonces `Canal`, `TipoPedido`, `TipoConocido`, `EstadoIntake`, `MotivoFusion`, `NombreCampo` y `AccionAuditoria` se re-exportan desde `app/src/contrato/vocabulario.ts` y no se redefinen. Un valor que el contrato no acepta (por ejemplo, `Canal = 'fax'`) falla en `cd intake && npm run typecheck`, y `cd intake && npm ci` alcanza para typecheck y tests (el contrato no necesita `app/node_modules`).

### Datos ficticios

**CA-C9 · Usuarios y roles.**
Dado `USUARIOS`, cuando un test lo recorre, entonces hay 10 usuarios con `id` y `email` únicos, todos los emails terminan en `@empresa.test`, hay 3 solicitantes de Compras y 2 de Comercial, 4 personas de Legales (2 en plantilla, 1 en redacción y 1 en revisión especializada) y 1 empleado de otra área. `usuarioPorId('carla')` devuelve a carla y `usuarioPorId('nadie')` devuelve `undefined`.

**CA-C10 · Fichas y hechos de ejemplo.**
Dados `FICHAS` y `HECHOS_EJEMPLO`:
- hay una ficha por cada estado de `ESTADOS_PEDIDO`, con IDs `P-0001`…`P-0008` distintos; las de `recibido`, `incompleto` y `en_triage` no tienen responsable; las de `listo_para_entrega` y `completado` tienen una persona de Legales; la de `en_revision_especializada` está en cola (`responsable: null`); solo la de `incompleto` tiene `falta` no vacía; todos los `solicitantes` son emails de solicitantes de `USUARIOS`;
- los hechos de ejemplo cubren los tres orígenes. Dentro de cada origen, los `id` son cursores válidos de ese origen, contiguos desde 1 y con `en` creciente. Ningún hecho tiene claves de contenido. Los del Intake tienen exactamente las claves de su acción, y en los del Gestor el `de` de cada hecho es el `a` del anterior (el primero, `null`).

### Canal de hechos

**CA-C11 · Formato del cursor.**
Dado `cursor(origen, n)`:
- `cursor('intake', 7)` es `'intake:7'`, y `numeroDeCursor('intake', 'intake:7')` es `7`;
- `numeroDeCursor` devuelve `undefined` para `''`, `'intake'`, `'intake:'`, `'intake:0'`, `'intake:-1'`, `'intake:1.5'`, `'intake:07'`, `'intake: 7'`, un número mayor que `Number.MAX_SAFE_INTEGER` y un cursor de otro origen (`'gestor:3'` leído como `intake`);
- `cursor` con un `n` que no es entero ≥ 1 lanza `RangeError`. Es un error de programación del productor, no un resultado de dominio.

**CA-C12 · El Intake expone sus hechos desde el principio.**
Dado un Store del Intake:
- con la base vacía, `leerDesde(null)` devuelve `{ clase: 'ok', hechos: [], cursor: null }`;
- con eventos guardados, devuelve un hecho por evento, en el orden en que se guardaron, con `id` `'intake:<n>'` creciente y `cursor` igual al `id` del último;
- `leerDesde` no escribe: el volcado de la base es idéntico antes y después, y `PRAGMA user_version` sigue en `2`;
- el Store cumple la interfaz `FuenteHechos<HechoIntake>` del contrato (lo verifica el typecheck).

**CA-C13 · Leer desde el último cursor devuelve solo lo nuevo.**
Dado un cursor `c` devuelto por `leerDesde`, cuando el Intake procesa una tanda nueva y se llama `leerDesde(c)`, entonces vuelven solo los hechos de esa tanda, en orden, y el cursor nuevo es el `id` del último. Si no hubo nada nuevo, vuelve `hechos: []` y el mismo `c`. Repetir `leerDesde(c)` devuelve lo mismo (leer no consume). Leer en dos partes (`null` → `c`, y `c` → fin) da la misma lista que leer todo desde `null`.

**CA-C14 · Un cursor inválido es un valor, no una excepción.**
Dado un Store, cuando `leerDesde` recibe un cursor mal formado (`'intake:abc'`), de otro origen (`'gestor:1'`) o mayor que el último evento (`'intake:999'` con 5 eventos, como si la base se hubiera recreado), entonces la promesa se resuelve con `{ clase: 'cursor_invalido' }` y no se rechaza.

**CA-C15 · Los hechos del Intake no llevan contenido.**
Dados mensajes trampa con cadenas únicas en el asunto, en el cuerpo, en los valores de los campos extraídos (contraparte, propósito, objeto, plazo) y en el nombre de un adjunto, cuando se leen todos los hechos, entonces:
- ninguna de esas cadenas aparece en `JSON.stringify` de los hechos;
- ningún hecho tiene `asunto`, `cuerpo`, `campos`, `adjuntos`, `texto` ni `idOrigen`;
- las claves de cada hecho son exactamente las de `CLAVES_HECHO_INTAKE[accion]`;
- `pedido_incompleto` lleva en `faltan` los nombres de los campos que faltan, y `datos_completados` lleva en `completados` los nombres que se completaron, nunca sus valores.

**CA-C16 · Fidelidad sobre la bandeja de demo.**
Dada la bandeja de demo procesada en un Store, cuando se lee `leerDesde(null)`, entonces hay un hecho por cada evento de `leerResultado().eventos`, en el mismo orden y con la misma `accion`, `pedidoId` y `en`. Los hechos `derivado_a_triage` coinciden uno a uno (`pedidoId` y `tipo`) con `leerResultado().derivaciones`. Aparte, el mapeo de evento a hecho cubre las 7 acciones del Intake, cada una con los datos de su evento (test unitario, porque la demo no tiene por qué producirlas todas).

**CA-C17 · Una fila corrupta es un error de infraestructura.**
Dado un evento guardado sin un campo obligatorio de su acción (por ejemplo, `pedido_creado` sin `canal`), con una acción desconocida o con JSON ilegible, cuando se llama `leerDesde`, entonces la promesa se rechaza con `BaseIncompatible`, como el resto de las lecturas de la base. El mensaje no incluye el contenido de la fila.

### Estado del Gestor (`decidir`)

**CA-C18 · Transiciones válidas.**
Dado un pedido en el estado de origen y un comando hecho por quien puede hacerlo, cuando se llama `decidir`, entonces devuelve `aplicado` con el pedido en el estado destino y un hecho con `de`, `a`, `accion`, `requestId`, `actor` y `en = ctx.ahora`, sin `id`, para las 9 flechas del diagrama:
| Origen | Comando | Destino |
|---|---|---|
| (no existe) | `ingresar` | `en_triage` |
| `en_triage` | `asignar_ruta` plantilla / redacción / revisión especializada | `en_plantilla` / `en_redaccion` / `en_revision_especializada`, sin responsable |
| `en_plantilla` | `escalar` | `en_revision_especializada`, sin responsable |
| `en_plantilla`, `en_redaccion`, `en_revision_especializada` | `marcar_listo` | `listo_para_entrega`, con la `ruta` de origen y el mismo responsable |
| `listo_para_entrega` | `completar` | `completado` |

**CA-C19 · Comandos que no cambian el estado.**
Dado un pedido en una ruta, cuando la persona correcta hace `tomar` (sin responsable), `pedir_datos` o `subir_version` (siendo el responsable), entonces devuelve `aplicado` con el mismo `estado`, el hecho tiene `de === a` y cambia solo lo que corresponde: `responsable` (tomar), `falta` (pedir datos) o nada más que `aplicados` (subir versión).

**CA-C20 · Transiciones inválidas.**
Dado cada par (estado del Gestor, comando de la persona responsable o del Triage) que no está en CA-C18 ni en CA-C19, cuando se llama `decidir`, entonces devuelve `{ clase: 'error', error: 'transicion_invalida', estado, comando }` y no hay pedido ni hecho nuevo. Incluye, entre otros: `asignar_ruta` fuera de `en_triage`, `escalar` desde `en_redaccion` o `en_revision_especializada`, `tomar` en `en_triage`, `listo_para_entrega` o `completado`, `completar` desde una ruta y cualquier comando sobre `completado`.

**CA-C21 · Quién puede hacer cada comando.**
Dado un pedido existente:
- un comando de persona con un `por` que no está en el contexto da `usuario_desconocido`;
- hecho por un solicitante (`laura`) o por el otro empleado (`beto`) da `no_es_de_legales`;
- `tomar` de un pedido de otra ruta (`julia`, de redacción, sobre `en_plantilla`) da `otra_tarea` con su tarea y la ruta;
- `tomar` de un pedido que ya tomó otra persona (`pablo` sobre el de `carla`) da `ya_tomado` con el responsable;
- `tomar` de un pedido que ya tomó la misma persona da `sin_cambio · ya_estaba`;
- `escalar`, `pedir_datos`, `subir_version`, `marcar_listo` o `completar` hechos por alguien que no es el responsable (incluido un pedido sin responsable) dan `no_es_responsable`;
- cualquier comando distinto de `ingresar` sobre un pedido que no existe da `pedido_inexistente`, e `ingresar` sobre uno que ya existe da `sin_cambio · ya_estaba`.

**CA-C22 · Escalar devuelve el pedido a la cola de revisión.**
Dado un pedido `en_plantilla` tomado por `carla`, cuando `carla` escala, entonces queda `en_revision_especializada` sin responsable y con la misma `falta`. Después, `carla` no puede tomarlo (`otra_tarea`) y `tomas` sí (`aplicado`).

**CA-C23 · Qué falta.**
Dado un pedido tomado por su responsable:
- `pedir_datos` con `['plazo', 'contraparte', 'plazo']` deja `falta = ['contraparte', 'plazo']` (sin repetidos, en el orden de `NOMBRES_CAMPO`) y el hecho `datos_pedidos` lleva esa lista en `faltan`;
- `pedir_datos` con la misma lista (en cualquier orden) da `sin_cambio · ya_estaba`;
- `pedir_datos` con `[]` borra lo que faltaba;
- `marcar_listo` con `falta` no vacía da `faltan_datos` con la lista.

**CA-C24 · Reintentar con el mismo `requestId` no cambia nada.**
Dado cada tipo de comando aplicado con éxito, cuando se vuelve a llamar `decidir` con el pedido resultante y el mismo comando (también con otro `ctx.ahora`), entonces devuelve `{ clase: 'sin_cambio', motivo: 'repetido', pedido }`, con `pedido` igual (`deepEqual`) al del primer resultado y sin hecho. Esto vale aunque el pedido ya haya avanzado (un `tomar` repetido después de `marcar_listo` sigue siendo `repetido`). El mismo `requestId` con otro contenido (otro `por`, otra `ruta` u otra lista de `faltan`) da `request_id_reusado`. `huellaDe` da lo mismo para dos comandos iguales, ignora el `requestId` y no depende del orden de `faltan`.

**CA-C25 · Los errores y los casos sin cambio son valores.**
Dados todos los estados del Gestor (y «no existe») × todos los tipos de comando × todos los usuarios ficticios y uno desconocido, cuando se llama `decidir`, entonces nunca lanza, siempre devuelve una `clase` de `aplicado | sin_cambio | error`, no modifica el pedido ni el comando que recibe (congelados con `Object.freeze`), y con la misma entrada devuelve la misma salida.

**CA-C26 · Orden fijo de los chequeos.**
Dado un comando que viola varias reglas a la vez, cuando se llama `decidir`, entonces devuelve el primer error según este orden: `requestId` repetido o reusado, pedido inexistente, usuario desconocido o que no es de Legales, transición inválida, tarea, responsable, qué falta. Por ejemplo, `beto` haciendo `completar` sobre un pedido `en_triage` da `no_es_de_legales`, no `transicion_invalida`.

### Qué ve cada uno

**CA-C27 · La tabla de `docs/decisiones.md` es la constante `QUE_VE`.**
Dada la tabla «Qué ve cada uno de un pedido» de `docs/decisiones.md`, cuando un test la lee (4 filas × 5 columnas, ✔/✘), entonces coincide celda por celda con `QUE_VE`. Si alguien cambia una de las dos, el test falla.

**CA-C28 · Campos visibles por rol y 404 indistinguible.**
Dada una ficha de pedido:
- el responsable actual ve `estado`, `responsable`, `falta`, `contenido` y `adjuntos`;
- otra persona de Legales ve `estado`, `responsable` y `falta`;
- un usuario cuyo email está en `solicitantes` (sin importar su rol, comparando en minúsculas) ve `estado`, `responsable` y `falta`;
- un solicitante de otro pedido (`martin` sobre uno de `laura`) y el otro empleado (`beto`) ven `[]`;
- con usuario `undefined` o ficha `undefined`, el resultado es `[]`, igual (`deepEqual`) al del otro empleado, así que el 404 no distingue «no existe» de «no tenés permiso».

**CA-C29 · Solo el responsable actual ve el contenido (Q1 · A).**
Dado un pedido sin responsable (en el Intake, en triage, en cola o recién escalado), cuando cualquier persona de Legales consulta, entonces `rolSobre` es `legales_otro` y no ve `contenido` ni `adjuntos`. En particular, después de que `carla` escala, `camposVisibles(carla, ficha)` no incluye `contenido`. Cuando `tomas` lo toma, `tomas` sí lo ve y `carla` sigue sin verlo.

### Repositorio de documentos y lectura de estado

**CA-C30 · Interfaz del repositorio de documentos.**
Dada la interfaz `RepositorioDocumentos`:
- `vigente(pedidoId)` devuelve una sola versión o `undefined`, nunca una lista;
- `VersionDocumento.link` es un `LinkInterno` (`interno:documentos/<pedidoId>/v<n>`): un `https://…` no compila, y `linkInterno('P-0001', 2)` devuelve `'interno:documentos/P-0001/v2'`;
- `subirVersion` lleva `requestId`, y su resultado es un valor `subida | sin_cambio (repetido) | error (contenido_vacio | request_id_reusado)`, sin excepciones;
- la interfaz no tiene ningún método que devuelva una URL pública ni un permiso.

**CA-C31 · Interfaces entre módulos.**
Dado el contrato, entonces `FuenteHechos<H>`, `LecturaEstado`, `Gestor` y `RepositorioDocumentos` devuelven `Promise`. `Gestor` extiende `FuenteHechos<HechoGestor>`. `FichaEstado.estado` acepta los estados del Intake y del Gestor. Una implementación de ejemplo en memoria de `LecturaEstado` sobre `FICHAS` compila y devuelve `undefined` para un ID inexistente (en el test).

### El Intake sigue igual

**CA-C32 · El Intake no cambia de comportamiento.**
Dado el repo con este cambio, cuando se corre `cd intake && npm run typecheck && npm test`, entonces pasa con los 297 tests de antes sin modificar (más los nuevos). `ESQUEMA` y `VERSION = 2` no cambian, `npm start` produce el mismo reporte y no se toca `.github/workflows/`.

## Casos borde cubiertos
- Base vacía con `null` (CA-C12). Sin novedades: mismo cursor (CA-C13). Base recreada con un cursor viejo (CA-C14).
- Dos personas con la misma tarea compiten por tomar (CA-C21). Reintento después de que el pedido avanzó (CA-C24). `requestId` reusado con otro contenido (CA-C24).
- Pedido sin responsable: nadie de Legales ve contenido (CA-C29). Solicitante de otro pedido (CA-C28). Usuario o pedido inexistente: `[]` (CA-C28).
- `faltan` con repetidos o desordenado (CA-C23).

## Mapa ticket → CA

| Casilla del ticket | CA |
|---|---|
| Estados, rutas, roles y resultados son uniones de tipos | CA-C6, CA-C7, CA-C8 |
| Errores y casos sin cambio son valores, no excepciones | CA-C14, CA-C20, CA-C21, CA-C25, CA-C26, CA-C30 |
| `requestId` en toda operación reintentable, y repetirla no cambia nada (con test) | CA-C6, CA-C24, CA-C30 |
| Ningún `any` ni `TODO` en la interfaz | CA-C5 |
| El Intake expone sus hechos con cursor; solo lo nuevo; sin asunto, cuerpo ni valores | CA-C12, CA-C13, CA-C14, CA-C15, CA-C16, CA-C17 |
| Transiciones válidas e inválidas, y la tabla «Qué ve cada uno» | CA-C18 a CA-C23, CA-C26, CA-C27, CA-C28, CA-C29 |
| El perfil dice cómo preparar y verificar cada módulo nuevo | CA-C1, CA-C2, CA-C3 |
| `cd intake && npm run typecheck && npm test` sigue pasando | CA-C32 |
| Resultado esperado 1 (estructura) | CA-C1, CA-C2, CA-C3 |
| Resultado esperado 2 (tipos, usuarios, comandos, lectura de estado, repositorio) | CA-C6, CA-C9, CA-C18 a CA-C31 |
| Resultado esperado 3 (canal de hechos, sin escribir en estado ajeno) | CA-C4, CA-C11 a CA-C17 |
| Resultado esperado 4 (datos ficticios `empresa.test`) | CA-C9, CA-C10 |

## Qué queda afuera
- Implementar el Triage, el Gestor con persistencia, la API HTTP, las notificaciones, la auditoría, las métricas y el front. Solo se definen sus interfaces, más `decidir` y `camposVisibles`.
- Exponer los avisos y las fusiones del Intake como hechos (D7). Paginar `leerDesde`: devuelve todo lo nuevo.
- Cambiar el esquema SQLite o `VERSION`. Workspaces de npm, dependencias nuevas, CI y `.github/workflows/`.
- Migrar los tests existentes del Intake a los datos ficticios nuevos.
- Que la persona que escaló siga viendo el borrador (Q1 · B descartada).
