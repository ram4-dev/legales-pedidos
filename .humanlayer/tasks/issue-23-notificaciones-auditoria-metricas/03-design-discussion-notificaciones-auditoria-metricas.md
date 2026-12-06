---
task: issue-23-notificaciones-auditoria-metricas
type: design-discussion
repo: ram4-dev/legales-pedidos
branch: agent/issue-23-app-de-pedidos-notificaciones-auditoria-7i9z
sha: 42bf1e3e02884488d81137d7ab3d2ab1980b3cb5
---

# Design discussion · notificaciones, auditoría y métricas sobre los hechos

## Summary of change request
Tres módulos transversales de `app/src/` que leen hechos del Intake, del Gestor y de la API de permisos con el canal del contrato (`FuenteHechos<H>`), cada uno con su propio cursor, y que nunca ven contenido de contratos:

- **Notificaciones:** bandeja de salida ficticia (no envía nada) con los avisos de «faltan datos» y los cambios «tomado» y «completado» para el solicitante. Solo ID, estado, qué falta y cuándo.
- **Auditoría:** vista de solo agregar de los hechos de los tres orígenes, en orden y filtrable por pedido.
- **Métricas:** los indicadores de `metricas/README.md` que se pueden calcular con estos hechos, con su definición escrita y un test con números esperados. Los demás quedan como pendientes con motivo.

## Current State
- Los módulos no existen. El contrato (#20) ya define los tres tipos de hecho sin contenido, el cursor opaco `'<origen>:<n>'`, `leerDesde` con `ok | cursor_invalido`, y los hechos ficticios (`HECHOS_EJEMPLO`, un solo pedido, sin `escalado`, `completado`, `posible_duplicado` ni `mensaje_asociado`).
- Los avisos del Intake (`Aviso`) no salen como hechos (D7 de #20). Lo que sí sale es `pedido_incompleto`, que se emite junto con cada aviso; los destinatarios son los solicitantes acumulados hasta ese hecho.
- El Gestor no lleva solicitante. El nexo con el Intake es `pedidoId`.
- `metricas/README.md` lista indicadores pero dice que falta definir cómo se calcula cada uno. `docs/decisiones.md` marca «Auditoría de solo agregar» y «Logs y notificaciones sin contenido» como pendientes.
- Quien quiera una cifra o una auditoría hoy tiene que leer las bases de cada módulo.

## Desired End State
- `crearNotificaciones(fuentes)`, `crearAuditoria(fuentes)` y `crearMetricas(fuentes)` devuelven un objeto con `sincronizar()` y una lectura de solo consulta. Cada uno guarda su cursor por origen y su estado derivado, y no toca el de los demás.
- Releer o partir las lecturas en otras tandas da exactamente la misma bandeja, la misma vista y los mismos números.
- Un test recorre todas las salidas con hechos trampa y no encuentra contenido.
- `metricas/README.md` explica cómo se calcula cada indicador y lista los pendientes con el motivo.

## What we're not doing
- Enviar nada (correo, chat, push). Persistir bandeja, auditoría o cursores: viven en memoria y se pierden al reiniciar (base de datos y despliegue están fuera de la v1).
- Cambiar el contrato, el Intake, el Gestor (#21) o la API (#22). No se exponen los avisos como hechos.
- Notificar `escalado`, `listo`, `datos_pedidos` ni `version_subida` (ver D5). Tablero de métricas (fuera de la v1).
- Calcular los indicadores que no tienen hechos (D11). Tomar la línea de base del circuito actual.
- Operación de reinicio de un cursor ante `cursor_invalido` (D8).

## Proposed End State Architecture

### 1. Forma de los datos (antes que nada)

El cambio cruza un límite: tres módulos leen los mismos hechos y cada uno necesita las mismas reglas de lectura (cursor, validación, duplicados, orden). Dos formas:

| | Forma A · bus central que reparte | Forma B · cada módulo dueño de su cursor y de su estado, con un lector puro compartido (**elegida**) |
|---|---|---|
| Firma | `crearBus(fuentes).suscribir(modulo)`; el bus guarda los cursores y empuja hechos a cada módulo | `crearX(fuentes)` devuelve `{ sincronizar(), consulta }`; el módulo llama a `leerNuevos(fuentes, origenes, cursores)` (función pura, sin estado) |
| Dueño del cursor | El bus: un módulo que se atrasa o falla frena a los demás o pierde hechos | Cada módulo, por origen. Un fallo no afecta a los otros |
| Dueño del estado derivado | Mezclado: el bus conoce qué quiere cada módulo | Cada módulo solo el suyo (bandeja, entradas, acumuladores) |
| Qué sabe quien llama | Hay que conectar el bus y cada módulo, y el orden de arranque | `crearX(fuentes)` y `sincronizar()`. Nada de cursores ni de reintentos |
| Contra el ticket | «Cada uno con su cursor» y «sin dueño de estado ajeno» no se cumplen | Se cumplen |

Se elige B: un dueño por estado (cursor y derivado de cada módulo) y quien llama sabe menos. Lo único compartido es una función pura que no guarda nada (`app/src/lectura/`). Va fuera del contrato (`reglas.test.ts` lo vigila y lo toca #20) y fuera de los tres módulos (para no copiar la regla tres veces ni hacer que un módulo importe a otro).

```mermaid
flowchart LR
  I["Intake (FuenteHechos)"] --> L
  G["Gestor (FuenteHechos)"] --> L
  P["API permisos (FuenteHechos)"] --> L
  L["lectura/ · leerNuevos, claveDeHecho, compararHechos (puro, sin estado)"]
  L --> N["notificaciones/ · cursor intake+gestor, índice de solicitantes, bandeja"]
  L --> A["auditoria/ · cursor x3, entradas"]
  L --> M["metricas/ · cursor x3, acumuladores"]
  C["contrato/ (tipos, vocabulario, ficticios)"] -.-> L
  C -.-> N
  C -.-> A
  C -.-> M
```

### 2. Tipos (esbozo de firmas)

```ts
// app/src/lectura/index.ts: puro, sin estado. Importa solo ../contrato/index.ts
type HechoDe = { intake: HechoIntake; gestor: HechoGestor; permisos: HechoPermisos };
export type Fuentes<O extends Origen> = { readonly [K in O]: FuenteHechos<HechoDe[K]> };
export type Cursores<O extends Origen> = { readonly [K in O]: Cursor | null };
export type Leidos<O extends Origen> = { readonly [K in O]: readonly HechoDe[K][] };
export type Lectura<O extends Origen> =
  | { clase: 'ok'; hechos: Leidos<O>; cursores: Cursores<O> }
  | { clase: 'cursor_invalido'; origen: Origen }       // no hay que confirmar nada
  | { clase: 'hecho_invalido'; origen: Origen };       // origen/id/en/accion fuera del contrato; no se devuelve el hecho
export function leerNuevos<O extends Origen>(f: Fuentes<O>, origenes: readonly O[], desde: Cursores<O>): Promise<Lectura<O>>;
export function claveDeHecho(h: Hecho): string;        // gestor: `gestor|${pedidoId}|${requestId}`; el resto: `h.id`
export function compararHechos(a: { en: string; id: Cursor }, b: { en: string; id: Cursor }): number;   // ms de `en`, luego ORIGENES, luego n
export function unaALaVez<R>(f: () => Promise<R>): () => Promise<R>;   // si hay una en curso, devuelve esa promesa

// resultado común de sincronizar() de los tres módulos
export type ResultadoSync =
  | { clase: 'ok'; nuevos: number }                    // hechos que no se habían visto
  | { clase: 'cursor_invalido'; origen: Origen }
  | { clase: 'hecho_invalido'; origen: Origen };

// app/src/notificaciones/
export type Notificacion = Readonly<{ hechoId: Cursor; pedidoId: string; para: string; en: string }> & (
  | { motivo: 'faltan_datos'; estado: 'incompleto'; faltan: readonly NombreCampo[] }
  | { motivo: 'tomado'; estado: EstadoGestor }
  | { motivo: 'completado'; estado: 'completado' });
export interface Notificaciones {
  sincronizar(): Promise<ResultadoSync & { sinDestinatario?: number }>;
  bandeja(): readonly Notificacion[];                  // copia congelada, orden (en, origen, n, para)
}

// app/src/auditoria/
export type Quien = { clase: 'usuario'; id: UsuarioId } | { clase: 'modulo'; modulo: 'intake' | 'gestor' | 'triage' } | { clase: 'sin_identificar' };
export type EntradaAuditoria = Readonly<{ id: Cursor; origen: Origen; en: string; pedidoId: string; quien: Quien; accion: string }>
  & ({ origen: 'gestor'; de: EstadoGestor | null; a: EstadoGestor } | { origen: 'intake' | 'permisos' });
export interface Auditoria {                           // y nada más: no hay editar, borrar ni reemplazar
  sincronizar(): Promise<ResultadoSync>;
  entradas(filtro?: { readonly pedidoId?: string }): readonly EntradaAuditoria[];   // copia congelada, orden total
}

// app/src/metricas/
export interface Resumen { n: number; medianaMs: number | null; p90Ms: number | null }
export interface Proporcion { numerador: number; denominador: number; porcentaje: number | null }   // null si denominador = 0
export interface Indicadores {
  completadosPorPersonaSemana: readonly { usuario: UsuarioId; semana: string; completados: number }[];   // semana = lunes UTC `YYYY-MM-DD`
  cicloPorRuta: Readonly<Record<Ruta, Resumen>>;
  colaPorRuta: Readonly<Record<Ruta, Resumen>>;
  resueltosPorPlantilla: Proporcion;
  incompletosAlIngresar: Proporcion;
  duplicadosDetectados: number;
  escalamientos: Proporcion;
  accesosDenegados: Proporcion;
}
export interface Metricas { sincronizar(): Promise<ResultadoSync>; calcular(): Indicadores }   // calcular es puro: no lee el reloj
export const PENDIENTES: readonly { indicador: string; motivo: string }[];
```

Se compiló la parte genérica de `leerNuevos` con el tsconfig del repo (`tsc` = 0): un `Leidos<'intake'>` con una clave `gestor` no compila (D13).

### 3. Flujo de un `sincronizar()` (igual en los tres módulos)

1. `leerNuevos` lee cada origen en el orden pedido (intake antes que gestor), con el cursor del módulo.
2. Si algún origen da `cursor_invalido` o un hecho inválido, devuelve ese resultado **sin confirmar nada**: ni cursores ni estado.
3. Si todo es `ok`, aplica los hechos (síncrono, sin `await`, no puede fallar a medias), salta los que ya vio por `claveDeHecho` y guarda los cursores nuevos.
4. Cursor con `null` y sin hechos queda `null`; sin novedades el cursor no cambia.

### 4. Reglas por módulo

**Notificaciones.** Indice propio `pedidoId → [{ email, en }]` armado con `pedido_creado.solicitante` y `solicitante_agregado.solicitante`. Lee intake y gestor.

| Hecho | Notificación | Destinatarios |
|---|---|---|
| `pedido_incompleto` | `faltan_datos`, estado `incompleto`, `faltan` | Solicitantes acumulados hasta ese hecho en el orden del cursor del Intake (igual que `marcarIncompleto`, D7 de #20). Una notificación por solicitante |
| `tomado` (Gestor) | `tomado`, estado `a` | Solicitantes con alta `en` ≤ `en` del hecho |
| `completado` (Gestor) | `completado` | Ídem |
| el resto | ninguna | |

Clave de idempotencia: `claveDeHecho(hecho) + '>' + para`. Si un hecho del Gestor no tiene ningún solicitante conocido, no se notifica y se suma a `sinDestinatario` (no queda en silencio).

**Auditoría.** Una entrada por hecho, armada campo por campo (sin `...hecho`): `id`, `origen`, `en`, `pedidoId`, `quien`, `accion` y, en el Gestor, `de` y `a`. `quien`: Gestor `actor`; permisos `usuario` (o `sin_identificar` si es `null`); Intake siempre `{modulo:'intake'}`. No copia emails de solicitantes, `requestId`, `faltan`, `candidato` ni `confianza`. Orden total: `compararHechos`. El objeto expone solo `sincronizar` y `entradas`; las entradas y los arrays devueltos están congelados.

**Métricas.** Acumuladores por pedido, plegados en el orden de cada origen:

```
por pedido: ingresadoEn, ruta vigente, entradaColaEn, escalado, completadoEn, completadoPor
globales:   colas[ruta] = duraciones cerradas, creados, incompletos, asignadosAPlantilla, duplicados, accesos {permitidos, denegados}
```

### 5. Definiciones de los indicadores (van a `metricas/README.md`)

| Indicador | Definición exacta | Hechos |
|---|---|---|
| `cicloPorRuta` | Por pedido completado: `completado.en − ingresado.en`, agrupado por la **ruta final** (la de `ruta_asignada`, o `revision_especializada` si se escaló). Mediana y p90 en ms. Sin `ingresado` o sin ruta: no entra | Gestor |
| `colaPorRuta` | Cada vez que un pedido entra a la cola de una ruta (`ruta_asignada` o `escalado`) hasta el primer `tomado` siguiente: `tomado.en − entrada.en`, en la ruta de esa cola. Las colas todavía abiertas no entran | Gestor |
| `resueltosPorPlantilla` | Completados con ruta final `plantilla` (no escalados) sobre completados con ruta conocida | Gestor |
| `incompletosAlIngresar` | Pedidos con algún `pedido_incompleto` sobre pedidos con `pedido_creado` | Intake |
| `duplicadosDetectados` | Cantidad de hechos `posible_duplicado` (únicos por `claveDeHecho`) | Intake |
| `escalamientos` | Pedidos con `escalado` sobre pedidos con `ruta_asignada = plantilla` (unión con los escalados, para no pasar de 100%) | Gestor |
| `accesosDenegados` | `acceso_denegado` sobre `acceso_permitido + acceso_denegado` | Permisos |
| `completadosPorPersonaSemana` | Hechos `completado` por `actor.id` y semana UTC (lunes `YYYY-MM-DD`). Orden: semana, usuario | Gestor |

Mediana: valor central, o el promedio de los dos centrales si la cantidad es par. p90: rango más cercano, `ordenados[ceil(0,9·n) − 1]`. Sin muestras: `null` (no cero). Verificado en el prototipo: `mediana([1,2,3,4]) = 2,5`, `p90([1..10]) = 9`, `p90([7]) = 7`; 2026-12-06 (domingo) cae en la semana 2026-11-30.

## Decisiones tomadas

- **D1 · Forma B de la sección 1** (cursor y estado por módulo, `app/src/lectura/` puro y compartido). Motivo en la tabla. Descartada la A (bus) porque contradice el ticket.
- **D2 · Destinatario.** El solicitante sale solo de hechos del Intake (`pedido_creado`, `solicitante_agregado`) por `pedidoId`; es el único lugar donde existe (research). Para `pedido_incompleto` se usa el orden del cursor del Intake (lo que hace `marcarIncompleto` hoy, `intake.ts:57-65`); para el Gestor, `alta.en ≤ hecho.en`, que da el mismo resultado sin importar cuándo se lea. Cada pasada lee el Intake antes que el Gestor; el `ingresado` del Gestor nace de `derivado_a_triage`, así que el solicitante ya está. `para` es el email ficticio tal cual lo da el Intake. Descartado: usar `FichaEstado.solicitantes` (obliga a leer el estado de #21/#22) y tomar «todos los solicitantes actuales» (cambia según el momento de lectura).
- **D3 · Bandeja.** Notificación = `hechoId`, `pedidoId`, `para`, `en`, `motivo`, `estado` y `faltan` solo en `faltan_datos`. Sin `texto`, sin asunto, sin responsable (el ticket pide solo ID, estado, qué falta y cuándo; `CLAVES_CONTENIDO` prohíbe `texto`). Un futuro envío arma el mensaje desde estos campos. `en` es el del hecho, no el reloj: la bandeja es determinista. `bandeja()` devuelve una copia congelada en orden `(en, origen, n, para)`; no hay «marcar enviada» porque no se envía nada.
- **D4 · Idempotencia.** Clave de hecho: `id` para Intake y permisos; `gestor|pedidoId|requestId` para el Gestor (el mismo comando reaplicado no vuelve a notificar ni a contar aunque el productor lo re-emita con otro cursor). La notificación suma `para`. Cada módulo guarda el conjunto de claves vistas. Más el cursor: ya leído no se vuelve a pedir. Prueba: leer en una tanda, en tandas de a uno y repetir `sincronizar()` da lo mismo.
- **D5 · Qué le interesa al solicitante: `tomado` y `completado`, más `faltan_datos`.** Es lo que pide el ticket. `escalado` y `version_subida` son internos; `listo` precede a `completado`; `datos_pedidos` (Legales pide datos) podría notificarse, pero el ticket no lo incluye: queda como seguimiento. Un pedido escalado y tomado por otra persona genera un segundo «tomado»: es otro cambio real.
- **D6 · Auditoría de solo agregar por construcción.** Fábrica que devuelve un objeto con solo `sincronizar` y `entradas`; el almacén es una variable de la clausura. Entradas y arrays congelados. El test comprueba `Object.keys`, que `push` sobre lo devuelto lanza `TypeError` y que una lectura posterior conserva todas las entradas anteriores. La entrada se arma por whitelist, por eso no hay `detalle` ni emails ni `requestId` (minimización: no hacen falta para «ID, estado, quién, qué acción y cuándo»).
- **D7 · Orden total de la auditoría** `(ms de en, índice en ORIGENES, n)`, calculado al leer, no por orden de llegada. Así no depende de cómo se partan las lecturas. El filtro por pedido es igualdad exacta de `pedidoId`.
- **D8 · `cursor_invalido`: no se reinicia solo.** Se devuelve `{clase:'cursor_invalido', origen}` y no se confirma nada (ni los otros orígenes). Motivo: «posterior al último» significa que la fuente perdió datos o se recreó; releer desde `null` con claves ya vistas ocultaría la diferencia. Es una condición de operación, no de producto. Costo: un origen roto frena al módulo hasta que alguien actúe; es lo que se quiere (falla ruidosa). Reiniciar un cursor queda fuera de este issue.
- **D9 · `hecho_invalido`.** `leerNuevos` rechaza (sin devolver el hecho) un hecho con `origen` distinto del pedido, `id` que no es del origen, `en` que no es fecha o `accion` desconocida. Un hecho desconocido en auditoría sería una entrada ilegible; mejor fallar que dejar huecos. El mensaje lleva solo `origen`.
- **D10 · `leerDesde(null)` = «desde el principio».** El contrato no lo dice, pero el Intake lo implementa así (`store.ts:173-178`, D9 de #20) y los módulos empiezan con `null`. La fuente ficticia de tests (`app/test/ayudas/fuente.ts`) hace lo mismo. Si #21 o #22 lo implementan distinto, lo detectará su propio test del contrato; no se toca el contrato acá.
- **D11 · Indicadores pendientes (con motivo, `PENDIENTES` y README).**
  - Consultas «¿en qué quedó?»: no hay hecho de consulta (`acceso_permitido` no distingue por qué se leyó).
  - Pedidos fuera de `legales@`: solo se ven pedidos que entraron por `correo` o `chat`; lo que llega por otro lado no genera hecho.
  - Trabajo duplicado real (la comparación con duplicados detectados): nadie registra que dos personas trabajaron lo mismo. La parte «detectados» sí se calcula.
  - Retrabajo (versiones devueltas): `version_subida` no tiene número y no existe un hecho de «devuelta».
  - Revisión por muestreo y desvíos de plantillas: no existen como hechos ni como proceso.
  - Incidentes de acceso indebido: `acceso_denegado` es el control funcionando, no un incidente; ningún hecho califica incidentes.
  - Accesos denegados correctamente: es un resultado de los tests de la API (#22), no un hecho de runtime.
  - Línea de base del circuito actual: es un dato externo, no un cálculo.
- **D12 · Definición del ciclo.** Desde `ingresado` (entrada al Gestor), no desde `pedido_creado`: mide lo que Legales controla (el tiempo en el Intake espera al solicitante) y `metricas/README.md` pide definir los indicadores «a partir de los eventos del Gestor y de la API». Cola = hasta el primer `tomado`, por ruta de la cola. Se puede cambiar la definición en el README sin tocar la forma de los datos. Es una definición de indicador, no una decisión de datos o permisos: no necesita al dueño.
- **D13 · Prototipo p1** (en el scratchpad, descartado, no está en el repo): compiló con el tsconfig de `app` los tipos de `lectura/` y ejecutó `leerNuevos` contra una fuente armada con `HECHOS_EJEMPLO` (5 hechos del Intake y 4 del Gestor, cursores `intake:5` y `gestor:4`; con `'gestor:1'` como cursor del Intake da `cursor_invalido`); el orden `(en, origen, n)` sobre la lista invertida reproduce el orden de los hechos; mediana, p90 y semana dan los valores de la sección 5.
- **D14 · Privacidad por construcción y por test.** Ningún módulo copia un hecho entero (todo se arma campo por campo). Los strings libres que sí se leen son `pedidoId`, `solicitante` y `requestId`: `requestId` solo se usa para la clave y nunca sale; `solicitante` sale solo como `para`; `pedidoId` es el ID del Intake. Los errores y resultados solo llevan `origen`, un número o `clase`. El módulo no escribe logs.
- **D15 · Test de privacidad.** Hechos ficticios cuyo objeto lleva claves de más en tiempo de ejecución (`asunto`, `cuerpo`, `campos`, `adjuntos`, `texto`, `idOrigen`, más `detalle` y `extra`, con marcas `TRAMPA_*`; casteadas porque el tipo las prohíbe). Escena: `HECHOS_EJEMPLO` más hechos con `escalado`, `completado`, `posible_duplicado` y `acceso_denegado` de otros pedidos, para que cada tipo de salida tenga datos. Se recorren todas las salidas: `bandeja()`, `entradas()` con y sin filtro, `calcular()`, `PENDIENTES`, y los `ResultadoSync` de las tres. Se verifica con `JSON.stringify`: ninguna `TRAMPA`, ninguna clave de `CLAVES_CONTENIDO`, y que las claves de cada tipo de objeto salida son exactamente las del tipo (lista cerrada). También prueba un hecho inválido: el resultado no repite el hecho.
- **D16 · Datos ficticios.** `HECHOS_EJEMPLO` solo cubre un pedido y no tiene `completado`, `escalado` ni `posible_duplicado`, así que los tests de métricas usan una escena propia en `app/test/ayudas/` (varios pedidos, tiempos redondos para que mediana y p90 den números a mano). No se toca `ficticios.ts` (es de #20). La fuente ficticia `fuenteFicticia(hechos)` implementa `null`, cursor inválido y novedades agregadas con `agregar()`.
- **D17 · Una sincronización a la vez.** `unaALaVez` devuelve la promesa en curso si se llama de nuevo, así el cursor no retrocede por dos lecturas solapadas (la idempotencia lo taparía, pero el cursor quedaría atrás).
- **D18 · Estructura.** `app/src/{lectura,notificaciones,auditoria,metricas}/` con un `index.ts` cada uno; imports solo de `../contrato/index.ts`, de `../lectura/index.ts` y propios (un test lo vigila y comprueba que un módulo no importa a otro). Se extiende `reglas.test.ts` o se repite su regla (sin `any`, `TODO`, `enum`, `namespace`) para estas carpetas. `app/README.md` y el README raíz suman `src/lectura/`. No toca el perfil (un módulo nuevo dentro de `app/src/` no lo cambia).
- **D19 · Documentación.** `metricas/README.md` conserva las listas actuales y suma «Cómo se calcula» (la tabla de la sección 5, con los nombres exactos de `Indicadores`), «Todavía no se calcula» (D11, con el nombre `indicador` de `PENDIENTES`) y deja en «Pendiente» solo la línea de base. Un test de docs comprueba que cada nombre de `Indicadores` y de `PENDIENTES` aparece en el README. `docs/decisiones.md` pasa los controles «Auditoría de solo agregar» y «Logs y notificaciones sin contenido» a «Hecho en la app (en memoria)» y el README raíz marca los tres módulos como hechos.

## Design Questions

Ninguna abierta. Ninguna duda es una decisión de producto, dinero, datos, permisos o seguridad que una prueba o el repo no resuelva. D12 (inicio del ciclo) y D5 (qué notificar) son revisables sin costo: cambian una línea del README y una regla.

## Resolved Design Questions

(vacío)

## Patterns to follow

**Resultados por `clase`** (actual, `app/src/contrato/hechos.ts`, `LecturaHechos`):
```ts
export type LecturaHechos<H> =
  | { readonly clase: 'ok'; readonly hechos: readonly H[]; readonly cursor: Cursor | null }
  | { readonly clase: 'cursor_invalido' };
```
Propuesto: `Lectura<O>` y `ResultadoSync` con la misma clave `clase`.

**Hechos de prueba en tabla** (actual, `app/test/contrato/ficticios.test.ts`): tests `CA-Cnn: …`, `node:test` y `node:assert/strict`. Propuesto: `CA-Nnn` (notificaciones), `CA-Unn` (auditoría), `CA-Mnn` (métricas), `CA-Pnn` (privacidad); casos en tabla.

**Mensajes trampa** (actual, `intake/test/hechos.test.ts:146-173`):
```ts
const json = JSON.stringify(r.hechos);
assert.doesNotMatch(json, /TRAMPA/);
for (const h of r.hechos) for (const clave of CLAVES_CONTENIDO) assert.equal(clave in h, false);
```
Propuesto: igual, sobre cada salida de los tres módulos, con hechos que traen las claves prohibidas en el objeto.

**Proyección por whitelist** (actual, `intake/src/hechos.ts`, `switch` exhaustivo sobre `accion`, sin spread). Propuesto:
```ts
function aEntrada(h: Hecho): EntradaAuditoria {
  switch (h.origen) {
    case 'gestor': return Object.freeze({ id: h.id, origen: 'gestor', en: h.en, pedidoId: h.pedidoId, quien: quienDe(h.actor), accion: h.accion, de: h.de, a: h.a });
    case 'intake': return Object.freeze({ id: h.id, origen: 'intake', en: h.en, pedidoId: h.pedidoId, quien: { clase: 'modulo', modulo: 'intake' }, accion: h.accion });
    case 'permisos': return Object.freeze({ id: h.id, origen: 'permisos', en: h.en, pedidoId: h.pedidoId, quien: h.usuario === null ? { clase: 'sin_identificar' } : { clase: 'usuario', id: h.usuario }, accion: h.accion });
  }
}
```

**Fábrica con clausura** (propuesto, para que no haya forma de mutar desde afuera):
```ts
export function crearAuditoria(fuentes: Fuentes<Origen>): Auditoria {
  const entradas: EntradaAuditoria[] = []; const vistas = new Set<string>(); let cursores = { intake: null, gestor: null, permisos: null };
  const sincronizar = unaALaVez(async () => { /* leerNuevos, validar, confirmar */ });
  return { sincronizar, entradas: (f) => Object.freeze(filtrar(entradas, f)) };
}
```
