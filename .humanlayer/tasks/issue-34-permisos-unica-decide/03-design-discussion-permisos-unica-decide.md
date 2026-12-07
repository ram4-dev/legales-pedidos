---
task: issue-34-permisos-unica-decide
type: design-discussion
repo: ram4-dev/legales-pedidos
branch: agent/issue-34-api-de-permisos-unica-que-decide-consult-sj5l
sha: 53c8b23389766279639c9438e6d70244dc539829
---

# Design discussion · API de permisos, única que decide

## Summary of change request

Hoy la API de permisos decide qué ve cada persona de **un** pedido (`GET /pedidos/{id}` y `/estado`), pero el servicio app decide por su cuenta en cuatro lugares (tablero de Legales, descarga de adjunto, entrega del documento final, «mis pedidos») con `camposVisibles` y `rolSobre`. El dueño eligió la opción **B3**: app arma las fichas en el momento y se las manda a permisos en la pregunta; permisos responde solo decisiones. Hay que sumar una consulta por lote y una consulta puntual (adjunto o entrega) como endpoints internos firmados con cuerpo, un hecho de auditoría `listado` por consulta por lote, y que app deje de importar las reglas.

## Current State

- Una persona de Legales abre su tablero y ve dos listas: pedidos incompletos que nadie tomó y los que tiene asignados. De cada fila ve el tipo, y además estado, responsable y lo que falta. Otro rol recibe «no encontrado».
- Quien tomó un pedido puede descargar sus adjuntos; nadie más (404).
- El solicitante de un pedido completado puede descargar el documento entregado; nadie más (404).
- Cada persona ve en «mis pedidos» la lista de pedidos en los que es solicitante.
- Abrir un pedido o su estado deja un registro de acceso (permitido o denegado) que el admin ve en Auditoría y que entra en la métrica de accesos denegados. Abrir el tablero, «mis pedidos», un adjunto o una entrega no deja registro.
- Si la API de permisos está caída, el tablero, «mis pedidos», adjuntos y entregas siguen funcionando, porque esas cuatro decisiones no pasan por ella.

## Desired End State

- Lo que ve cada persona en las cuatro pantallas es exactamente lo de hoy (mismos tests de comportamiento, mismo E2E).
- Cada carga del tablero o de «mis pedidos» hace **una** pregunta a permisos y deja **un** registro `listado` (quién, cuándo, cuántos pedidos ve), sin IDs ni campos.
- Cada descarga de adjunto o de entrega de un pedido existente pregunta a permisos y deja un registro de acceso permitido o denegado, como abrir un pedido.
- Si permisos no responde o responde algo fuera de contrato: tablero y «mis pedidos» vacíos, adjunto y entrega en 404. Nunca se muestra de más.
- En Auditoría aparecen las filas `listado` (con la columna Pedido vacía). Métricas no cambia de forma: el `listado` no cuenta como acceso permitido ni denegado.
- El código de app ya no contiene ninguna regla de visibilidad por pedido.

## What we're not doing

- No cambia `GET /pedidos/{id}` ni `/pedidos/{id}/estado`, ni el proxy del front, ni la UI del front.
- No se agrega un indicador nuevo a Métricas ni una columna «cantidad» a la vista de Auditoría.
- No se agrega a permisos la noción de «pantalla» (tablero o mis pedidos): app elige los candidatos y compone la pantalla; permisos decide qué se ve de cada candidato.
- No se mueve a permisos el control de acceso a pantallas por rol (`esDeLegales` para tablero, acciones y versiones; `esAdmin` para Auditoría, Métricas y avisos).
- No se cambia la ventana de ±60 s ni se agrega protección contra repetición (nonce): la v2 hereda el modelo de la v1.
- No hay cache de decisiones ni lista guardada por persona.
- No se resuelve la escala por encima del tope de cuerpo (miles de pedidos): se documenta.

## Proposed End State Architecture

### 1. Forma de los datos (contrato)

Dos lugares del contrato, con un dueño cada uno:

**Reglas** (`app/src/contrato/permisos.ts`, las importa solo api-permisos):

```ts
export const ACCESOS = ['adjunto', 'entrega'] as const;
export type Acceso = (typeof ACCESOS)[number];

// Lo que permisos responde por cada pedido visible. Nunca datos de la ficha.
export interface DecisionVisible {
  readonly id: string;
  readonly rol: RolSobrePedido;                 // nunca 'otro_empleado': ese no ve nada y no aparece
  readonly campos: readonly CampoVisible[];     // no vacío
}

// Solo las fichas con al menos un campo visible, en el orden recibido. u undefined -> [].
export function decidirVisibles(u: Usuario | undefined, fichas: readonly FichaEstado[]): readonly DecisionVisible[];

// adjunto: camposVisibles(u, f) incluye 'adjuntos'.
// entrega (regla nueva): u definido, rolSobre(u, f) === 'solicitante' y f.estado === 'completado'.
//   El admin ya es otro_empleado en rolSobre: no hace falta un chequeo aparte.
export function puedeAcceder(a: Acceso, u: Usuario | undefined, f: FichaEstado): boolean;
```

**Consultas entre servicios** (`app/src/contrato/servicios.ts`):

```ts
export const RUTA_VISIBLES = '/interno/permisos/visibles';
export const RUTA_ACCESO = '/interno/permisos/acceso';
export const TOPE_CONSULTA = 1024 * 1024;   // bytes del cuerpo de una consulta; más, 404

// Ida (las valida permisos)
export interface ConsultaVisibles { readonly usuario: UsuarioId | null; readonly fichas: readonly FichaEstado[] }
export interface ConsultaAcceso { readonly acceso: Acceso; readonly usuario: UsuarioId | null; readonly ficha: FichaEstado }
export function consultaVisibles(x: unknown): ConsultaVisibles | undefined;
export function consultaAcceso(x: unknown): ConsultaAcceso | undefined;

// Vuelta (las valida app)
export type RespuestaVisibles = { readonly clase: 'ok'; readonly visibles: readonly DecisionVisible[] };
export type RespuestaAcceso = { readonly clase: 'permitido' } | { readonly clase: 'denegado' };
export function respuestaVisibles(x: unknown, pedidas: readonly FichaEstado[]): RespuestaVisibles | undefined;
export function respuestaAcceso(x: unknown): RespuestaAcceso | undefined;

// El puerto que usa app. Nunca rechaza: cualquier falla o respuesta fuera de contrato es negar.
export interface DecisorPermisos {
  visibles(usuario: UsuarioId | null, fichas: readonly FichaEstado[]): Promise<readonly DecisionVisible[]>;   // falla -> []
  acceso(a: Acceso, usuario: UsuarioId | null, ficha: FichaEstado): Promise<boolean>;                         // falla -> false
}
export function decisorHttp(d: DestinoInterno, avisar?: (linea: string) => void): DecisorPermisos;   // aviso fijo, sin URL ni secreto
```

Validación:
- `consultaVisibles`/`consultaAcceso`: objeto con claves conocidas; `usuario` string o `null`; cada ficha con la función interna `ficha(x, id)` que hoy valida `respuestaFicha` (mismo criterio), tomando `id` de la propia ficha. Una ficha inválida o un `id` repetido invalidan la consulta entera (como `mapear`). `acceso` en `ACCESOS`.
- `respuestaVisibles`: `clase === 'ok'`; cada elemento con **exactamente** las claves `id`, `rol`, `campos`; `id` entre los de `pedidas` y sin repetir; `rol` en `ROLES_SOBRE_PEDIDO`; `campos` no vacío, sin repetir, todos en `CAMPOS_VISIBLES`. No compara contra `QUE_VE` (eso sería volver a decidir en app). Cualquier falla → `undefined` → el decisor devuelve `[]`.
- `respuestaAcceso`: exactamente `{clase:'permitido'}` o `{clase:'denegado'}`.

**Hecho `listado`** (`app/src/contrato/hechos.ts`), dentro de `HechoPermisos`, mismo flujo de cursores:

```ts
interface BasePermisos extends SinContenido {
  readonly id: Cursor; readonly origen: 'permisos'; readonly en: string; readonly usuario: UsuarioId | null;
}
export type HechoPermisos = BasePermisos & (
  | { readonly accion: 'acceso_permitido' | 'acceso_denegado'; readonly pedidoId: string }
  | { readonly accion: 'listado'; readonly cantidad: number; readonly pedidoId?: never });   // cantidad = decisiones devueltas
export type DatosHechoPermisos = /* HechoPermisos sin id, origen ni en (Omit distributivo) */;
```

El validador `hechoPermisos` de `servicios.ts` pasa a despachar por `accion`: 6 claves exactas en cada variante (`id, origen, en, usuario, accion` + `pedidoId` o `cantidad`), `cantidad` entero seguro ≥ 0.

#### Dos formas del límite app ↔ permisos (skill `architect`)

| | Forma A: transporte genérico | Forma B: puerto `DecisorPermisos` (elegida) |
|---|---|---|
| Qué expone el contrato | `llamarInterno(d, ruta, cuerpo)` y los validadores | además, `DecisorPermisos` y `decisorHttp` |
| Quién arma cuerpos, valida y traduce fallas | cada uno de los 4 usos en `circuito.ts` | solo `decisorHttp` |
| Qué sabe quien llama | rutas, firma, `Llamada`, `FallaInterna`, validador | `visibles(...)` → lista, `acceso(...)` → boolean |
| Dueño de «falla = negar» | 4 lugares (uno olvidado = muestra de más) | 1 lugar, con test propio |
| Tests de app | necesitan un servidor HTTP falso | un `DecisorPermisos` en memoria basta |

Se elige B: un solo dueño del estado «la respuesta de permisos es válida o se niega», y `circuito.ts` no conoce HTTP ni firma. Es el mismo patrón que `fuenteHechosHttp` → `FuenteHechos<HechoPermisos>`.

Dentro de app hay una segunda frontera (`http.ts` ↔ `circuito.ts`): o `circuito` expone «fotos» y `http.ts` orquesta la pregunta, o `circuito` recibe el decisor y la firma de `Circuito` no cambia. Se elige lo segundo: `http.ts` sigue sin saber de permisos más allá de pasar la dependencia, y la regla «nada de red dentro de `enSerie`» queda en un solo archivo, que es el que verifica `reglas.test.ts`.

### 2. Firma v2 con cuerpo

- Texto firmado v2: `` `v2\n${metodo}\n${ruta}\n${t}\n${sha256hex(cuerpo)}` `` (SHA-256 de los bytes exactos que viajan, con `crypto.subtle.digest`, hex en minúsculas). v1 queda igual: `` `v1\n${metodo}\n${ruta}\n${t}` ``.
- Cabecera igual en las dos (`x-firma-servicio: t=<t>,f=<hex>`, mismo `FORMATO_FIRMA`, misma ventana de ±60 s, `crypto.subtle.verify`). La versión **no viaja**: la elige quien verifica según la ruta (las `GET` de #32 exigen v1; los `POST` nuevos exigen v2). Así no hay degradación posible por cabecera, y los prefijos `v1`/`v2` separan los dominios (probado: una firma v1 no valida como v2 ni al revés).
- API nueva, explícita, al lado de la actual:
  ```ts
  export async function firmarConCuerpo(secreto: string, metodo: string, ruta: string, cuerpo: Uint8Array, t?: number): Promise<string>;
  export async function verificarFirmaConCuerpo(valor: unknown, secreto: string, metodo: string, ruta: string, cuerpo: Uint8Array, ahora?: number): Promise<VerificacionFirma>;   // nunca rechaza
  ```
  `textoFirmado` interno recibe el hash opcional; `firmarPedido`/`verificarFirma` no cambian de firma ni de comportamiento.
- `llamarInterno(d, ruta, cuerpo?: unknown)`: sin `cuerpo`, el `GET` de hoy; con `cuerpo`, `POST` con `JSON.stringify(cuerpo)` codificado a UTF-8 una sola vez, `content-type: application/json`, firma v2 sobre esos mismos bytes y sobre el `href` sin origen (igual que hoy). Mismo `Llamada`, mismo timeout, `redirect: 'error'`.

### 3. api-permisos: endpoints internos

```
POST /interno/permisos/visibles   cuerpo ConsultaVisibles  -> 200 {"clase":"ok","visibles":[{"id","rol","campos"}...]}
POST /interno/permisos/acceso     cuerpo ConsultaAcceso    -> 200 {"clase":"permitido"} | {"clase":"denegado"}
```

Orden en `http.ts` (todo lo que no llega al final es el 404 fijo de siempre, sin hecho):
1. `req.url` crudo igual a la ruta (sin query), método `POST`, `deps.interno` presente.
2. Leer el cuerpo con tope `TOPE_CONSULTA` (archivo nuevo `cuerpo.ts`, mismo patrón que `leerJson` de app: pasado el tope sigue leyendo sin guardar, para no cortar la conexión a mitad). Pasado el tope → 404.
3. `verificarFirmaConCuerpo(cabecera, secreto, 'POST', req.url, bytes)`; inválida → 404. Se verifica **antes** de parsear: no se parsea nada sin firma.
4. `JSON.parse` + `consultaVisibles`/`consultaAcceso`; inválido → 404 y aviso fijo.
5. Resolver usuario con `usuarioPorId` (desconocido o `null` = `undefined`), decidir con `decidirVisibles`/`puedeAcceder`, registrar el hecho; si el registro falla → 404 (como hoy en `autorizar`).
6. Responder solo la decisión. La respuesta se arma copiando `id`, `rol`, `campos`: nada de la ficha recibida sale.

Usuario desconocido o `null` en el lote: `{"clase":"ok","visibles":[]}`, idéntico byte a byte a la respuesta para quien no ve nada (p. ej. el admin). Se registra igual un `listado` con `usuario: null` y `cantidad: 0`.

La lógica va a un archivo nuevo `api-permisos/src/decision.ts` (`decidirLote(consulta, deps)`, `decidirAcceso(consulta, deps)`); `consulta.ts` (GET de #32) no cambia. `registro.ts` acepta `DatosHechoPermisos`.

### 4. app: fichas fuera de la cola, una sola foto

Patrón para los cuatro usos: **un tramo `enSerie` saca una foto con todo lo necesario (fichas y, si corresponde, los bytes a servir); se suelta la cola; se pregunta a permisos; se devuelve la foto o nada.**

```ts
tablero: async (u) => {
  if (!esDeLegales(u)) return undefined;                       // acceso a la pantalla por rol, como acciones y versiones
  const foto = await enSerie(async () => candidatosTablero(u)); // { incompletos: Candidato[], mios: Candidato[] } con ficha y tipo
  const vs = new Map((await decisor.visibles(u.id, [...foto.incompletos, ...foto.mios].map((c) => c.ficha))).map((d) => [d.id, d]));
  return { incompletos: filas(foto.incompletos, vs), mios: filas(foto.mios, vs) };   // fila solo si hay decisión; tipo siempre; estado/responsable/falta según d.campos
},
adjunto: async (u, id, n) => {
  const foto = await enSerie(async () => fichaYAdjunto(id, n));  // undefined si el pedido no existe
  if (foto === undefined) return undefined;
  return (await decisor.acceso('adjunto', u.id, foto.ficha)) ? foto.descarga : undefined;   // descarga undefined si no hay ese adjunto
},
entrega:    /* igual, con 'entrega' y la versión vigente con su contenido en la foto */,
misPedidos: async (u) => {
  const fichas = await enSerie(async () => todasLasFichas());
  return (await decisor.visibles(u.id, fichas)).filter((d) => d.rol === 'solicitante').map((d) => d.id).sort();
},
```

Por qué no hace falta volver a la cola a re-verificar: la decisión y lo que se sirve salen de **la misma foto**, tomada en un único tramo serializado. La respuesta es exactamente la que el código de hoy habría dado si el pedido se hubiera atendido en ese punto de la cola; lo único que cambia es que sale más tarde. Un cambio posterior (escalar, completar) afecta a los pedidos que se encolan después, igual que hoy afecta a los que quedan detrás en la cola. Re-leer y comparar en un segundo tramo agregaría un camino de error más (y un segundo tramo por uso) sin cerrar ninguna ventana nueva.

Candidatos:
- Tablero: los mismos que hoy (incompletos del Intake sin Gestor + pedidos del Gestor con `responsable === u.id`). Elegir candidatos es componer la pantalla, no autorizar: lo que se ve de cada uno lo decide permisos, y una fila sin decisión no se muestra.
- Mis pedidos: **todos** los pedidos (prefiltrar por email sería la regla de solicitante). Se queda con `rol === 'solicitante'` de lo que respondió permisos.
- Adjunto y entrega: se pregunta siempre que el pedido exista, aunque el índice o la versión no existan, para que quede el hecho. Pedido inexistente → 404 sin preguntar (no hay ficha que mandar).
- Lote vacío (sin candidatos): se pregunta igual, para que quede el `listado`.

Dependencias: `OpcionesCircuito` y `OpcionesServidor` suman `decisor: DecisorPermisos` **obligatorio** (sin valor por defecto que permita). `main.ts`: `decisor: decisorHttp(e.permisos, avisar)`. `permisos: FuenteHechos<HechoPermisos>` queda como está.

```mermaid
sequenceDiagram
  participant N as Navegador
  participant A as app (circuito)
  participant Q as cola enSerie
  participant P as api-permisos
  N->>A: GET /api/legales/tablero (x-user)
  A->>A: esDeLegales(u) o 404
  A->>Q: foto: candidatos con ficha y tipo
  Q-->>A: foto (cola libre)
  A->>P: POST /interno/permisos/visibles (firma v2, {usuario, fichas})
  P->>P: tope, firma, validar, decidirVisibles, registrar listado
  P-->>A: {clase:ok, visibles:[{id,rol,campos}]}
  A->>A: respuestaVisibles(x, fichas) o []
  A-->>N: filas de la foto con los campos decididos
```

### 5. Auditoría, Métricas, lectura

- `lectura/index.ts`: `ACCIONES_PERMISOS` suma `listado`.
- `auditoria/index.ts`: `EntradaAuditoria` pasa a unión; la variante `listado` es `{ id, origen: 'permisos', en, quien, accion: 'listado', cantidad }`, **sin** `pedidoId`. El filtro por pedido la excluye sola. La vista del front la muestra con la columna Pedido vacía (`texto(undefined)` da `''`), sin cambios de UI.
- `metricas/index.ts`: el `listado` se marca como visto pero no suma a `permitidos` ni `denegados`; `Indicadores` no cambia de claves (lo fija CA-F28).

### 6. Tests

| Área | Cambio |
|---|---|
| `app/test/contrato/permisos.test.ts` | tabla completa de `puedeAcceder('entrega', …)` (solicitante+completado sí; incompleto, otro empleado, admin con su email entre solicitantes, Legales responsable y otro: no) y de `'adjunto'`; `decidirVisibles` contra `camposVisibles` en `FICHAS` × usuarios, orden y exclusión de `otro_empleado`, `u` undefined → `[]` |
| `app/test/contrato/servicios.test.ts` | v2: tabla tipo H26 (cuerpo alterado, método, ruta, `t` fuera de ventana, firma v1 presentada como v2 y al revés, secreto distinto, cuerpo de otro pedido) y comparación con `createHmac` como H25; validadores de ida y vuelta con casos inválidos (claves extra, id repetido, id no pedido, campos vacíos o desconocidos, rol inválido); `llamarInterno` con cuerpo contra un `node:http` real; `decisorHttp` niega ante cada `FallaInterna` y ante fuera de contrato; `hechoPermisos` con `listado` |
| `app/test/servidor/ayudas.ts` | `levantar(secreto, { decisor })`: por defecto un `DecisorPermisos` **en memoria** que llama a `decidirVisibles`/`puedeAcceder` del contrato (los tests sí pueden importarlas; la prohibición es sobre `app/src`). Así los 39 tests que usan `levantar()` (muchos pasan por el tablero vía `tablero`, `asignados` o `flujoBasico`) no cambian de helper ni de expectativas. `DECISOR_CAIDO` (siempre niega) para los tests de falla. `levantarConPermisos` pasa `decisorHttp` contra el permisos hijo, con el mismo truco de referencia mutable que ya usa para `fuente` |
| `app/test/servidor/reglas.test.ts` | nuevo: en `app/src` salvo `contrato/`, ninguna aparición de `\b(camposVisibles\|rolSobre\|QUE_VE\|decidirVisibles\|puedeAcceder)\b`; el test de tramos `enSerie` suma `/\bdecisor\b/` a lo prohibido |
| `app/test/servidor/cola.test.ts` | el permisos falso también atiende `visibles` y `acceso` pidiendo antes la ficha a app; tablero, mis pedidos, adjunto y entrega responden en < `TIEMPO_MAXIMO_MS / 2` |
| nuevos de app con `DECISOR_CAIDO` | tablero `{incompletos:[],mios:[]}`, mis pedidos `[]`, adjunto y entrega 404 |
| `app/test/servidor/privacidad.test.ts:118-122` | la lista blanca de claves de entrada suma `cantidad` (único cambio de expectativa, permitido por el ticket) |
| `solicitante.test.ts`, `transversales.test.ts`, `front/test/levantar.test.ts` | revisar los que cuentan hechos exactos sin filtro por pedido: los `listado` y los accesos de adjunto/entrega nuevos solo cambian la cuenta si el test pasa por esas pantallas; los filtrados por `pedidoId` no cambian |
| `api-permisos/test/interno.e2e.test.ts` | por cada ruta nueva: sin firma, firma v1, cuerpo alterado, método `GET`/`PUT`, ruta cambiada (incluida la otra ruta nueva y con `?x=1`), firma del cuerpo de otro pedido, cuerpo > tope, JSON inválido firmado, consulta inválida firmada → `igualA404`, sin hecho nuevo. Usuario desconocido y `null` → bytes idénticos a los del admin |
| `api-permisos/test/privacidad.test.ts` | respuesta con claves exactas `id, rol, campos`; el texto no contiene emails, estados ni faltantes de las fichas recibidas |
| `api-permisos/test/registro.test.ts`, `servicio.e2e.test.ts` | forma del `listado`; un hecho por lote (no por fila); cuentas exactas actualizadas |
| `api-permisos/test/paquete.test.ts` | sin cambio de reglas; los archivos nuevos cumplen (solo `node:*`, `./*.ts`, el index del contrato) |

### 7. Docs

- `docs/decisiones.md`: quién decide qué (permisos decide toda visibilidad por pedido; app elige candidatos, compone pantallas y controla acceso a pantallas por rol), la consulta por lote, por qué app manda las fichas (B3 frente a B2, A y B1), la entrega como regla en `permisos.ts`, y la tabla «Controles de privacidad» al día: las tres primeras filas pasan de «A construir» a hechas en la API de permisos.
- `api-permisos/README.md`: los dos endpoints con ejemplo de pedido y respuesta, el tope, el 404 único, el formato v2 de la firma y cómo conviven v1 (GET) y v2 (POST), el hecho `listado`. `api-permisos/test/docs.test.ts` suma esas frases.
- `app/README.md:107`: reemplazar el párrafo «hasta la autorización por lote…» por el uso de `DecisorPermisos`/`decisorHttp`; `app/test/servidor/docs.test.ts` deja de exigir `camposVisibles` y `rolSobre` y exige `DecisorPermisos`, `decisorHttp`, `/interno/permisos/visibles`.
- `app/src/contrato/documentos.ts:21`: el comentario «autoriza quien llama con camposVisibles» pasa a «autoriza la API de permisos».

## Decisiones tomadas

1. **Puerto `DecisorPermisos` en el contrato, no transporte genérico** (forma B de arriba). Motivo: un solo dueño de «falla o fuera de contrato = negar»; mismo patrón que `fuenteHechosHttp`.
2. **Dos endpoints: `/interno/permisos/visibles` y `/interno/permisos/acceso` (con `acceso: 'adjunto' | 'entrega'`).** Motivo: el ticket pide lote y consultas puntuales; una sola ruta puntual con discriminante es una unión de tipos más y una ruta menos que proteger. Sin query: `req.url` debe ser igual a la ruta.
3. **La consulta puntual responde `permitido`/`denegado`, sin rol ni campos.** Motivo: app solo necesita sí o no; menos datos en la vuelta.
4. **Firma v2 = v1 + `\n<sha256hex del cuerpo>` con prefijo `v2`; la versión la decide la ruta, no la cabecera.** Evidencia: prototipo en `/tmp/claude-1001/-home-agents--t3-worktrees-legales-pedidos-agent-issue-34-api-de-p-19d3df6a6316e4ea/f49d84af-1f3a-4bb7-870d-30e042844735/scratchpad/firma.mjs`: v1 no valida como v2 ni al revés; cuerpo alterado y método cambiado dan inválida; con `fetch` y un cuerpo con «ñ» y «é», el hash de los bytes recibidos por `node:http` coincide con el firmado (86 bytes enviados y recibidos).
5. **Funciones nuevas `firmarConCuerpo`/`verificarFirmaConCuerpo`** en vez de un parámetro opcional en las existentes. Motivo: un opcional que cambia la versión del protocolo es implícito; las de #32 quedan intactas con sus tests.
6. **Tope de cuerpo 1 MiB (`TOPE_CONSULTA`).** Evidencia: prototipo `/tmp/claude-1001/-home-agents--t3-worktrees-legales-pedidos-agent-issue-34-api-de-p-19d3df6a6316e4ea/f49d84af-1f3a-4bb7-870d-30e042844735/scratchpad/tam.mjs`: 50 fichas ≈ 10 KiB, 1000 ≈ 205–287 KiB, 5000 ≈ 1–1,4 MiB (peor caso de faltantes y 1–3 solicitantes). La demo es en memoria con decenas de pedidos; 1 MiB cubre unos 4000. Por encima, permisos da 404 y app niega (vacío): se documenta como límite conocido.
7. **Firma verificada antes de parsear; cuerpo leído con tope sin cortar la conexión.** Motivo: no parsear entrada sin autenticar; patrón de `leerJson` en `app/src/servidor/http.ts:42-57`.
8. **Cuerpo inválido, pasado de tope o firma inválida → el 404 fijo, sin hecho.** Motivo: app trata todo no-200 como falla → niega, así que el resultado visible es el de denegar (lo que pide el ticket) y no hay un camino de «ve todo». Un cuerpo inválido firmado es un error de app, no un acceso de una persona; deja aviso fijo.
9. **Una ficha inválida o un id repetido invalidan el lote entero.** Motivo: mismo criterio que `mapear` en las respuestas de app; app arma las fichas con tipos, así que una inválida es un error o una alteración.
10. **El validador de vuelta exige claves exactas y ids entre los pedidos, pero no compara contra `QUE_VE`.** Motivo: detecta una respuesta con datos de más o inventada sin que app vuelva a decidir.
11. **Una sola foto por uso, sin re-verificar en un segundo tramo.** Motivo: decisión y datos salen del mismo tramo serializado; la respuesta equivale a la de hoy atendida en ese punto de la cola (ver sección 4). Mantiene un tramo `enSerie` por uso (el test exige ≥ 15).
12. **`esDeLegales` sigue en app para el tablero.** Motivo: es acceso a una pantalla por rol (igual que acciones y versiones), no una regla sobre un pedido; el ticket pide mismo comportamiento visible (404 para otros roles) y solo saca de app `camposVisibles`, `rolSobre` y `QUE_VE`. Además evita una llamada.
13. **Candidatos del tablero = los de hoy; en mis pedidos, todos.** Motivo: elegir filas compone la pantalla; prefiltrar mis pedidos por email sería copiar la regla de solicitante.
14. **`tipo` siempre visible y orden de app.** App recorre sus candidatos y busca la decisión por id; `tipo` no es un `CampoVisible` y hoy se muestra siempre.
15. **Falla de permisos: tablero `{incompletos:[], mios:[]}` con 200, mis pedidos `[]`, adjunto y entrega 404.** Motivo: el ticket acepta «vacíos o 404»; vacío es la forma de «no ve nada» que devuelve el decisor, sin rama extra. Queda el aviso fijo en stderr.
16. **Se pregunta aunque no haya candidatos, o aunque el adjunto o la versión no existan (si el pedido existe).** Motivo: un `listado` por carga y un hecho por consulta puntual, sin ramas que cambien la auditoría según el contenido.
17. **`listado` vive dentro de `HechoPermisos` (unión por `accion`), sin `pedidoId`, con `cantidad` = decisiones devueltas.** Motivo: mismo registro, cursor, espejo y lectura; sin IDs de contenido como pide el ticket.
18. **Métricas ignora `listado` en la proporción de accesos denegados y no suma indicadores.** Evidencia: CA-F28 fija las claves exactas de `Indicadores`.
19. **Auditoría muestra el `listado` sin cambios de UI** (columna Pedido vacía). Motivo: el front ya tolera claves faltantes (`texto()` en `front/web/src/components/comunes.tsx:114`).
20. **`decisor` obligatorio en `OpcionesCircuito`/`OpcionesServidor`.** Motivo: un valor por defecto podría permitir en silencio.
21. **`levantar()` de los tests usa un decisor en memoria con las reglas reales del contrato.** Motivo: los 39 tests con `levantar()` siguen igual y rápidos; HTTP y firma los cubren `levantarConPermisos`, `cola.test.ts` y los e2e de api-permisos.
22. **El test sobre fuentes recorre `app/src` salvo `contrato/`** y prohíbe también `decidirVisibles` y `puedeAcceder`. Motivo: `contrato/` es el código compartido que importa api-permisos; las reglas nuevas son reglas igual que las tres que nombra el ticket.
23. **La v2 hereda la ventana de ±60 s sin nonce.** Motivo: el ticket pide la misma ventana; una repetición dentro de la ventana solo duplica un hecho, igual que con la v1.
24. **Decisión del coordinador (ajusta la 21).** El decisor en memoria de `levantar()` se mantiene, pero además cada uno de los cuatro usos (tablero, «mis pedidos», adjunto, entrega) tiene al menos un test de integración en `app/test/servidor/` contra el **proceso real** de api-permisos (`levantarConPermisos`) que comprueba la misma salida visible que hoy, incluidas las denegaciones (otro empleado, admin, Legales no responsable, pedido incompleto para la entrega); otro con permisos caído (proceso hijo terminado) o devolviendo algo fuera de contrato (servidor falso) que da tablero y «mis pedidos» vacíos y adjunto y entrega en 404; y otro que comprueba que el hecho `listado` llega a `/api/auditoria` con la forma correcta y sin IDs de pedido. Motivo: el decisor en memoria prueba las reglas, no el cable; los usos tienen que estar probados de punta a punta con la firma v2, el tope y los validadores reales. Van en `app/test/servidor/permisos-decide.test.ts` (05 §10).
25. **`puedeAcceder` y `DecisorPermisos.acceso` devuelven `'permitido' | 'denegado'` (`ResultadoAcceso`), no un booleano.** Evidencia: `CA-C5` (`app/test/contrato/reglas.test.ts`) prohíbe la palabra `boolean` en `app/src/contrato/`, y `DecisorPermisos` necesita escribir el tipo de retorno. La unión además coincide con `RespuestaAcceso.clase`. Decidido al escribir las specs.
26. **Las claves de más en la consulta de ida se ignoran; en la vuelta invalidan.** Motivo: la ida usa el mismo criterio que `respuestaFicha` (copia clave por clave y nada de lo que sobra se usa ni se devuelve); la vuelta la valida app para detectar una respuesta con datos de más (D10). Decidido al escribir las specs.

## Design Questions

Ninguna. El ticket fija B3, las rutas bajo `/interno/`, la firma con hash del cuerpo, un hecho por listado, negar ante falla y el comportamiento visible; lo demás se decidió arriba con evidencia o por patrón del repo.

## Resolved Design Questions

(vacío)

## Patterns to follow

**HTTP fuera de la cola, después lo local** (`app/src/servidor/circuito.ts`, `auditoria`):

```ts
// actual
auditoria: async (u, pedidoId) => {
  if (!esAdmin(u)) return undefined;
  await espejo.actualizar();
  return enSerie(async () => { sincronizado(await auditoria.sincronizar()); return auditoria.entradas(/*…*/); });
},
// propuesto (orden inverso: foto local, después la pregunta)
adjunto: async (u, pedidoId, indice) => {
  const foto = await enSerie(async () => fichaYAdjunto(pedidoId, indice));
  if (foto === undefined) return undefined;
  return (await decisor.acceso('adjunto', u.id, foto.ficha)) ? foto.descarga : undefined;
},
```

**Cliente HTTP que nunca rechaza + validador de vuelta** (`servicios.ts`, `fuenteHechosHttp` y `respuestaFicha`):

```ts
// actual
leerDesde: async (desde) => {
  const l = await llamarInterno(d, rutaHechos(desde));
  if (l.clase === 'falla') throw new Error(`permisos: ${l.falla}`);
  const v = lecturaHechosPermisos(l.cuerpo);
  /* … */
},
// propuesto
visibles: async (usuario, fichas) => {
  const l = await llamarInterno(d, RUTA_VISIBLES, { usuario, fichas });
  const v = l.clase === 'ok' ? respuestaVisibles(l.cuerpo, fichas) : undefined;
  if (v === undefined) { avisar?.(AVISO_DECISOR); return []; }
  return v.visibles;
},
```

**Firma** (`servicios.ts:236`):

```ts
// actual
const textoFirmado = (metodo: string, ruta: string, t: number): string => `v1\n${metodo}\n${ruta}\n${t}`;
// propuesto
const textoFirmado = (metodo: string, ruta: string, t: number, hashCuerpo?: string): string =>
  hashCuerpo === undefined ? `v1\n${metodo}\n${ruta}\n${t}` : `v2\n${metodo}\n${ruta}\n${t}\n${hashCuerpo}`;
```

**Ruta interna firmada en api-permisos** (`api-permisos/src/http.ts:29-42`):

```ts
// actual
if (req.method !== 'GET' || interno === undefined || (await verificarFirma(req.headers[CABECERA_FIRMA], interno.secreto, 'GET', url)) !== 'valida') { noEncontrado(res); return; }
// propuesto
if (req.method !== 'POST' || url !== RUTA_VISIBLES || interno === undefined) { noEncontrado(res); return; }
const bytes = await leerCuerpo(req, TOPE_CONSULTA);   // undefined si pasa el tope
if (bytes === undefined || (await verificarFirmaConCuerpo(req.headers[CABECERA_FIRMA], interno.secreto, 'POST', url, bytes)) !== 'valida') { noEncontrado(res); return; }
const c = consultaVisibles(parsear(bytes));
if (c === undefined) { avisar(AVISO_CONSULTA); noEncontrado(res); return; }
```

**Cuerpo con tope** (`app/src/servidor/http.ts:42-57`, `leerJson`): sumar bytes, guardar solo hasta el tope y seguir leyendo sin guardar; devolver `undefined` si se pasó.

**Tabla de firma** (`app/test/contrato/servicios.test.ts`, CA-H26): filas `[desc, valor, método, ruta, cuerpo, ahora, secreto, esperado]` para v2.
