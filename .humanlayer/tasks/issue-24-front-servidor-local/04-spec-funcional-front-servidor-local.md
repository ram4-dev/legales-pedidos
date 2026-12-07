---
task: issue-24-front-servidor-local
type: spec-funcional
fuente: ticket.md + 03-design-discussion-front-servidor-local.md (cerrada)
---

# Spec funcional · front y servidor local (#24)

Comportamiento observable. Los nombres de identidades son los de `USUARIOS` (contrato): solicitantes `laura`, `ana`, `sofia`, `martin`, `diego`; Legales `carla` y `pablo` (plantilla), `julia` (redacción), `tomas` (revisión especializada); otro empleado `beto`; admin `irene` (nuevo). «404 único» es `404 {"error":"no encontrado"}` con las mismas cabeceras que la API de permisos (salvo `Date`). «Sin contenido» significa: sin asunto, cuerpo, valores de campos (contraparte, propósito, objeto, plazo), adjuntos, versiones de documentos ni `idOrigen`.

Los textos de ejemplo están verificados contra el Intake real (03, D6):
- `T-INC` = chat de Laura «Necesito un NDA».
- `T-RESP` = respuesta de Laura en el hilo de `T-INC`: «Es con Acme SA para evaluar integracion» (campos resultantes `contraparte: Acme SA`, `proposito: evaluar integracion`).
- `T-DUP-1` = correo de Diego «Necesito un NDA con Beta SRL para evaluar distribucion» (asunto «NDA Beta SRL»); `T-DUP-2` = chat de Diego «Necesito un NDA con Beta SRL para evaluar distribucion por favor».

## A · Arranque y paquete

**CA-F1 · Un comando levanta todo.** Dado `npm ci` hecho en `intake/`, `app/`, `api-permisos/` y `front/`, cuando corro `cd front && npm start`, entonces el proceso imprime una sola línea `front escuchando en http://127.0.0.1:8024`, escucha solo en `127.0.0.1`, `GET /` devuelve la interfaz y no hace ninguna conexión de red saliente. Con `PUERTO=9000` escucha en 9000. Con `PUERTO` inválido (`abc`, `70000`) termina con código 1 y la línea fija `front: PUERTO inválido`, sin escuchar.

**CA-F2 · Todo en memoria, sin login.** Dado el servidor corriendo con pedidos cargados, cuando lo corto y lo vuelvo a levantar, entonces no queda ningún pedido, aviso ni entrada de auditoría, y no se creó ningún archivo `*.sqlite`/`*.db` en el repo. No hay pantalla de login: la identidad se elige en un selector.

**CA-F3 · El paquete sigue el perfil.** Dado `front/package.json`, entonces es ESM, pide node `>=26`, no tiene `dependencies`, sus `devDependencies` son las de `app/` más `@playwright/test` fijo en `1.64.1` (sin `^`), y tiene los scripts `start`, `typecheck`, `test` (unitarios + E2E), `test:unit` y `test:e2e`. Existen `package-lock.json` y un `.gitignore` con `node_modules/`, `test-results/` y `playwright-report/`.

## B · Identidad simulada

**CA-F4 · Selector y X-User.** Dado que abro la interfaz, cuando miro el selector, entonces lista las 11 identidades con nombre, rol y (para Legales) tarea, sin emails. Sin identidad elegida no se muestra ninguna vista con datos. Cada pedido del navegador al servidor lleva la cabecera `X-User` con el id elegido. Cualquier ruta `/api/*` (salvo `GET /api/usuarios`) con `X-User` ausente, repetido, en mayúsculas o desconocido responde el 404 único.

**CA-F5 · Rol admin en el contrato.** Dado el contrato, entonces `ROLES` es `solicitante, legales, empleado, admin`, `USUARIOS` tiene 11 usuarios (5 solicitantes, 4 de Legales, 1 empleado y 1 admin `irene` con `irene.blanco@empresa.test`), `rolSobre(irene, f)` da `otro_empleado` para todo pedido, aunque su email esté entre los solicitantes, y `camposVisibles(irene, f)` da `[]`. `decidir` con `por: 'irene'` da `no_es_de_legales`. La tabla «Qué ve cada uno» de `docs/decisiones.md` sigue con sus 4 filas y `QUE_VE` no cambia.

## C · Simulador de entrada

**CA-F6 · Mandar un mensaje a mano.** Dado que soy Laura, cuando mando por chat `T-INC` (o por correo, con asunto y cuerpo), entonces el mensaje pasa por el Intake real, la pantalla muestra «Pedido P-NNNN» y un identificador propio del mensaje (`m-<n>`), y «Enviados» suma una fila con canal, pedido y fecha, sin cuerpo ni asunto.

**CA-F7 · Errores del simulador.** Dado que soy Laura, cuando mando un cuerpo vacío o solo con espacios, entonces veo «El mensaje está vacío» (400 `cuerpo_vacio`) y no se crea nada. Un canal que no sea `correo` o `chat` o un JSON inválido dan 400. Un cuerpo de más de 16 KB da 413. Como Irene (admin), mandar un mensaje da el 404 único y no se crea nada.

**CA-F8 · Responder en el hilo solo en lo propio.** Dado que Laura mandó `T-INC`, cuando elige ese mensaje en «Responder a» y manda `T-RESP`, entonces el mensaje se asocia al mismo pedido. Cuando Beto manda un mensaje con `respondeA` igual a un `m-<n>` de Laura, o a uno que no existe, entonces recibe el mismo 404 único, no se procesa ningún mensaje y los solicitantes del pedido de Laura no cambian. El selector «Responder a» solo ofrece los mensajes propios.

**CA-F9 · Un mensaje de la bandeja de demo.** Dado el servidor recién levantado, cuando abro la bandeja de demo, entonces veo la lista de archivos (`correo/m01.eml` … `chat/c08.json`) con su canal, sin asuntos ni cuerpos. Cuando mando uno, se procesa con su remitente original (no con mi identidad). Si lo mando otra vez, el resultado es «ya procesado» y no se crea ningún pedido. Un archivo que no está en la lista (incluido `../…` o una ruta absoluta) da el 404 único.

**CA-F10 · Cargar la bandeja de demo entera.** Dado el servidor recién levantado, cuando cargo la bandeja entera, entonces veo `19 procesados, 0 repetidos, 1 error de lectura`, el Intake queda con los mismos 11 pedidos que `cd intake && npm start`, y los 9 pedidos derivados aparecen en la cola de su ruta en el tablero de Legales. Si la cargo otra vez: `0 procesados, 19 repetidos, 1 error de lectura`, sin pedidos nuevos.

## D · Circuito de punta a punta

**CA-F11 · Pedido incompleto y aviso.** Dado que Laura mandó `T-INC`, entonces en «Mis pedidos» aparece ese pedido con estado «Incompleto» y falta «contraparte, propósito», y en «Avisos» aparece un aviso «Faltan datos» de ese pedido con los mismos faltantes y sin contenido.

**CA-F12 · Se completa en el hilo y entra a la cola.** Dado el pedido incompleto de CA-F11, cuando Laura responde en el hilo con `T-RESP`, entonces el pedido queda «En plantilla» sin responsable, sale de «Incompletos» del tablero de Legales y aparece en la cola «Plantilla».

**CA-F13 · Tablero de Legales.** Dado que soy de Legales, cuando abro mi vista, entonces veo tres secciones: «Incompletos» (id, tipo, qué falta), «Colas» con una lista por ruta (plantilla, redacción, revisión especializada: id, tipo, estado) y «Tomados por mí» (id, tipo, estado, qué falta). Ninguna fila muestra contenido. Una sección vacía dice «No hay pedidos». El botón «Tomar» aparece solo en la cola de mi tarea.

**CA-F14 · Tomar.** Dado el pedido en la cola de plantilla, cuando Julia (redacción) intenta tomarlo, entonces ve «Es de otra tarea» y nada cambia. Cuando Carla lo toma, entonces sale de la cola, aparece en «Tomados por mí» de Carla y su responsable es Carla. Cuando Pablo intenta tomarlo después, ve «Ya lo tomó Carla Ríos». Si la misma acción de Carla llega dos veces con el mismo `requestId` (doble clic), la segunda responde «sin cambio» y la auditoría tiene un solo «tomado».

**CA-F15 · Escalar.** Dado un pedido de plantilla tomado por Carla, cuando Carla lo escala, entonces queda «En revisión especializada» sin responsable, en la cola de revisión especializada, y Tomás lo puede tomar. Escalar un pedido que no está en plantilla muestra «No se puede en este estado».

**CA-F16 · Subir versión.** Dado el pedido tomado por Carla, cuando sube un archivo de hasta 1 MB, entonces ve «Versión 1»; con otro archivo, «Versión 2», y la vigente es la 2. Un archivo vacío muestra «El archivo está vacío» (400) y uno de más de 1 MB «El archivo supera 1 MB» (413), sin cambios. Si Pablo intenta subir una versión al pedido de Carla, ve «Solo puede hacerlo quien lo tomó» y el repositorio no guarda nada.

**CA-F17 · Marcar listo y completar.** Dado el pedido tomado por Carla, cuando intenta completarlo antes de marcarlo listo, ve «No se puede en este estado». Cuando lo marca listo queda «Listo para entrega», y cuando lo completa queda «Completado». Otra persona de Legales que intenta marcarlo listo o completarlo ve «Solo puede hacerlo quien lo tomó».

**CA-F18 · Fuera de Legales no hay acciones.** Dado que soy Laura, Beto o Irene, cuando llamo directo a `GET /api/legales/tablero`, `POST /api/legales/acciones` o `POST /api/legales/versiones` (con un ID existente o inexistente), entonces recibo el 404 único, el Gestor no registra ningún hecho y el repositorio no guarda nada.

## E · Solicitante y permisos por pedido

**CA-F19 · Mis pedidos.** Dado que soy solicitante, cuando abro «Mis pedidos», entonces veo un pedido por ID donde soy solicitante, cada uno con el estado, el responsable (por nombre) y lo que falta que devuelve `GET /pedidos/{id}/estado`. Si no tengo pedidos, veo «Todavía no tenés pedidos». Para Irene, y para Legales o Beto sin pedidos propios, la lista está vacía.

**CA-F20 · El solicitante ve estado y quién lo tomó, sin contenido.** Dado el pedido completado por Carla, cuando Laura abre «Mis pedidos», entonces ve «Completado» y «Carla Ríos», y ninguna parte de su pantalla muestra «Acme SA», «evaluar integracion», adjuntos ni versiones.

**CA-F21 · Buscar por ID: ajeno igual que inexistente.** Dado el pedido de Laura, cuando Beto lo busca por su ID, entonces ve «No encontrado», igual que al buscar `P-9999`. Por HTTP, las dos respuestas tienen el mismo status, cuerpo y cabeceras salvo `Date`, y cada búsqueda deja un `acceso_denegado` en la auditoría.

**CA-F22 · `GET /pedidos/{id}` responde según permisos.** Dado un pedido en plantilla tomado por Carla, con campos, un adjunto y una versión subida, cuando lo piden por `GET /pedidos/{id}`:
- Carla (responsable) recibe 200 con exactamente `id, estado, responsable, falta, contenido, adjuntos`; `contenido` tiene exactamente `campos` y `versiones`; cada versión tiene `pedidoId, version, sha256, bytes, subidoPor, en, link`; cada adjunto tiene `nombre, tipoMime, bytes`. Nunca los bytes del documento ni del adjunto, ni asunto, cuerpo o `idOrigen`.
- Laura (solicitante) y Pablo (Legales, otro) reciben 200 con exactamente `id, estado, responsable, falta`.
- Beto, Irene, una identidad desconocida y un ID inexistente reciben el 404 único.
- Cada consulta deja un solo hecho `acceso_permitido` o `acceso_denegado`.
- La fuente de contenido no se consulta para quien no ve `contenido` ni `adjuntos`.
- Si la API corre sola (`cd api-permisos && npm start`, sin fuente de contenido), Carla recibe `contenido: {campos: {}, versiones: []}` y `adjuntos: []`.

**CA-F23 · `GET /pedidos/{id}/estado` no cambia.** Dado lo mismo que en CA-F22, cuando cualquiera pide `/estado`, entonces las claves y los 404 son los de #22: nadie recibe `contenido` ni `adjuntos` por esa ruta, ni siquiera Carla y aunque haya fuente de contenido conectada.

**CA-F24 · La vista de Legales muestra contenido solo al responsable.** Dado el pedido tomado por Carla, cuando Carla abre su detalle desde «Tomados por mí», entonces ve los campos («Acme SA», «evaluar integracion»), los adjuntos (nombre, tipo, tamaño) y las versiones (número, tamaño, quién y cuándo). Cuando Pablo abre el mismo pedido con «Abrir por ID» de su vista, ve solo estado, responsable y falta. Cada fila del tablero tiene «Ver», que abre el mismo detalle. La pantalla muestra lo que devuelve `GET /pedidos/{id}`: no decide qué mostrar.

**CA-F25 · Falla la lectura de contenido.** Dado que la fuente de contenido falla, cuando Carla pide `GET /pedidos/{id}`, entonces recibe el 404 único (nada parcial) y stderr suma una sola línea fija `api-permisos: falló la lectura de contenido`, sin ID ni datos.

## F · Avisos, auditoría y métricas

**CA-F26 · Avisos: cada uno los suyos, el admin todos.** Dado el flujo de CA-F11 a CA-F17, cuando Laura abre «Avisos», ve solo los avisos dirigidos a ella («Faltan datos», «Tomado», «Completado» de su pedido). Carla, Pablo y Beto no ven avisos ajenos (si no tienen, ven «Sin avisos»). Irene ve la bandeja completa, con el destinatario de cada aviso. Ningún aviso muestra contenido ni quién tomó el pedido.

**CA-F27 · Auditoría y métricas solo para el admin.** Dado que soy Irene, entonces veo las pestañas «Auditoría» (todas las entradas, con filtro por ID) y «Métricas» (los indicadores de #23 en una tabla). Para cualquier otra identidad las pestañas no aparecen y `GET /api/auditoria` y `GET /api/metricas` dan el 404 único.

**CA-F28 · Reflejan el flujo.** Dado el flujo de CA-F11 a CA-F17 y las consultas de CA-F20 y CA-F21, cuando Irene filtra la auditoría por el ID del pedido, entonces ve, en este orden relativo (puede haber otras entradas entre medio, por ejemplo más consultas de estado): del Intake `pedido_creado`, `pedido_incompleto`, `mensaje_asociado`, `datos_completados`, `derivado_a_triage`; del Gestor `ingresado`, `ruta_asignada`, `tomado` (carla), `version_subida`, `listo`, `completado`; de permisos `acceso_permitido` (laura) y `acceso_denegado` (beto). Ninguna entrada tiene contenido. En «Métricas», `completadosPorPersonaSemana` tiene a `carla` con al menos 1, y `incompletosAlIngresar` y `accesosDenegados` tienen numerador de al menos 1.

## G · Duplicados y fusión entre solicitantes

**CA-F29 · Un pedido repetido por chat es un solo pedido.** Dado que Diego mandó `T-DUP-1`, cuando manda `T-DUP-2`, entonces el simulador muestra el mismo ID para los dos, «Mis pedidos» de Diego tiene una sola fila, el tablero de Legales lo muestra una sola vez y la auditoría tiene `mensaje_asociado` con motivo duplicado.

**CA-F30 · La fusión no le da a nadie un pedido ajeno sin pasar por la regla.** Dado el pedido de Laura:
- (a) Beto manda «Consulta sobre P-NNNN, como va?» con el ID de Laura: se crea un pedido de Beto, los solicitantes del de Laura no cambian y Beto sigue recibiendo 404 en el de Laura.
- (b) Responder en un hilo ajeno da 404 (CA-F8).
- (c) Si Ana manda el mismo texto que `T-DUP-1`, el Intake la fusiona con el pedido de Diego y queda como segunda solicitante. Ana ve por `/estado` y por `GET /pedidos/{id}` solo `id, estado, responsable, falta`, nunca contenido, y una tercera identidad (Sofía) sigue recibiendo 404. Este comportamiento queda fijado por test: si cambia la regla del Intake, el test avisa.

## H · Privacidad transversal

**CA-F31 · Ninguna respuesta lleva contenido salvo el detalle del responsable.** Dado un flujo con textos trampa en asuntos y cuerpos, para cada identidad y cada ruta (`/api/*`, `/pedidos/{id}/estado`, `/pedidos/{id}`), entonces ninguna respuesta tiene claves de `CLAVES_CONTENIDO` (`asunto`, `cuerpo`, `campos`, `adjuntos`, `texto`, `idOrigen`), salvo `GET /pedidos/{id}` para el responsable, que tiene `contenido.campos` y `adjuntos`. Ningún texto trampa que no sea un valor de campo extraído aparece en ninguna respuesta, ni siquiera en la del responsable. Los emails solo aparecen como `para` de los avisos.

**CA-F32 · Los logs no tienen contenido.** Dado el servidor corriendo el flujo completo con textos trampa, entonces stdout y stderr solo tienen líneas fijas (arranque, avisos fijos de error y el `ExperimentalWarning` de Node), sin cuerpos, asuntos, valores de campos, IDs de pedido ni emails.

**CA-F33 · El navegador no decide permisos.** Dado el código de `front/src/navegador/`, entonces solo importa tipos (`import type`) de fuera de su carpeta, no usa `camposVisibles`, `QUE_VE`, `rolSobre` ni `decidir`, y no usa `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write` ni `eval`. Ocultar pestañas es solo comodidad: llamar directo a cada endpoint con el `X-User` de cada rol da el mismo resultado que si el botón no existiera.

**CA-F34 · El E2E recorre cada rol.** Dado el E2E, entonces recorre las pantallas como Laura (solicitante), Carla (Legales responsable), Pablo (Legales, otro), Beto (otro empleado) e Irene (admin), y verifica en cada una que «Acme SA» y «evaluar integracion» solo aparecen en el detalle de Carla.

## I · Interfaz

**CA-F35 · Teléfono y escritorio.** Dado 390×844 y 1280×800, cuando recorro todas las pantallas (selector, simulador, mis pedidos, Legales, detalle, avisos, auditoría, métricas), entonces ninguna tiene scroll horizontal (`scrollWidth <= innerWidth`). En teléfono va una columna y las tablas se ven como tarjetas; en escritorio, dos columnas (navegación y contenido). Los botones y controles miden al menos 44 px de alto, el foco es visible y cada estado se lee como texto, no solo por color.

**CA-F36 · Errores y espera visibles.** Dado que una acción está en curso, su botón queda deshabilitado hasta la respuesta. Cuando el servidor responde un error, la pantalla muestra el motivo en texto, en una región `aria-live`, sin datos del pedido que la tabla no permita. Si el servidor no responde, se ve «No se pudo conectar con el servidor».

## J · Documentación y perfil

**CA-F37 · README raíz.** Dado `README.md`, entonces ya no dice que el código no está, tiene «Cómo levantarlo» (los `npm ci` y `cd front && npm start`, `http://127.0.0.1:8024`) y «Cómo recorrer el flujo» (los pasos con Laura, Carla, Pablo, Beto e Irene), la tabla de piezas marca el Intake como hecho, el Gestor «En memoria en `app/src/gestor/`» y suma la fila «Front y servidor local» con su comando, y la estructura lista `front/` sin «pendiente».

**CA-F38 · Docs de paquetes y decisiones.** `front/README.md` documenta comandos, `PUERTO`, Playwright 1.64.1 y `npx playwright install chromium`, la guía visual, las rutas HTTP y qué ve cada rol. `app/README.md` documenta el rol admin, `crearGestorEnMemoria`, `crearRepositorioEnMemoria` y `LecturaContenido`. `api-permisos/README.md` documenta `GET /pedidos/{id}` con su tabla de claves por rol, que `/estado` nunca sirve contenido y que nunca se sirven los bytes. `docs/decisiones.md` documenta el admin.

**CA-F39 · Perfil rstack.** La sección «Perfil rstack» de `docs/issue-workflow.md` suma `front/` a «preparar» (`cd front && npm ci` y la nota de Playwright), «verificar» (`cd front && npm run typecheck && npm test`, que incluye el E2E) y «probar la PR» (`(cd front && npm ci && npm test)`), sin cambiar los comandos actuales y con dos columnas por fila.

**CA-F40 · El perfil pasa entero.** Dado un checkout limpio de la rama, cuando corro «preparar» y «verificar» del perfil, entonces todo pasa: `intake`, `app`, `api-permisos` y `front`, incluido el E2E en los dos anchos.

## Fuera de alcance
- Login real, sesiones, cookies, base persistente, despliegue y CORS.
- Conector real de Gmail y entrega real de avisos por mail o chat.
- Endpoints de escritura en `api-permisos/` y un endpoint para leer el `RegistroAccesos` fuera del proceso.
- Pedir datos (`pedir_datos`) desde la interfaz: el ticket no lo pide y el comando sigue en el contrato.
- Descargar los bytes de una versión o de un adjunto.
- Cambiar las reglas del Intake (fusión, umbral, faltantes), del Triage o de `decidir`.
- Tablero de métricas avanzado (gráficos, filtros por fecha).
- Reasociar un mensaje de la demo que llega antes que su original (límite documentado del Intake).
