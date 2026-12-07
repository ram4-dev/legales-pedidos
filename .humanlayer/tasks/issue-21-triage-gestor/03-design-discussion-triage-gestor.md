---
task: issue-21-triage-gestor
type: design-discussion
repo: ram4-dev/legales-pedidos
branch: agent/issue-21-app-de-pedidos-triage-y-gestor-rutas-col-765z
sha: 7edcfd2ae1add33a6d71643771a48e7875638b30
---

# Design discussion · Triage y Gestor de pedidos

## Summary of change request
Los módulos **Triage** y **Gestor de pedidos** de `app/`. El Triage lee los hechos del Intake desde su cursor y, por cada pedido derivado, decide la ruta (plantilla, redacción o revisión especializada) con reglas simples y fáciles de cambiar. El Gestor es la fuente de verdad del pedido desde que se deriva. Arma una cola por ruta, deja que cada persona de Legales tome pedidos de la cola de su tarea y registra quién lo tomó, qué falta y cuál es el documento vigente en un repositorio ficticio. También permite escalar de plantilla a revisión especializada y completar el pedido. Implementa `Gestor`, `LecturaEstado` (la consume #22) y `RepositorioDocumentos` del contrato de #20, y publica sus hechos sin contenido en el canal del contrato.

## Current State
- El Intake deja cada pedido completo como «derivado a Triage», pero nadie lo recibe. Los pedidos derivados no tienen ruta, cola ni responsable.
- Las reglas del Gestor ya existen como función pura en el contrato (qué comando vale en qué estado, quién puede, reintentos), pero nada las ejecuta ni guarda su resultado.
- No hay dónde ver el estado de un pedido para responder «¿en qué quedó mi contrato?»: la API de permisos (#22) espera una lectura de estado que todavía no existe.
- No hay repositorio de documentos ni noción de versión vigente.
- El Intake solo publica, sobre cada pedido, el tipo (NDA, proveedor o revisión de documento), quién lo pidió y qué faltaba. No dice nada sobre plantilla aprobada, cambios de la contraparte ni revisión especializada.

## Desired End State
- Al sincronizar con el Intake, cada pedido derivado aparece una sola vez en la cola de su ruta, aunque se relean los hechos. Los pedidos incompletos no aparecen en ninguna cola.
- Una persona de Legales toma un pedido de la cola de su tarea, pide datos, sube versiones, lo escala (si está en plantilla), lo marca listo y lo completa. Cualquier intento inválido devuelve un error del contrato y no cambia nada.
- Cada pedido tiene a lo sumo una versión vigente en el repositorio ficticio, con historial y solo links internos.
- `ficha(id)` responde el estado de cualquier pedido conocido: «recibido» o «incompleto» (con qué falta) mientras está en el Intake, y el estado del Gestor desde que se deriva. Lista a todos los solicitantes, incluso los que se suman después de derivar.
- El Gestor publica sus hechos (`gestor:<n>`) con `leerDesde`. Un test verifica que no llevan contenido.
- Un test de punta a punta procesa la bandeja de demo: los 9 derivados quedan en colas por ruta, y P-0009 y P-0011 quedan fuera.

## What we're not doing
- No hay base de datos ni persistencia en disco: el Gestor vive en memoria (`docs/decisiones.md`: «base de datos y despliegue» fuera de la v1). Un Gestor nuevo se reconstruye volviendo a sincronizar desde el principio. Las acciones de Legales no sobreviven a un reinicio.
- No se lee contenido del Intake (`leerResultado`, campos ni adjuntos): el Triage usa solo los hechos.
- No hay API HTTP, endpoints de escritura, front, notificaciones, auditoría ni métricas (#22, #23, #24).
- No hay prioridades ni asignación central: la cola sale por orden de ingreso al Gestor, como dice el contrato.
- No se reescriben las reglas de `decidir` ni los tipos del contrato, salvo un error nuevo y aditivo (D8).
- No se toca el perfil de verificación ni el esquema del Intake.

## Proposed End State Architecture

### 1. Forma de los datos (antes que nada)

Las piezas de estado son: el pedido del Gestor (`PedidoGestor`, con sus `aplicados`), los hechos publicados (`gestor:<n>`), el cursor sobre los hechos del Intake, lo que la ficha necesita del Intake (estado «recibido» o «incompleto», qué falta y solicitantes) y las versiones de documentos. El cambio cruza tres límites: Intake → Triage → Gestor, Gestor → API de permisos (`LecturaEstado`) y Gestor → repositorio. Se esbozaron dos formas.

| | Forma A · tres objetos con estado | Forma B · un solo dueño, Triage puro (**elegida**) |
|---|---|---|
| Módulos | `crearTriage({ intake, gestor })` con su cursor y `procesar()`. `crearGestor()` implementa `Gestor`. `crearLecturaEstado({ intake, gestor })` con su propio cursor y su proyección del Intake. Un repositorio que arma quien llama | `crearGestor({ intake, ahora })` devuelve un `GestorDePedidos` (`Gestor & LecturaEstado`, más `sincronizar`, `subirDocumento` y `documentos`). `triage/` es puro: tabla de criterios, `rutaPara` y `comandosDeTriage(hecho)` |
| Cursor del Intake | Dos: uno en el Triage y otro en la lectura de estado | Uno, el del Triage, guardado junto a los pedidos y la proyección. Avanza en el mismo paso que los comandos que genera ese hecho |
| Datos del Intake para la ficha | En la lectura de estado, que además necesita un método nuevo `gestor.pedido(id)` | En el mismo estado del Gestor. `ficha` arma la respuesta con un solo dueño |
| Ventana «el Intake derivó y el Triage todavía no ingresó» | Existe. La ficha tiene que inventar un estado | No existe: el hecho `derivado_a_triage`, `ingresar` y `asignar_ruta` se aplican juntos |
| Documentos | Quien llama sube al repositorio y después hace `ejecutar(subir_version)`. Cualquiera con el repositorio puede subir contenido sin autorización | Solo el Gestor escribe en el repositorio: primero autoriza con `decidir`, después sube y por último registra. Afuera se expone solo lectura |
| Qué sabe quien arma la app | Tres objetos, en qué orden se conectan y cuándo llamar a cada uno | `crearGestor`, `sincronizar` y la interfaz del contrato |

Se elige B porque cada pieza de estado tiene un solo dueño (`GestorDePedidos`) y quien llama sabe menos. Además, el cursor y los comandos avanzan juntos, igual que el Intake guarda sus cursores en la misma transacción que los datos. El cursor sigue siendo «del Triage» (es el del ticket), pero vive en el estado del Gestor. La decisión del Triage queda en `triage/` como tabla y función pura, que es lo que pide el ticket («constantes o tablas fáciles de cambiar»).

### 2. Tipos (esbozo de firmas)

```ts
// app/src/triage/triage.ts: puro, importa solo ../contrato/index.ts
export type SiNo = 'si' | 'no';
export interface Criterios { readonly plantillaAprobada: SiNo; readonly cambiosContraparte: SiNo; readonly revisionEspecializada: SiNo }
// Supuesto a validar con Legales (decisiones.md «Falta validar»): cambiar acá cambia la ruta.
export const CRITERIOS_POR_TIPO: Readonly<Record<TipoConocido, Criterios>> = {
  nda:                { plantillaAprobada: 'si', cambiosContraparte: 'no', revisionEspecializada: 'no' },   // → plantilla
  proveedor:          { plantillaAprobada: 'no', cambiosContraparte: 'no', revisionEspecializada: 'no' },   // → redaccion
  revision_documento: { plantillaAprobada: 'no', cambiosContraparte: 'si', revisionEspecializada: 'si' },   // → revision_especializada
};
// 1) requiere revisión especializada → revision_especializada; 2) plantilla aprobada y sin cambios importantes → plantilla; 3) si no → redaccion
export function rutaPara(c: Criterios): Ruta;
// [] salvo derivado_a_triage: [ingresar (requestId = h.id), asignar_ruta (requestId = `triage:${h.id}`, ruta = rutaPara(CRITERIOS_POR_TIPO[h.tipo]))]
export function comandosDeTriage(h: HechoIntake): readonly ComandoGestor[];

// app/src/gestor/ficha.ts: puro
export interface DatosIntake { readonly estado: EstadoIntake | 'derivado'; readonly falta: readonly Faltante[]; readonly solicitantes: readonly string[] }
export function conHechoIntake(previo: DatosIntake | undefined, h: HechoIntake): DatosIntake | undefined;
export function armarFicha(id: string, pedido: PedidoGestor | undefined, intake: DatosIntake | undefined): FichaEstado | undefined;

// app/src/gestor/documentos.ts: node:crypto
export function huellaDocumento(contenido: Uint8Array): { readonly sha256: string; readonly bytes: number };
export function crearRepositorioEnMemoria(ahora: () => string): RepositorioDocumentos;
export type LecturaDocumentos = Pick<RepositorioDocumentos, 'vigente' | 'historial' | 'contenido'>;

// app/src/gestor/gestor.ts
export type ResultadoSincronizacion =
  | { readonly clase: 'ok'; readonly cursor: Cursor | null; readonly rechazados: readonly { readonly hecho: Cursor; readonly error: ErrorGestor['error'] }[] }
  | { readonly clase: 'error'; readonly error: 'cursor_invalido' };
export type ResultadoSubirDocumento = Decision | { readonly clase: 'error'; readonly error: 'contenido_vacio' };
export interface GestorDePedidos extends Gestor, LecturaEstado {
  sincronizar(): Promise<ResultadoSincronizacion>;
  subirDocumento(p: { readonly requestId: string; readonly pedidoId: string; readonly por: UsuarioId; readonly contenido: Uint8Array }): Promise<ResultadoSubirDocumento>;
  readonly documentos: LecturaDocumentos;
}
export function crearGestor(o: {
  readonly intake: FuenteHechos<HechoIntake>; readonly ahora: () => string;
  readonly usuario?: (id: UsuarioId) => Usuario | undefined;   // por defecto usuarioPorId (ficticios)
}): GestorDePedidos;

// app/src/contrato/gestor.ts: único cambio al contrato, aditivo (D8)
export type ErrorGestor = /* … los de hoy … */ | { readonly error: 'sin_documento' };
```

Estado privado de `GestorDePedidos`: `pedidos: Map<string, PedidoGestor>` (el orden de inserción es el orden de ingreso), `intake: Map<string, DatosIntake>`, `hechos: HechoGestor[]` (congelados), `cursorIntake: Cursor | null`, el repositorio en memoria y una cadena de promesas que serializa las mutaciones.

### 3. Flujo

```mermaid
flowchart LR
  I["Intake · Store.leerDesde"] -->|hechos desde cursorIntake| S["GestorDePedidos.sincronizar"]
  S -->|cada hecho| P["ficha.conHechoIntake (proyección)"]
  S -->|cada hecho| T["triage.comandosDeTriage (puro)"]
  T -->|ingresar + asignar_ruta| A["aplicar = decidir + commit"]
  E["ejecutar(c)"] --> A
  U["subirDocumento"] -->|1 decidir en seco| A0((auth))
  U -->|2 subirVersion| R["repositorio en memoria"]
  U -->|3 ejecutar subir_version| A
  A --> H["hechos gestor:n · leerDesde"]
  A --> Q["cola(ruta)"]
  P --> F["ficha(id) · LecturaEstado (#22)"]
  A --> F
  R --> D["documentos: vigente / historial / contenido"]
```

`sincronizar`, `ejecutar` y `subirDocumento` pasan por la misma cola de mutaciones. Dentro de ella, `aplicar` es síncrono: llama a `decidir` y, si da `aplicado`, guarda el pedido y agrega el hecho con `id = cursor('gestor', n)` sin ningún `await` entre medio.

## Decisiones tomadas

- **D1 · Forma B: un solo dueño (`GestorDePedidos`) y un Triage puro** (ver §1). El cursor del Triage vive en el estado del Gestor y avanza hecho por hecho, en el mismo paso síncrono que la proyección y los comandos de ese hecho. Evidencia: prototipo descartable en `/tmp/claude-1001/-home-agents--t3-worktrees-legales-pedidos-agent-issue-21-app-de-p-ae11b52852b07a90/4ce0dc18-8b35-4152-8be7-f5b20e2c9768/scratchpad/p21/proto.ts`, que corrió sobre la bandeja de demo y compiló con el `tsconfig` de `app/` (`tsc` sin errores).
- **D2 · Reglas de ruteo: tabla `CRITERIOS_POR_TIPO` (los tres criterios de `decisiones.md` por tipo) más `rutaPara`, evaluadas solo con `tipo`.** Motivo: el hecho `derivado_a_triage` lleva solo `tipo`, y el Triage no puede leer contenido del Intake (el ticket: «solo lee sus hechos con el método del contrato»). El ticket ya fija que las reglas son un supuesto y pide dejarlas en constantes, así que no es una pregunta abierta. Valores: NDA va a plantilla («un porcentaje alto encaja en plantilla», `decisiones.md:30`, y el diagrama dice «hay plantilla»). Proveedor va a redacción («sin modelo»). Revisión de documento va a revisión especializada, porque el documento lo trae la contraparte y «complejo» lleva a revisión. El caso «la contraparte propone cambios importantes» que aparece después de entrar en plantilla se cubre con `escalar`. Resultado en la demo (prototipo): plantilla = P-0001, P-0005, P-0006, P-0007, P-0008; redacción = P-0002, P-0004; revisión especializada = P-0003, P-0010 (5/9 en plantilla y las tres colas con pedidos). El comentario de la tabla y `app/README.md` dicen que hay que validarlo con Legales.
- **D3 · requestIds deterministas del Triage:** `ingresar` usa `requestId = hecho.id` del `derivado_a_triage` (D9 de #20) y `asignar_ruta` usa `triage:${hecho.id}`. Tienen que ser distintos porque la idempotencia es por pedido: el mismo `requestId` con otra huella da `request_id_reusado`. Los dos salen del mismo hecho, y el Intake deriva un pedido una sola vez (`derivaciones.pedido_id UNIQUE`). Si alguien cambia la tabla y se relee con el mismo Gestor, `asignar_ruta` da `request_id_reusado` en vez de cambiar la ruta en silencio.
- **D4 · Idempotencia al releer, en dos capas.** (a) Cursor: `sincronizar` lee desde `cursorIntake` y además salta los hechos con número menor o igual al cursor (`numeroDeCursor`), por si la fuente devuelve hechos repetidos. (b) `requestId`: un `ingresar` repetido da `ya_estaba` o `repetido`, y un `asignar_ruta` repetido da `repetido`. Evidencia (prototipo): dos `sincronizar` seguidos dejan 18 hechos del Gestor y 5 en plantilla. Una fuente que ignora el cursor y devuelve todo dos veces da el mismo resultado.
- **D5 · `cursor_invalido` del Intake: `sincronizar` devuelve `{ clase: 'error', error: 'cursor_invalido' }` y no toca nada.** No reinicia desde `null`, porque una base del Intake recreada reutiliza los IDs `P-000n` para otros pedidos, y mezclaría pedidos de solicitantes distintos (riesgo alto del perfil). Si `leerDesde` rechaza (`BaseIncompatible`), `sincronizar` rechaza sin haber cambiado nada, porque la lectura ocurre antes de aplicar.
- **D6 · Persistencia en memoria, con todas las mutaciones serializadas en una cadena de promesas.** Motivo: `decisiones.md` deja la base de datos fuera de la v1, #20 pide el repositorio ficticio en memoria (05:339) y #22 usa datos en memoria. La serialización hace falta porque `subirDocumento` espera al repositorio (que es asíncrono) entre autorizar y registrar. Evidencia (prototipo): `subirDocumento` y `escalar` en paralelo sobre P-0001 se aplican en orden y sin estados intermedios. La cadena sigue andando si una operación rechaza (`then(f, f)`).
- **D7 · `ejecutar` no lanza para ningún `ComandoGestor` bien tipado.** Todo error de dominio sale de `decidir` como valor. El guardado en memoria no falla y ocurre después de `decidir`, en el mismo paso síncrono, así que si algo lanzara no quedaría nada cambiado. No hay validación en tiempo de ejecución de comandos mal formados: los tipos son la guarda, igual que en `decidir` (#20). Test: la tabla de transiciones inválidas del ticket (tomar uno ya tomado, completar uno que nadie tomó, escalar fuera de plantilla, otra tarea, usuario desconocido) con `doesNotReject`, comparando `leerDesde`, `cola` y `ficha` antes y después.
- **D8 · Subir documentos: autorizar, subir y registrar, con un error nuevo y aditivo en el contrato (`sin_documento`).** Ni `Gestor` ni `RepositorioDocumentos` sirven solos: el comando lleva `sha256` y `bytes` pero no contenido, el repositorio recibe contenido y no autoriza, y #20 dice que `decidir` no valida el hash: «eso lo hace `RepositorioDocumentos.subirVersion`» (05:293). `subirDocumento` hace, dentro de la cola de mutaciones:
  1. contenido vacío → `contenido_vacio`, sin tocar nada;
  2. `huellaDocumento` → arma `subir_version`;
  3. `decidir` en seco: si no da `aplicado` (no es el responsable, estado inválido, `repetido`…), devuelve esa decisión y **no sube nada**;
  4. `repositorio.subirVersion` con el mismo `requestId`: si da error (`request_id_reusado`), lo devuelve y no registra;
  5. si el repositorio dio `repetido` y esa versión ya tiene su hecho, devuelve `sin_cambio · repetido`; si no, el paso común de `ejecutar(subir_version)`.

  `ejecutar(subir_version)` registra solo si, después de que `decidir` lo acepta, la versión vigente del repositorio tiene ese `sha256`, esos `bytes` y ese autor. Si no, devuelve `sin_documento`. El chequeo va después de `decidir`, para que quien no es responsable reciba `no_es_responsable` y no se entere de nada del repositorio. Una versión ya registrada no se publica dos veces: con otro `requestId` da `sin_documento` en `ejecutar`, y en el reintento de `subirDocumento` da `sin_cambio · repetido`. Así nunca hay un `version_subida` sin documento. Lo peor que puede pasar es contenido guardado sin hecho, que se arregla reintentando con el mismo `requestId` (el repositorio devuelve `repetido` y el paso 5 registra), mientras esa versión siga siendo la vigente; si otra versión ya la reemplazó, el reintento da `sin_documento` y la anterior queda en el historial sin hecho. Se descartaron: que `ejecutar(subir_version)` registre solo metadatos (deja hechos que mienten), devolver `transicion_invalida` (no es una transición) y quitar `subir_version` del contrato (un cambio más grande). `sin_documento` es aditivo: no cambia `decidir` ni ningún tipo que consuman #22 o #23, y nadie hace un `switch` exhaustivo sobre `ErrorGestor`. Evidencia (prototipo): `subirDocumento` de `pablo` sobre un pedido que no tomó da `no_es_responsable` y deja 0 versiones.
- **D9 · Repositorio ficticio (`crearRepositorioEnMemoria`).** Versiones por pedido, numeradas desde 1, y la vigente es la última. La idempotencia es por `(pedidoId, requestId)`, con huella `sha256 + bytes + por`: igual da `sin_cambio · repetido` y distinta da `request_id_reusado`. El hash se calcula con `node:crypto` (permitido fuera de `contrato/`). Copia los bytes al guardar y al devolver. Solo genera links `linkInterno(pedidoId, n)` (`interno:documentos/<id>/v<n>`), y un `https://` no compila. El Gestor es el único que escribe: crea su repositorio adentro y expone `documentos` como lectura (`vigente`, `historial`, `contenido`). El «link al documento vigente» se deriva de `documentos.vigente(id)?.link` y no se guarda en el pedido, para no duplicar estado.
- **D10 · Ficha (`LecturaEstado.ficha`).** La proyección del Intake, por pedido, funciona así: `pedido_creado` da `recibido`, `falta []` y solicitantes `[solicitante]`; `solicitante_agregado` suma el solicitante, sin repetir y comparando en minúsculas, también después de derivar; `pedido_incompleto` da `incompleto` y `falta = normalizarFaltantes(faltan)`; `datos_completados` resta lo completado y queda `incompleto` si todavía falta algo o `recibido` si no; `derivado_a_triage` marca `derivado`; `mensaje_asociado` y `posible_duplicado` no cambian nada. `armarFicha`: si el pedido está en el Gestor, se usan su estado, su responsable (`null` en `en_triage`) y su `falta`; si no, los de la proyección, con `derivado` mostrado como `en_triage` (no debería pasar, porque `sincronizar` ingresa en el mismo paso). Los solicitantes salen siempre de la proyección (`[]` si no hay, lo que niega por defecto). Un ID desconocido da `undefined`. Devuelve copias. Evidencia (prototipo): P-0002 queda `en_redaccion` con martin y sofia (sofia se sumó después de derivar), P-0009 queda `incompleto · [plazo]`, P-0011 `incompleto · [tipo]` y P-0099 `undefined`.
- **D11 · La ficha no sincroniza al leer.** Muestra lo último que se sincronizó: una lectura no dispara comandos del Triage. Es seguro porque el atraso solo puede negar: los solicitantes solo crecen (el Intake no fusiona ni quita) y el responsable se actualiza en el momento con cada `ejecutar`. Quien arma la app llama a `sincronizar` después de que el Intake procesa mensajes, y el E2E lo hace explícitamente.
- **D12 · `cola(ruta)`: los pedidos en `ESTADO_DE[ruta]` con `responsable === null`, en orden de ingreso al Gestor** (orden de inserción del `Map`), como dice el comentario del contrato. Un pedido escalado entra en la cola de revisión según su ingreso original. Si Legales prioriza de otra forma, ya figura como pendiente en `decisiones.md` («Si alguien ordena prioridades…»).
- **D13 · `leerDesde` del Gestor: misma semántica que el del Intake.** `null` devuelve todo. Un cursor mal formado, de otro origen o posterior al último da `cursor_invalido`. Sin novedades devuelve `[]` y el mismo cursor, y sin hechos con `null` devuelve cursor `null`. Los `id` son `cursor('gestor', n)` y se asignan al publicar. Los hechos se congelan (`Object.freeze`) para que nadie que lea pueda cambiar el estado. El test de privacidad verifica que las claves de cada hecho son exactamente las de su acción (`id, origen, en, pedidoId, requestId, actor, de, a, accion` más `tipo`, `ruta` o `faltan`) y que ninguna está en `CLAVES_CONTENIDO`. También sube un documento con una cadena trampa y verifica que no aparece en `JSON.stringify` de los hechos, las fichas, las colas ni los resultados. Evidencia (prototipo): la trampa no aparece en los hechos.
- **D14 · Reglas de import con test.** `app/src/triage/` importa solo `../contrato/*.ts` y `./*.ts`. `app/src/gestor/` importa eso, `../triage/*.ts` y `node:crypto`. Ninguno importa `intake/` ni usa `console.`. Se hace como test de regex, igual que `reglas.test.ts` (CA-C4), y evita el ciclo de paquetes en código de producto (el Intake ya importa `app/src/contrato`).
- **D15 · El E2E vive en `app/test/gestor/demo.e2e.test.ts`** e importa `../../../intake/src/bandeja.ts` y `store.ts` solo desde el test. Hace `leerBandeja(DEMO)`, `abrirStore(':memory:')`, `procesarNuevos`, `crearGestor({ intake: store })` y `sincronizar`. Después verifica las tres colas de D2, que P-0009 y P-0011 no están en ninguna cola y tienen ficha `incompleto`, y que un segundo `sincronizar` no cambia nada. Evidencia: el research importó `intake/src` desde fuera de `intake/` y anduvo (40 hechos, `tsc` limpio), y el prototipo de D1 hizo lo mismo con el `tsconfig` de `app/`. Hace falta `intake/node_modules` (`postal-mime`), que el paso «preparar» del perfil ya instala. Se descartó ponerlo en `intake/test/`: haría que los tests del Intake dependan de módulos de `app/` además del contrato.
- **D16 · Reloj y usuarios inyectados.** `crearGestor({ intake, ahora, usuario? })` arma un `Contexto { ahora: ahora(), usuario }` por comando. Por defecto `usuario` es `usuarioPorId` de los ficticios. Los tests usan un reloj fijo que avanza de a un segundo. Todos los datos son ficticios `empresa.test`.
- **D17 · Docs.** En el `README.md` raíz, `src/triage/` y `src/gestor/` dejan de decir «(#21, pendiente)» (el test CA-C3 solo exige las rutas). `app/README.md` suma una sección corta por módulo: cómo crear el Gestor, `sincronizar`, que las reglas del Triage son un supuesto y dónde se cambian, y que el estado vive en memoria.

## Design Questions

Ninguna abierta. Las reglas de ruteo son un supuesto que el ticket pide dejar como tabla editable (D2). La persistencia está fijada por `decisiones.md` (D6). El orden de la cola lo fija el contrato (D12). El resto se dedujo del repo o se probó con el prototipo.

## Resolved Design Questions

- **Q1 · ¿Lógica real o mocks? → Mocks sin estado** (decidido por el dueño después de abrir la PR #28). Rationale: «no tiene que estar funcionando real, tiene que devolver en base al input, sin lógica adentro». Triage y Gestor pasan a responder solo con lo que reciben, sin estado, validaciones, idempotencia, cursor ni serialización. Esta decisión reemplaza D3–D13 y D17. La spec del cambio está en `08-mocks.md`, y cuando contradice a 04/05/06, vale 08. Descartadas: un mock con un Map mínimo y dejar lo real sumando mocks aparte. Consecuencia: los criterios del ticket sobre idempotencia, transiciones inválidas y colas a partir del Intake dejan de cumplirse a propósito.

## Patterns to follow

**Resultados como uniones por `clase`** (actual, `app/src/contrato/gestor.ts`):
```ts
export type Decision =
  | { readonly clase: 'aplicado'; readonly pedido: PedidoGestor; readonly hecho: DatosHechoGestor }
  | { readonly clase: 'sin_cambio'; readonly motivo: 'repetido' | 'ya_estaba'; readonly pedido: PedidoGestor }
  | ({ readonly clase: 'error' } & ErrorGestor);
```
Propuesto: `ResultadoSincronizacion` y `ResultadoSubirDocumento` usan la misma clave `clase`.

**Lectura con cursor** (actual, el `leerDesde` del Intake según D9 de #20). Propuesto para el Gestor:
```ts
async leerDesde(desde: Cursor | null): Promise<LecturaHechos<HechoGestor>> {
  const n = desde === null ? 0 : numeroDeCursor('gestor', desde);
  if (n === undefined || n > this.#hechos.length) return { clase: 'cursor_invalido' };
  const hechos = this.#hechos.slice(n);
  return { clase: 'ok', hechos, cursor: hechos.at(-1)?.id ?? desde };
}
```

**Decidir y después guardar, sin `await` entre medio** (propuesto, `gestor.ts`):
```ts
#aplicar(c: ComandoGestor): Decision {
  const d = decidir(this.#pedidos.get(c.pedidoId), c, { ahora: this.#ahora(), usuario: this.#usuario });
  if (d.clase === 'aplicado') {
    this.#pedidos.set(d.pedido.id, d.pedido);
    this.#hechos.push(Object.freeze({ id: cursor('gestor', this.#hechos.length + 1), ...d.hecho }));
  }
  return d;
}
#enSerie<T>(f: () => T | Promise<T>): Promise<T> {
  const p = this.#cola.then(f, f); this.#cola = p.catch(() => undefined); return p;
}
```

**Cursor y datos juntos** (actual, el Intake guarda `cursores` en la misma transacción `BEGIN IMMEDIATE` que la tanda, `intake/src/store.ts`). Propuesto: en `sincronizar`, por cada hecho nuevo, `conHechoIntake`, `comandosDeTriage` → `#aplicar` y `#cursorIntake = h.id`, todo en el mismo paso síncrono.

**E2E sobre la demo** (actual, `intake/test/hechos.e2e.test.ts:1-8`):
```ts
const DEMO = fileURLToPath(new URL('../fixtures/bandeja-demo', import.meta.url));
const { mensajes, errores } = await leerBandeja(DEMO);
const s = abrirStore(':memory:'); s.procesarNuevos({ mensajes, errores });
```
Propuesto: lo mismo desde `app/test/gestor/demo.e2e.test.ts`, con `new URL('../../../intake/fixtures/bandeja-demo', import.meta.url)`, y después `crearGestor({ intake: s, ahora })` y `sincronizar()`.

**Tests de privacidad y de reglas** (actual: claves exactas por acción en `intake/test/hechos.test.ts:173-185` y regex de imports en `app/test/contrato/reglas.test.ts:9-15`). Propuesto: `app/test/gestor/privacidad.test.ts` con la tabla de claves de `HechoGestor` por acción y una cadena trampa en el documento, y `app/test/gestor/reglas.test.ts` para los imports de D14. Los nombres de los tests llevan el `CA-` de la spec funcional.
