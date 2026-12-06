---
task: issue-23-notificaciones-auditoria-metricas
type: spec-tecnica
precedencia: 03-design-discussion-notificaciones-auditoria-metricas.md > 02-research-notificaciones-auditoria-metricas.md > ticket.md
---

# Spec técnica · notificaciones, auditoría y métricas

Implementa `04-spec-funcional-notificaciones-auditoria-metricas.md` (CA-N1 a CA-N27). Las decisiones D1–D19 están en `03-design-discussion-notificaciones-auditoria-metricas.md`; acá van las firmas exactas, los archivos, los datos de prueba, los textos de documentación y la tabla CA → test. No se toca el contrato (`app/src/contrato/`).

## 1. Forma de los datos (resumen del 03, D1)

El cambio cruza un límite: tres módulos leen los mismos hechos y necesitan las mismas reglas de lectura (cursor, validación, duplicados, orden). Se esbozaron dos formas:

| | Forma A · bus central que reparte | Forma B · cada módulo dueño de su cursor y su estado, con lector puro compartido (**elegida**) |
|---|---|---|
| Firma | `crearBus(fuentes).suscribir(modulo)`; el bus guarda los cursores y empuja hechos | `crearX(fuentes)` devuelve `{ sincronizar(), consulta }`; el módulo llama a `leerNuevos(fuentes, origenes, cursores)`, función pura sin estado |
| Dueño del cursor | El bus: un módulo atrasado o roto frena o pierde hechos de los otros | Cada módulo, por origen |
| Dueño del estado derivado | Mezclado: el bus sabe qué quiere cada módulo | Cada módulo solo el suyo |
| Qué sabe quien llama | Conectar el bus, cada módulo y el orden de arranque | `crearX(fuentes)` y `sincronizar()`. Nada de cursores ni reintentos |
| Contra el ticket | «Cada uno con su cursor» y «no escribe estado ajeno» no se cumplen | Se cumplen |

Se elige B: un solo dueño por estado y quien llama sabe menos. Lo único compartido es `app/src/lectura/`, funciones puras que no guardan nada. Va fuera del contrato (lo toca #20 y `reglas.test.ts` lo vigila) y fuera de los tres módulos (para no copiar la regla tres veces ni hacer que un módulo importe a otro).

```mermaid
flowchart LR
  I["Intake (FuenteHechos)"] --> L
  G["Gestor (FuenteHechos)"] --> L
  P["API permisos (FuenteHechos)"] --> L
  L["lectura/ · leerNuevos, claveDeHecho, compararHechos, unaALaVez (puro)"]
  L --> N["notificaciones/ · cursor intake+gestor, altas, bandeja"]
  L --> A["auditoria/ · cursor x3, entradas"]
  L --> M["metricas/ · cursor x3, acumuladores"]
  C["contrato/"] -.-> L
  C -.-> N
  C -.-> A
  C -.-> M
```

## 2. Restricciones de código (valen para todos los archivos nuevos)

- TS 7.0.2 con el `tsconfig` de `app/` (`strict`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `noUncheckedIndexedAccess`, `allowImportingTsExtensions`). Sin `enum`, `namespace`, parameter properties ni decoradores. Imports con extensión `.ts`; los de solo tipos van en una línea aparte con `import type`.
- Node ≥ 26 corre los `.ts` directo. Sin dependencias nuevas (ni `dependencies` ni `devDependencies`). No se toca `app/package.json` ni `app/package-lock.json`.
- Los cuatro paquetes de `src/` importan solo (CA-N26): `./x.ts` de su carpeta, `../contrato/index.ts` y, los tres módulos, `../lectura/index.ts`. **Ningún `node:*`**: no hace falta (no hay archivos, red ni reloj) y así queda claro que no envían nada.
- Sin `any`, `TODO`, `enum`, `namespace` (el test los busca como palabras con `\b`: no escribir esas palabras en comentarios ni en textos). Sin `console`, `process`, `Date.now`, `new Date()` sin argumento, `Math.random`, `require` ni `import()`.
- Los diccionarios por `pedidoId` o por clave son `Map`/`Set`, no objetos (un `pedidoId` como `__proto__` no puede romper nada). Las claves cerradas (`Ruta`) sí pueden ser `Record`.
- Cada módulo arma sus salidas campo por campo (whitelist) y nunca copia un hecho entero (`...hecho`, `Object.assign`, `structuredClone(hecho)`). Todo lo que sale por `bandeja()`/`entradas()` se congela.
- Datos de prueba: solo `@empresa.test`. No se toca `.github/workflows/`.

## 3. Archivos

### Nuevos

| Archivo | Contenido |
|---|---|
| `app/src/lectura/index.ts` | §4.1 |
| `app/src/notificaciones/index.ts` | §4.2 |
| `app/src/auditoria/index.ts` | §4.3 |
| `app/src/metricas/index.ts` | §4.4 |
| `app/test/ayudas/fuente.ts` | §6.1 (no es test: no termina en `.test.ts`) |
| `app/test/ayudas/escena.ts` | §6.2 a §6.4 |
| `app/test/lectura/lectura.test.ts` | Tabla §8 |
| `app/test/notificaciones/notificaciones.test.ts` | Tabla §8 |
| `app/test/auditoria/auditoria.test.ts` | Tabla §8 |
| `app/test/metricas/metricas.test.ts` | Tabla §8 |
| `app/test/metricas/readme.test.ts` | Tabla §8 (CA-N22, CA-N23) |
| `app/test/modulos/privacidad.test.ts` | Tabla §8 (CA-N25) |
| `app/test/modulos/reglas.test.ts` | Tabla §8 (CA-N26) |
| `app/test/modulos/docs.test.ts` | Tabla §8 (CA-N24) |

### Modificados

| Archivo | Cambio |
|---|---|
| `metricas/README.md` | §7.1: conserva las listas, suma «Cómo se calcula» y «Todavía no se calcula», deja en «Pendiente» solo la línea de base |
| `app/README.md` | §7.2 |
| `README.md` (raíz) | §7.3 |
| `docs/decisiones.md` | §7.4 (dos filas) |

No se modifica ningún archivo de `app/src/contrato/`, `app/test/contrato/`, `intake/`, `docs/issue-workflow.md` ni `.github/`. El perfil rstack no cambia (un módulo nuevo dentro de `app/src/` no lo toca).

## 4. Interfaces

Todas las firmas usan los tipos del contrato (`Origen`, `ORIGENES`, `Cursor`, `Hecho`, `HechoIntake`, `HechoGestor`, `HechoPermisos`, `FuenteHechos`, `EstadoGestor`, `NombreCampo`, `Ruta`, `RUTAS`, `UsuarioId`, `ACCIONES_INTAKE`, `numeroDeCursor`, `ESTADO_DE`).

### 4.1 `app/src/lectura/index.ts` (puro, sin estado)

```ts
import { ACCIONES_INTAKE, ORIGENES, numeroDeCursor } from '../contrato/index.ts';
import type { Cursor, FuenteHechos, Hecho, HechoGestor, HechoIntake, HechoPermisos, Origen } from '../contrato/index.ts';

export type HechoDe = { intake: HechoIntake; gestor: HechoGestor; permisos: HechoPermisos };
export type Fuentes<O extends Origen> = { readonly [K in O]: FuenteHechos<HechoDe[K]> };
export type Cursores<O extends Origen> = { readonly [K in O]: Cursor | null };
export type Leidos<O extends Origen> = { readonly [K in O]: readonly HechoDe[K][] };

export type ResultadoSync =
  | { readonly clase: 'ok'; readonly nuevos: number }
  | { readonly clase: 'cursor_invalido'; readonly origen: Origen }
  | { readonly clase: 'hecho_invalido'; readonly origen: Origen };

export type Lectura<O extends Origen> =
  | { readonly clase: 'ok'; readonly hechos: Leidos<O>; readonly cursores: Cursores<O> }
  | { readonly clase: 'cursor_invalido'; readonly origen: Origen }
  | { readonly clase: 'hecho_invalido'; readonly origen: Origen };

export function leerNuevos<O extends Origen>(f: Fuentes<O>, origenes: readonly O[], desde: Cursores<O>): Promise<Lectura<O>>;
export function claveDeHecho(h: Hecho): string;
export function compararHechos(a: { readonly en: string; readonly id: Cursor }, b: { readonly en: string; readonly id: Cursor }): number;
export function unaALaVez<R>(f: () => Promise<R>): () => Promise<R>;
```

Reglas de `leerNuevos` (async):

1. Para cada `origen` de `origenes`, en ese orden: `r = await f[origen].leerDesde(desde[origen])`.
2. `r.clase === 'cursor_invalido'` → devuelve `{ clase: 'cursor_invalido', origen }` ya, sin leer los demás.
3. Si algún hecho de `r.hechos` no es válido para ese origen → `{ clase: 'hecho_invalido', origen }` ya. No devuelve el hecho ni nada de él. Un hecho es válido si: `h.origen === origen`; `typeof h.id === 'string'` y `numeroDeCursor(origen, h.id) !== undefined`; `typeof h.en === 'string'` y `Number.isFinite(Date.parse(h.en))`; y `h.accion` es una acción definida para ese origen. La lista de acciones válidas sale de `ACCIONES_INTAKE` para el Intake y de dos tablas exhaustivas locales para los otros (el compilador obliga a que no falte ninguna):
   ```ts
   const ACCIONES_GESTOR: Readonly<Record<HechoGestor['accion'], null>> = {
     ingresado: null, ruta_asignada: null, tomado: null, escalado: null, datos_pedidos: null, version_subida: null, listo: null, completado: null,
   };
   const ACCIONES_PERMISOS: Readonly<Record<HechoPermisos['accion'], null>> = { acceso_permitido: null, acceso_denegado: null };
   ```
   Se consulta con `Object.hasOwn(tabla, accion)` (así `'constructor'` o `'__proto__'` no pasan).
4. Si todos son `ok`: `{ clase: 'ok', hechos, cursores }` con los hechos y el `cursor` que devolvió cada fuente.
5. Si `leerDesde` rechaza, `leerNuevos` rechaza con el mismo error (no lo atrapa).
6. Dentro del cuerpo puede haber un cast para armar los objetos indexados por `O` (TS no los infiere en un bucle); no `any`.

`claveDeHecho(h)`: Gestor → `` `gestor|${h.pedidoId}|${h.requestId}` ``; Intake y permisos → `h.id`.

`compararHechos(a, b)`: primero `Date.parse(a.en) - Date.parse(b.en)`; si empata, el índice del origen del `id` en `ORIGENES` (el origen es lo que hay antes de `:`); si empata, el número después de `:` (numérico: `intake:10` va después de `intake:9`). Devuelve negativo, 0 o positivo.

`unaALaVez(f)`: guarda la promesa en curso. Si se llama con una en curso, devuelve **esa misma promesa** (`===`). Al terminar, con éxito o con rechazo, libera para que la próxima llamada ejecute `f` de nuevo.

`HechoDe` también se exporta (lo usan los módulos y las ayudas de test).

### 4.2 `app/src/notificaciones/index.ts`

```ts
import type { Cursor, EstadoGestor, NombreCampo } from '../contrato/index.ts';
import type { Fuentes, ResultadoSync } from '../lectura/index.ts';

export type Notificacion = Readonly<{ hechoId: Cursor; pedidoId: string; para: string; en: string }> & (
  | { readonly motivo: 'faltan_datos'; readonly estado: 'incompleto'; readonly faltan: readonly NombreCampo[] }
  | { readonly motivo: 'tomado'; readonly estado: EstadoGestor }
  | { readonly motivo: 'completado'; readonly estado: 'completado' });

export type ResultadoNotificaciones = ResultadoSync & { readonly sinDestinatario?: number };

export interface Notificaciones {
  sincronizar(): Promise<ResultadoNotificaciones>;
  bandeja(): readonly Notificacion[];
}
export function crearNotificaciones(fuentes: Fuentes<'intake' | 'gestor'>): Notificaciones;
```

Estado (todo en la clausura): `cursores: Cursores<'intake' | 'gestor'>` (inicial `{ intake: null, gestor: null }`), `vistas: Set<string>` (claves de los hechos ya aplicados), `altas: Map<string, { para: string; ms: number }[]>` (por `pedidoId`; sin emails repetidos; si el mismo email vuelve con un `en` menor, se queda con el menor), `cambios: Map<string, CambioVisto[]>` (por `pedidoId`, los `tomado`/`completado` ya vistos: solo `hechoId`, `pedidoId`, `en`, `ms`, `motivo` y `estado`, sin contenido), `emitidas: Set<string>` (`hechoId>para` de los `tomado`/`completado` ya notificados) y `notificaciones: Notificacion[]`. El objeto devuelto está congelado y tiene solo `sincronizar` y `bandeja`.

`sincronizar = unaALaVez(...)`:

1. `l = await leerNuevos(fuentes, ['intake', 'gestor'], cursores)`. Si `l.clase !== 'ok'`, devuelve `l` (sin tocar nada).
2. Aplica, **sin `await`**, primero todos los hechos del Intake y después todos los del Gestor, cada uno en el orden devuelto. Un hecho cuya `claveDeHecho` ya está en `vistas` se salta (no cuenta en `nuevos`); si no, se agrega a `vistas`, `nuevos += 1` y se aplica según la tabla.
3. `cursores = l.cursores`. Ordena `notificaciones` con `(compararHechos({en, id: hechoId}), luego para en orden de unidades de código con < y >)` (no `localeCompare`). Devuelve `{ clase: 'ok', nuevos }`, más `sinDestinatario` solo si es mayor que 0.

| Hecho | Efecto |
|---|---|
| Intake `pedido_creado`, `solicitante_agregado` | Agrega `{ para: h.solicitante, ms: Date.parse(h.en) }` a `altas[h.pedidoId]` si ese `para` no estaba (o baja su `ms` si el nuevo es menor). Después emite una `tomado`/`completado` para ese `para` por cada cambio de `cambios[h.pedidoId]` con `ms >= alta.ms` cuyo par `hechoId>para` no esté en `emitidas`: así una alta que llega en una tanda posterior (con `en` anterior al hecho del Gestor) recibe lo que le corresponde |
| Intake `pedido_incompleto` | Una `faltan_datos` (`estado: 'incompleto'`, `faltan` = copia congelada de `h.faltan`) por cada alta que hay **en ese momento** en `altas[h.pedidoId]` (son las anteriores en el cursor). Sin ningún alta: `sinDestinatario += 1` |
| Gestor `tomado` | Guarda el cambio en `cambios[h.pedidoId]` y emite una `tomado` (`estado: h.a`) por cada alta de `altas[h.pedidoId]` con `ms <= Date.parse(h.en)` (sin repetir el par `hechoId>para`). Sin ninguna: `sinDestinatario += 1` |
| Gestor `completado` | Igual, con `completado` y `estado: 'completado'` |
| Cualquier otro | Nada (solo entra en `vistas` y cuenta en `nuevos`) |

`sinDestinatario` cuenta un hecho en la pasada en que se lo ve y, al terminar de aplicar todos los hechos del Intake y del Gestor de esa pasada, no tiene a nadie (el Intake se aplica antes, así que un alta de la misma pasada lo resuelve y no cuenta). Si una alta de una pasada posterior lo resuelve, se notifica en esa pasada y el conteo anterior no se retira ni se repite. La bandeja queda igual (mismo contenido y orden) sin importar cómo se partan las lecturas ni el orden de llegada entre orígenes; el orden es `(compararHechos, para)` y no el de aparición.

Cada notificación se arma campo por campo y se congela: `hechoId: h.id`, `pedidoId: h.pedidoId`, `para`, `en: h.en`, `motivo`, `estado` (y `faltan`). `bandeja()` devuelve `Object.freeze([...notificaciones])` (las notificaciones ya están congeladas).

### 4.3 `app/src/auditoria/index.ts`

```ts
import type { Cursor, EstadoGestor, HechoGestor, HechoIntake, HechoPermisos, Origen, UsuarioId } from '../contrato/index.ts';
import type { Fuentes, ResultadoSync } from '../lectura/index.ts';

export type Quien =
  | { readonly clase: 'usuario'; readonly id: UsuarioId }
  | { readonly clase: 'modulo'; readonly modulo: 'intake' | 'gestor' | 'triage' }
  | { readonly clase: 'sin_identificar' };
export type EntradaAuditoria = Readonly<{
  id: Cursor; origen: Origen; en: string; pedidoId: string; quien: Quien;
  accion: HechoIntake['accion'] | HechoGestor['accion'] | HechoPermisos['accion'];
}> & ({ readonly origen: 'gestor'; readonly de: EstadoGestor | null; readonly a: EstadoGestor } | { readonly origen: 'intake' | 'permisos' });

export interface Auditoria {   // y nada más: no hay editar, borrar ni reemplazar
  sincronizar(): Promise<ResultadoSync>;
  entradas(filtro?: { readonly pedidoId?: string }): readonly EntradaAuditoria[];
}
export function crearAuditoria(fuentes: Fuentes<Origen>): Auditoria;
```

Estado: `cursores` (los tres en `null`), `vistas: Set<string>`, `entradas: EntradaAuditoria[]` (privado en la clausura). El objeto devuelto está congelado (`Object.freeze`), con solo `sincronizar` y `entradas`.

`sincronizar = unaALaVez(...)`: `leerNuevos(fuentes, ['intake', 'gestor', 'permisos'], cursores)`; si no es `ok`, lo devuelve sin tocar nada; si es `ok`, **sin `await`** convierte cada hecho nuevo (clave no vista) con `aEntrada`, lo agrega, guarda `cursores`, ordena `entradas` con `compararHechos` (sort estable) y devuelve `{ clase: 'ok', nuevos }`.

`aEntrada` es un `switch (h.origen)` exhaustivo, campo por campo (el ejemplo del 03 «Proyección por whitelist» es el modelo):
- `gestor`: `{ id, origen, en, pedidoId, quien: quienDe(h.actor), accion, de: h.de, a: h.a }`;
- `intake`: `quien: { clase: 'modulo', modulo: 'intake' }`;
- `permisos`: `quien: h.usuario === null ? { clase: 'sin_identificar' } : { clase: 'usuario', id: h.usuario }`.
Se congelan la entrada y su `quien`. `quienDe(actor)` copia solo `clase` y `id`/`modulo`.

`entradas(filtro)`: sin filtro o con `pedidoId` `undefined`, todas; con `pedidoId`, `e.pedidoId === pedidoId` (igualdad exacta). Siempre `Object.freeze(<array nuevo>)`.

### 4.4 `app/src/metricas/index.ts`

```ts
import type { Ruta, UsuarioId } from '../contrato/index.ts';
import type { Fuentes, ResultadoSync } from '../lectura/index.ts';

export interface Resumen { readonly n: number; readonly medianaMs: number | null; readonly p90Ms: number | null }
export interface Proporcion { readonly numerador: number; readonly denominador: number; readonly porcentaje: number | null }
export interface Indicadores {
  readonly completadosPorPersonaSemana: readonly { readonly usuario: UsuarioId; readonly semana: string; readonly completados: number }[];
  readonly cicloPorRuta: Readonly<Record<Ruta, Resumen>>;
  readonly colaPorRuta: Readonly<Record<Ruta, Resumen>>;
  readonly resueltosPorPlantilla: Proporcion;
  readonly incompletosAlIngresar: Proporcion;
  readonly duplicadosDetectados: number;
  readonly escalamientos: Proporcion;
  readonly accesosDenegados: Proporcion;
}
export interface Metricas { sincronizar(): Promise<ResultadoSync>; calcular(): Indicadores }
export const PENDIENTES: readonly { readonly indicador: string; readonly motivo: string }[];   // §4.4.2
export function resumir(valores: readonly number[]): Resumen;   // §4.4.1
export function crearMetricas(fuentes: Fuentes<Origen>): Metricas;
```
(`Origen` también se importa del contrato.)

**4.4.1 `resumir(valores)`.** Copia y ordena de menor a mayor (comparación numérica, no de texto). Sin valores: `{ n: 0, medianaMs: null, p90Ms: null }`. Mediana: el valor central si `n` es impar; el promedio de los dos centrales si es par. p90: `ordenados[Math.ceil(0.9 * n) - 1]`. Ejemplos que el test fija: `[1,2,3,4]` → mediana `2.5`; `[1..10]` → p90 `9`; `[7]` → mediana `7`, p90 `7`; `[]` → todo `null`.

**Estado y plegado.** Por pedido (`Map<string, Acum>`): `ingresadoEn: number | null`, `ruta: Ruta | null`, `pasoPorPlantilla`, `escalado`, `entradaColaEn: number | null`, `completadoEn: number | null`. Globales: `creados: Set<string>`, `incompletos: Set<string>`, `duplicados: number`, `colas: Record<Ruta, number[]>`, `completadosPor: Map<string, number>` (clave compuesta por usuario y semana; vale un `Map` anidado por usuario y por semana), `accesos: { permitidos: number; denegados: number }`, más `cursores` (tres en `null`) y `vistas: Set<string>`. `ms(en) = Date.parse(en)`.

| Hecho (clave nueva) | Efecto |
|---|---|
| Intake `pedido_creado` | `creados.add(pedidoId)` |
| Intake `pedido_incompleto` | `incompletos.add(pedidoId)` |
| Intake `posible_duplicado` | `duplicados += 1` |
| Gestor `ingresado` | Si `ingresadoEn === null`: `ingresadoEn = ms(en)` |
| Gestor `ruta_asignada` | `ruta = h.ruta`; si `h.ruta === 'plantilla'`, `pasoPorPlantilla = true`; `entradaColaEn = ms(en)` |
| Gestor `escalado` | `escalado = true`; `ruta = 'revision_especializada'`; `entradaColaEn = ms(en)` |
| Gestor `tomado` | Si `entradaColaEn !== null` y `ruta !== null`: `colas[ruta].push(ms(en) - entradaColaEn)` y `entradaColaEn = null`. Si no, nada (un segundo `tomado` no cuenta) |
| Gestor `completado` | Solo el primero de cada pedido (`completadoEn === null`): `completadoEn = ms(en)` y, si `h.actor.clase === 'usuario'`, suma 1 a `completadosPor` de ese usuario y `semanaDe(ms(en))` |
| Gestor `datos_pedidos`, `version_subida`, `listo` | Nada |
| permisos `acceso_permitido` / `acceso_denegado` | `accesos.permitidos += 1` / `accesos.denegados += 1` |

`semanaDe(ms)`: lunes UTC de esa fecha en `YYYY-MM-DD`:
```ts
const d = new Date(ms);   // con argumento: no lee el reloj
const atras = (d.getUTCDay() + 6) % 7;
return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - atras)).toISOString().slice(0, 10);
```

`sincronizar`: igual que en 4.3 (`leerNuevos` de los tres orígenes, no confirma nada si no es `ok`, aplica sin `await`, `vistas`, `nuevos`).

**`calcular()`** arma un objeto nuevo cada vez a partir del estado (nunca devuelve referencias internas):
- `cicloPorRuta[r]` = `resumir` de `completadoEn - ingresadoEn` de los pedidos con `completadoEn`, `ingresadoEn` y `ruta === r` (ruta final);
- `colaPorRuta[r]` = `resumir(colas[r])`;
- `resueltosPorPlantilla` = numerador: pedidos con `completadoEn !== null` y `ruta === 'plantilla'`; denominador: pedidos con `completadoEn !== null` y `ruta !== null`;
- `incompletosAlIngresar` = numerador: elementos de `incompletos` que están en `creados`; denominador: `creados.size`;
- `duplicadosDetectados` = `duplicados`;
- `escalamientos` = numerador: pedidos con `escalado`; denominador: pedidos con `pasoPorPlantilla` o `escalado`;
- `accesosDenegados` = numerador: `denegados`; denominador: `permitidos + denegados`;
- `completadosPorPersonaSemana` = una fila por clave de `completadosPor`, ordenada por `semana` y luego por `usuario` (comparación de texto con `<`/`>`);
- proporciones: `porcentaje = denominador === 0 ? null : numerador * 100 / denominador` (sin redondear; con esos números las cuentas del 04 dan enteros exactos).
- Las claves de `cicloPorRuta` y `colaPorRuta` son siempre las de `RUTAS`.

**4.4.2 `PENDIENTES`** (nombres y motivos; el texto puede ajustarse, los nombres no). Congelada.

| `indicador` | `motivo` |
|---|---|
| `consultas_en_que_quedo` | No hay un hecho de consulta: `acceso_permitido` no distingue por qué se leyó el estado |
| `pedidos_fuera_de_legales` | Solo se ven pedidos que entraron por correo o chat; lo que llega por otro lado no genera hechos |
| `trabajo_duplicado_real` | Nadie registra que dos personas trabajaron lo mismo; los duplicados detectados sí se calculan |
| `retrabajo` | `version_subida` no tiene número y no existe un hecho de versión devuelta |
| `revision_por_muestreo` | No existe como hecho ni como proceso |
| `desvios_de_plantillas` | No existe como hecho ni como proceso |
| `incidentes_de_acceso_indebido` | `acceso_denegado` es el control funcionando, no un incidente; ningún hecho califica incidentes |
| `accesos_denegados_correctamente` | Es un resultado de los tests de la API de permisos (#22), no un hecho de ejecución |
| `linea_de_base` | Es un dato externo del circuito actual, no un cálculo sobre los hechos |

## 5. Datos, migraciones, seguridad

- **Datos y migraciones.** No hay base ni archivos: bandeja, entradas, cursores y acumuladores viven en la clausura de cada `crearX` y se pierden al reiniciar. No hay migraciones ni cambios de esquema, y nada de esto depende de que #21 o #22 estén mergeados: los tests usan hechos ficticios. Compatibilidad: no cambia ningún tipo, función ni archivo del contrato, del Intake ni de otros paquetes, así que el rollback es borrar los cuatro directorios nuevos.
- **Leer `null`.** El contrato no define `leerDesde(null)`; el Intake lo trata como «desde el principio» (D10) y los módulos empiezan con `null`. No se modifica el contrato: si #21 o #22 lo implementan distinto, lo detecta su propio test del contrato.
- **Privacidad (área de riesgo alto).** (1) Entrada: solo hechos del contrato, que no llevan contenido. (2) Los únicos strings libres que se leen son `pedidoId`, `solicitante` y `requestId`: `requestId` solo entra en la clave de idempotencia y nunca sale; `solicitante` sale solo como `para` de la bandeja (el módulo de notificaciones es el único que lo conserva); `pedidoId` es el ID del Intake. (3) Cada salida se arma por whitelist, sin copiar objetos del hecho: aunque un hecho traiga claves de más en ejecución (el tipo las prohíbe, un productor con bug podría mandarlas), no pasan. (4) Los resultados de `sincronizar` solo llevan `clase`, `origen` o un número; un hecho inválido no se repite. (5) Los módulos no escriben logs ni leen el entorno (CA-N26). (6) Un error que lanza la fuente se propaga tal cual: los módulos no lo envuelven ni lo registran.
- **Permisos.** Los módulos no tienen permisos propios: no exponen nada por red. Quien los integre (#24) decide quién puede llamar a `bandeja()`, `entradas()` y `calcular()`; la auditoría y las métricas no distinguen roles.

## 6. Datos de prueba (`app/test/ayudas/`)

### 6.1 `fuente.ts`: fuente ficticia

```ts
import type { Cursor, FuenteHechos, Hecho, HechoGestor, HechoIntake, HechoPermisos, Origen } from '../../src/contrato/index.ts';

export interface FuenteFicticia<H extends Hecho> extends FuenteHechos<H> {
  agregar(...hechos: readonly H[]): void;    // los agrega al final sin validar nada (los tests de hecho_invalido los necesitan)
  vaciar(): void;                            // la fuente pierde todo: un cursor guardado queda «posterior al último»
  readonly llamadas: (Cursor | null)[];      // los `desde` recibidos, en orden
  falla: Error | null;                       // si no es null, leerDesde rechaza con este error
}
export function fuenteFicticia<H extends Hecho>(origen: Origen, hechos?: readonly H[]): FuenteFicticia<H>;
export interface FuentesFicticias { intake: FuenteFicticia<HechoIntake>; gestor: FuenteFicticia<HechoGestor>; permisos: FuenteFicticia<HechoPermisos> }
export function fuentesFicticias(hechos?: readonly Hecho[]): FuentesFicticias;   // reparte cada hecho en la fuente de su `origen`, conservando el orden
export function agregarHecho(f: FuentesFicticias, h: Hecho): void;                // lo agrega a la fuente de su `origen`
```
`leerDesde(desde)`: registra `desde` en `llamadas`; si `falla !== null`, rechaza con ese error; con `null` devuelve todos; si no, `n = numeroDeCursor(origen, desde)`; si `n === undefined` o `n > hechos.length`, `{ clase: 'cursor_invalido' }`; si no, `hechos.slice(n)` (los `id` son contiguos desde 1: el hecho `n` está en la posición `n - 1`). El `cursor` que devuelve es el `id` del último hecho devuelto, o `desde` si no hay novedades, o `null` si `desde` es `null` y no hay hechos. Es la misma semántica que `Store.leerDesde` del Intake.

### 6.2 `escena.ts`: escena de notificaciones (`escenaMixta`, 23 hechos)

`HECHOS_EJEMPLO` (11 hechos de `P-0004`: `intake:1`–`5`, `gestor:1`–`4`, `permisos:1`–`2`) más 12 hechos, con `en` del 2026-12-01 (hora UTC) y cursores que siguen a los de cada origen:

| id | en | pedido | hecho |
|---|---|---|---|
| `intake:6` | 09:11 | P-0004 | `pedido_incompleto`, `faltan: ['plazo']` |
| `gestor:5` | 09:12 | P-0004 | `listo` (`requestId: 'listo-0004'`, actor `carla`, de `en_plantilla`, a `listo_para_entrega`) |
| `gestor:6` | 09:13 | P-0004 | `completado` (`'completar-0004'`, actor `carla`, de `listo_para_entrega`, a `completado`) |
| `intake:7` | 09:14 | P-0201 | `pedido_creado` (`correo`, `proveedor`, solicitante `martin.ruiz@empresa.test`) |
| `intake:8` | 09:15 | P-0201 | `derivado_a_triage` (`proveedor`) |
| `gestor:7` | 09:16 | P-0201 | `ingresado` (`'intake:8'`, actor módulo `gestor`, de `null`, a `en_triage`, tipo `proveedor`) |
| `gestor:8` | 09:17 | P-0201 | `ruta_asignada` (`'triage-0201'`, módulo `triage`, de `en_triage`, a `en_redaccion`, ruta `redaccion`) |
| `gestor:9` | 09:20 | P-0201 | `tomado` (`'tomar-0201'`, actor `julia`, de y a `en_redaccion`) |
| `gestor:10` | 09:21 | P-0202 | `ingresado` (`'intake:99'`, módulo `gestor`, de `null`, a `en_triage`, tipo `nda`; **no** hay hechos del Intake de `P-0202`) |
| `gestor:11` | 09:22 | P-0202 | `ruta_asignada` (`'triage-0202'`, módulo `triage`, ruta `plantilla`, a `en_plantilla`) |
| `gestor:12` | 09:23 | P-0202 | `tomado` (`'tomar-0202'`, actor `carla`, de y a `en_plantilla`) |
| `permisos:3` | 09:11 | P-0201 | `acceso_denegado`, `usuario: null` |

Resultados esperados (los fija el test):

- **Bandeja** (`notificaciones`, orden `(en, origen, n, para)`), 8 notificaciones. Los `para` son `laura.gomez@empresa.test` (laura), `sofia.paz@empresa.test` (sofia) y `martin.ruiz@empresa.test`:

  | hechoId | pedidoId | para | motivo | estado | faltan |
  |---|---|---|---|---|---|
  | `intake:2` | P-0004 | laura | `faltan_datos` | `incompleto` | `['contraparte']` |
  | `gestor:3` | P-0004 | laura | `tomado` | `en_plantilla` | |
  | `gestor:3` | P-0004 | sofia | `tomado` | `en_plantilla` | |
  | `intake:6` | P-0004 | laura | `faltan_datos` | `incompleto` | `['plazo']` |
  | `intake:6` | P-0004 | sofia | `faltan_datos` | `incompleto` | `['plazo']` |
  | `gestor:6` | P-0004 | laura | `completado` | `completado` | |
  | `gestor:6` | P-0004 | sofia | `completado` | `completado` | |
  | `gestor:9` | P-0201 | martin | `tomado` | `en_redaccion` | |

  Primer `sincronizar()`: `{ clase: 'ok', nuevos: 20, sinDestinatario: 1 }` (20 = 8 del Intake + 12 del Gestor; `gestor:12` no tiene solicitante). Todas las notificaciones llevan el `en` del hecho.
- **Auditoría**, orden de `entradas()` (23 `id`): `intake:1`, `intake:2`, `intake:3`, `intake:4`, `intake:5`, `gestor:1`, `gestor:2`, `gestor:3`, `gestor:4`, `permisos:1`, `permisos:2`, `intake:6`, `permisos:3`, `gestor:5`, `gestor:6`, `intake:7`, `intake:8`, `gestor:7`, `gestor:8`, `gestor:9`, `gestor:10`, `gestor:11`, `gestor:12` (`intake:6` y `permisos:3` empatan en `en`: desempata el origen). Filtros: `P-0004` → 14 (`intake:1`–`6`, `gestor:1`–`6`, `permisos:1`–`2`), `P-0201` → 6 (`permisos:3`, `intake:7`, `intake:8`, `gestor:7`, `gestor:8`, `gestor:9`), `P-0202` → 3. Primer `sincronizar()` de la auditoría: `{ clase: 'ok', nuevos: 23 }`. Quién: `gestor:1` → módulo `gestor`; `gestor:2` → módulo `triage`; `gestor:3` → usuario `carla`; `permisos:2` → usuario `beto`; `permisos:3` → `sin_identificar`; `intake:*` → módulo `intake`.

El módulo `escena.ts` exporta además `conRepetidos(hechos)`: devuelve los hechos más, al final, una copia de cada hecho del Gestor con el mismo `pedidoId`, `requestId` y `en`, pero con `id` nuevo que sigue al último cursor del Gestor (`gestor:13`… en `escenaMixta`). Se usa para CA-N2.

### 6.3 `escena.ts`: escena de métricas (`escenaMetricas`, 81 hechos)

Los tiempos son minutos después de `T0 = 2026-12-07T09:00:00.000Z` (un lunes UTC); la función `enMin(m)` devuelve el ISO de `T0 + m minutos`. Se escribe como tabla de pedidos, se expande a hechos sin `id` y una función `numerar` ordena dentro de cada origen por `en` (orden estable: ante empate, el de la tabla) y asigna `intake:1…`, `gestor:1…`, `permisos:1…`.

Por cada pedido de la tabla:
- **Intake:** `pedido_creado` en `ingreso − 10` (`correo`, `nda`, solicitante `laura.gomez@empresa.test`); un `pedido_incompleto` (`faltan: ['contraparte']`) en `ingreso − 8` (y otro en `ingreso − 6` si dice ×2); si hay duplicado, `posible_duplicado` en `ingreso − 5` (`candidato` el pedido de la tabla, `confianza: 0.9`); y `derivado_a_triage` en `ingreso − 1` (`nda`).
- **Gestor:** `ingresado` en `ingreso` (módulo `gestor`, de `null`, a `en_triage`, tipo `nda`); `ruta_asignada` (módulo `triage`, de `en_triage` a `ESTADO_DE[ruta]`); `tomado` (de y a el estado de la ruta vigente); `escalado` (de `en_plantilla` a `en_revision_especializada`); `listo` 5 minutos antes del `completado` (del estado de la ruta final a `listo_para_entrega`); `completado` (de `listo_para_entrega` a `completado`). Los actores son `{ clase: 'usuario', id }` salvo `ingresado` y `ruta_asignada`. `requestId` único por hecho: `` `${pedidoId}-${accion}-${k}` ``.

| Pedido | ingreso | Intake extra | `ruta_asignada` (min, ruta) | `tomado` (min, quién) | `escalado` | 2.º `tomado` | `completado` (min, quién) |
|---|---|---|---|---|---|---|---|
| P-0101 | 0 | | 10, plantilla | 20, carla | | | 60, carla |
| P-0102 | 5 | incompleto ×1 | 15, plantilla | 35, carla | | | 125, carla |
| P-0103 | 10 | duplicado de P-0101 | 20, plantilla | 50, pablo | | 55, carla | 190, pablo |
| P-0104 | 15 | | 25, plantilla | 65, pablo | | | 255, pablo |
| P-0105 | 20 | | 30, plantilla | 50, carla | 70, carla | 130, tomas (en revisión) | 320, tomas |
| P-0106 | 25 | incompleto ×2 | 35, redaccion | 65, julia | | | 425, julia |
| P-0107 | 10080 | | 10090, redaccion | 10180, julia | | | 10680, julia |
| P-0108 | 30 | | 40, revision_especializada | 80, tomas | | | 130, tomas |
| P-0109 | 35 | incompleto ×1 | 45, redaccion | | | | |
| P-0110 | 40 | duplicado de P-0102 | | | | | |
| P-0111 | sin hechos del Intake ni `ingresado` | | | | | | −1440, carla (solo `completado`, de `listo_para_entrega`) |

Permisos (8): `pedidoId: 'P-0101'`, `en` = `enMin(500 + k)` con `k = 0…7`, `usuario` y `accion` en este orden: `laura` permitido, `laura` permitido, `ana` permitido, `carla` permitido, `pablo` permitido, `tomas` permitido, `beto` denegado, `null` denegado.

Cantidades: 26 del Intake (10 `pedido_creado`, 10 `derivado_a_triage`, 4 `pedido_incompleto`, 2 `posible_duplicado`), 47 del Gestor, 8 de permisos. Los números esperados están en CA-N13 a CA-N19 del 04 (verificados a mano con un script descartable).

Para CA-N13 (un completado sin `ingresado` o sin ruta no entra en el ciclo), el test usa solo los hechos de `P-0110` y `P-0111` (con ids renumerados) y espera `n: 0` en todos los ciclos; y arma a mano un `P-0112` con `ruta_asignada` a `plantilla` y `completado` pero sin `ingresado`: el ciclo de `plantilla` sigue en `n: 0` y `resueltosPorPlantilla` es `{ numerador: 1, denominador: 1, porcentaje: 100 }`.

### 6.4 `escena.ts`: escena trampa (`escenaTrampa`, 27 hechos)

`escenaMixta` más 4 hechos que completan las acciones: `intake:9` (09:24, `P-0201`, `mensaje_asociado`, `correo`, `hilo`, `0.9`), `intake:10` (09:25, `P-0201`, `posible_duplicado`, `candidato: 'P-0004'`, `0.8`), `gestor:13` (09:26, `P-0202`, `escalado`, actor `carla`, de `en_plantilla` a `en_revision_especializada`, `'escalar-0202'`) y `gestor:14` (09:27, `P-0202`, `datos_pedidos`, `faltan: ['plazo']`, actor `tomas`, de y a `en_revision_especializada`, `'pedir-0202'`). Cubre las 7 acciones del Intake, las 8 del Gestor y las 2 de permisos (el test lo comprueba contra `ACCIONES_INTAKE` y las tablas de acciones).

`conTrampa(h)` devuelve una copia con, en el objeto y casteadas (`as unknown as Hecho`, el tipo las prohíbe): `asunto: 'TRAMPA_ASUNTO'`, `cuerpo: 'TRAMPA_CUERPO'`, `campos: { contraparte: 'TRAMPA_CAMPOS' }`, `adjuntos: [{ nombre: 'TRAMPA_ADJUNTO.pdf' }]`, `texto: 'TRAMPA_TEXTO'`, `idOrigen: 'TRAMPA_IDORIGEN'`, `detalle: 'TRAMPA_DETALLE'`, `extra: 'TRAMPA_EXTRA'`; en los hechos del Gestor, `requestId: 'TRAMPA_REQ_<id>'`; en `posible_duplicado`, `candidato: 'TRAMPA_CANDIDATO'`. `escenaTrampa` ya viene con `conTrampa` aplicado a cada hecho.

**Lista cerrada de claves** que el test de privacidad exige (`Object.keys` ordenadas):

| Objeto | Claves |
|---|---|
| `Notificacion` `faltan_datos` | `en`, `estado`, `faltan`, `hechoId`, `motivo`, `para`, `pedidoId` |
| `Notificacion` `tomado`, `completado` | `en`, `estado`, `hechoId`, `motivo`, `para`, `pedidoId` |
| `EntradaAuditoria` Intake, permisos | `accion`, `en`, `id`, `origen`, `pedidoId`, `quien` |
| `EntradaAuditoria` Gestor | `a`, `accion`, `de`, `en`, `id`, `origen`, `pedidoId`, `quien` |
| `Quien` usuario / módulo / sin identificar | `clase`, `id` / `clase`, `modulo` / `clase` |
| `Indicadores` | `accesosDenegados`, `cicloPorRuta`, `colaPorRuta`, `completadosPorPersonaSemana`, `duplicadosDetectados`, `escalamientos`, `incompletosAlIngresar`, `resueltosPorPlantilla` |
| `Resumen` | `medianaMs`, `n`, `p90Ms` |
| `Proporcion` | `denominador`, `numerador`, `porcentaje` |
| fila de `completadosPorPersonaSemana` | `completados`, `semana`, `usuario` |
| `PENDIENTES[i]` | `indicador`, `motivo` |
| `ResultadoSync` `ok` | `clase`, `nuevos` (y `sinDestinatario` solo en notificaciones y solo si > 0) |
| `ResultadoSync` `cursor_invalido`, `hecho_invalido` | `clase`, `origen` |

## 7. Documentación

### 7.1 `metricas/README.md`

Se conservan **tal cual** el título, «Capacidad» y «Calidad». Se reemplaza «Pendiente» y se agregan, entre «Calidad» y «Pendiente», las dos secciones siguientes (el texto puede pulirse, pero tiene que conservar los nombres entre acentos graves, los encabezados `## Cómo se calcula` y `## Todavía no se calcula`, y las reglas):

```markdown
## Cómo se calcula

Los calcula `app/src/metricas/` (`crearMetricas(fuentes).calcular()`) con los hechos del Intake, del Gestor y de la API de permisos. Los hechos no llevan contenido de contratos: ningún indicador usa asunto, cuerpo, valores de campos ni adjuntos. Los nombres entre acentos graves son los de `Indicadores`.

Reglas comunes:

- Los tiempos están en milisegundos y salen del instante `en` de los hechos, no del reloj.
- Mediana: el valor central; si la cantidad es par, el promedio de los dos centrales.
- p90 (percentil 90): con `n` valores ordenados de menor a mayor, el de la posición `ceil(0,9 · n)`.
- Sin datos el valor es `null`, no cero. Una proporción con denominador 0 tiene `porcentaje: null`; si no, el porcentaje es `numerador × 100 / denominador`, sin redondear.
- Semana: de lunes a domingo en UTC, nombrada por su lunes (`YYYY-MM-DD`).
- Cada hecho cuenta una sola vez: releer los mismos hechos no cambia el resultado (un hecho se identifica por su `id`; en el Gestor, por pedido y `requestId`).

| Indicador | Cómo se calcula | Hechos |
|---|---|---|
| `completadosPorPersonaSemana` | Cantidad del primer `completado` de cada pedido, por la persona que lo hizo y la semana del `completado`. Orden: semana y usuario | Gestor |
| `cicloPorRuta` | Por pedido completado: `completado − ingresado`, agrupado por la **ruta final** (la de `ruta_asignada`, o `revision_especializada` si se escaló). Mediana y p90. El pedido sin `ingresado` o sin ruta no entra. Mide desde que el pedido entra al Gestor: lo que pasa antes, esperando datos del solicitante, no es tiempo de Legales | Gestor |
| `colaPorRuta` | Cada vez que un pedido entra a la cola de una ruta (`ruta_asignada` o `escalado`), el tiempo hasta el **primer** `tomado` siguiente, en la ruta de esa cola. Las colas todavía abiertas no entran. Mediana y p90 | Gestor |
| `resueltosPorPlantilla` | Pedidos completados con ruta final `plantilla` (no escalados) sobre pedidos completados con ruta conocida | Gestor |
| `incompletosAlIngresar` | Pedidos con algún `pedido_incompleto` sobre pedidos con `pedido_creado`. Un pedido cuenta una vez | Intake |
| `duplicadosDetectados` | Cantidad de `posible_duplicado` | Intake |
| `escalamientos` | Pedidos con `escalado` sobre pedidos que pasaron por la ruta `plantilla` (más los escalados, para que no pase de 100 %) | Gestor |
| `accesosDenegados` | `acceso_denegado` sobre `acceso_permitido` más `acceso_denegado` | API de permisos |

## Todavía no se calcula

Estos puntos de las listas de arriba no se pueden calcular con los hechos de hoy. Los nombres son los de `PENDIENTES`.

| Indicador | Por qué no |
|---|---|
| `consultas_en_que_quedo` | (motivo de 05 §4.4.2) |
| … una fila por cada una de las 9 entradas de `PENDIENTES` … | |
```

Y la sección final queda así (reemplaza la actual):

```markdown
## Pendiente

- Tomar una línea de base con el circuito actual antes de cambiarlo.
```

### 7.2 `app/README.md`

- Primer párrafo: pasa de «Hoy solo tiene el contrato…» a decir que hoy tiene el contrato (`src/contrato/`), el lector común de hechos (`src/lectura/`) y los módulos transversales de #23 (`src/notificaciones/`, `src/auditoria/`, `src/metricas/`); `triage/` y `gestor/` los suma #21.
- Nueva sección «Notificaciones, auditoría y métricas» (después de «Cómo lo importa un paquete hermano»): un ejemplo corto con `crearNotificaciones`, `crearAuditoria` y `crearMetricas`, qué hace `sincronizar()` y qué lee cada uno; que viven en memoria y se pierden al reiniciar; que la bandeja es ficticia (no envía nada); que la auditoría solo agrega; que `cursor_invalido` y `hecho_invalido` no confirman nada; que `src/lectura/` es el lector compartido (puro, sin estado); y la regla de privacidad.
- «Reglas»: sumar una línea que diga que los módulos de #23 importan solo el contrato y `src/lectura/`, y que ninguno importa a otro.
- Mantener todas las cadenas que ya exige `app/test/contrato/paquete.test.ts` (CA-C3).

### 7.3 `README.md` (raíz)

- Fila «Notificaciones, auditoría, métricas» de «Piezas»: el estado pasa de «Pendiente ([`metricas/`](metricas/))» a «Hecho en la app, en memoria ([`metricas/`](metricas/))».
- «Estructura del repo»: la línea `src/notificaciones/, src/auditoria/, src/metricas/   (#23, pendiente)` pasa a cuatro líneas: `src/lectura/` (lector común de hechos, #23), `src/notificaciones/` (bandeja de salida ficticia, #23), `src/auditoria/` (solo agregar, #23) y `src/metricas/` (indicadores, #23). Tienen que seguir apareciendo `src/notificaciones/`, `src/auditoria/` y `src/metricas/` (lo exige `app/test/contrato/docs.test.ts`, CA-C3).
- «Próximos pasos», punto 3: pasa de «definición de cada indicador…» a tomar la línea de base y revisar los indicadores pendientes de `metricas/README.md`.

### 7.4 `docs/decisiones.md`

En la tabla «Controles de privacidad», las filas `| Auditoría de solo agregar | Pendiente |` y `| Logs y notificaciones sin contenido | Pendiente |` pasan a `| Hecho en la app (en memoria) |`. No se tocan las demás.

## 8. Tabla CA → test

Todos los tests usan `node:test` y `node:assert/strict`. El nombre empieza con el CA. Los «(typecheck)» llevan `@ts-expect-error` y fallan en `npm run typecheck` si el error desaparece. Las escenas son las de §6; «fuentes» = `fuentesFicticias(...)`.

| CA | Archivo | Test |
|---|---|---|
| CA-N1 | `app/test/lectura/lectura.test.ts` | `CA-N1: leerNuevos lee los orígenes pedidos desde null, devuelve los hechos por origen y los cursores nuevos` |
| CA-N1 | idem | `CA-N1: sin novedades devuelve el cursor recibido y con null y sin hechos deja null` |
| CA-N1 | idem | `CA-N1: Fuentes, Cursores y Leidos exigen exactamente los orígenes pedidos (typecheck)` |
| CA-N1 | `app/test/notificaciones/notificaciones.test.ts` | `CA-N1: notificaciones lee solo intake y gestor, desde null y luego desde su cursor` (con la fuente de permisos sin llamadas) |
| CA-N1 | idem | `CA-N1: crearNotificaciones no exige la fuente de permisos (typecheck)` |
| CA-N1 | `app/test/auditoria/auditoria.test.ts` | `CA-N1: auditoría lee los tres orígenes, desde null y luego desde su cursor` |
| CA-N1 | `app/test/metricas/metricas.test.ts` | `CA-N1: métricas lee los tres orígenes, desde null y luego desde su cursor` |
| CA-N2 | `app/test/lectura/lectura.test.ts` | `CA-N2: claveDeHecho usa el id, salvo en el Gestor, que usa pedidoId y requestId` |
| CA-N2 | idem | `CA-N2: compararHechos ordena por instante, origen y número, no por texto` |
| CA-N2 | `app/test/notificaciones/notificaciones.test.ts` | `CA-N2: notificaciones: una tanda, tandas de a uno y repetir sincronizar dan la misma bandeja` |
| CA-N2 | idem | `CA-N2: notificaciones: un hecho del Gestor re-emitido con otro cursor y el mismo requestId no notifica de nuevo` (`conRepetidos`) |
| CA-N2 | `app/test/auditoria/auditoria.test.ts` | `CA-N2: auditoría: una tanda, tandas de a uno y repetir sincronizar dan las mismas entradas` |
| CA-N2 | idem | `CA-N2: auditoría: un hecho del Gestor re-emitido con otro cursor y el mismo requestId no agrega otra entrada` |
| CA-N2 | `app/test/metricas/metricas.test.ts` | `CA-N2: métricas: una tanda, tandas de a uno y repetir sincronizar dan los mismos indicadores` (con `escenaMetricas`) |
| CA-N2 | idem | `CA-N2: métricas: un hecho del Gestor re-emitido con otro cursor y el mismo requestId no se cuenta de nuevo` |
| CA-N3 | `app/test/lectura/lectura.test.ts` | `CA-N3: leerNuevos devuelve cursor_invalido con el origen, también con un cursor de otro origen, y no devuelve hechos` |
| CA-N3 | `app/test/notificaciones/notificaciones.test.ts` | `CA-N3: notificaciones: cursor_invalido no confirma nada, ni de los otros orígenes` |
| CA-N3 | `app/test/auditoria/auditoria.test.ts` | `CA-N3: auditoría: cursor_invalido no confirma nada, ni de los otros orígenes` |
| CA-N3 | `app/test/metricas/metricas.test.ts` | `CA-N3: métricas: cursor_invalido no confirma nada, ni de los otros orígenes` |
| CA-N4 | `app/test/lectura/lectura.test.ts` | `CA-N4: leerNuevos rechaza hechos de otro origen, con id ajeno, con fecha inválida o con acción desconocida, sin devolver el hecho` |
| CA-N4 | `app/test/notificaciones/notificaciones.test.ts` | `CA-N4: notificaciones: hecho_invalido no confirma nada` |
| CA-N4 | `app/test/auditoria/auditoria.test.ts` | `CA-N4: auditoría: hecho_invalido no confirma nada` |
| CA-N4 | `app/test/metricas/metricas.test.ts` | `CA-N4: métricas: hecho_invalido no confirma nada` |
| CA-N5 | `app/test/lectura/lectura.test.ts` | `CA-N5: unaALaVez devuelve la misma promesa mientras hay una en curso y vuelve a ejecutar después, incluso tras un rechazo` |
| CA-N5 | idem | `CA-N5: leerNuevos propaga el rechazo de la fuente` |
| CA-N5 | `app/test/notificaciones/notificaciones.test.ts` | `CA-N5: notificaciones: dos sincronizar a la vez comparten la lectura y una fuente que falla deja el estado intacto` |
| CA-N5 | `app/test/auditoria/auditoria.test.ts` | `CA-N5: auditoría: dos sincronizar a la vez comparten la lectura y una fuente que falla deja el estado intacto` |
| CA-N5 | `app/test/metricas/metricas.test.ts` | `CA-N5: métricas: dos sincronizar a la vez comparten la lectura y una fuente que falla deja el estado intacto` |
| CA-N6 | `app/test/notificaciones/notificaciones.test.ts` | `CA-N6: pedido_incompleto notifica faltan_datos a los solicitantes acumulados, con el mismo pedidoId` (`intake:2` → 1; `intake:6` → 2; un solicitante agregado después no recibe la anterior) |
| CA-N7 | idem | `CA-N7: tomado y completado notifican a los solicitantes con alta hasta el hecho y el resto de los hechos no notifica` (bandeja completa de §6.2; segundo `tomado` con otra persona) |
| CA-N7 | idem | `CA-N7: un tomado o completado del Gestor notifica al solicitante cuyo alta (anterior) llega en una tanda posterior` |
| CA-N2 | idem | `CA-N2: notificaciones: la bandeja no depende de cómo se partan las lecturas ni del orden de llegada entre orígenes` |
| CA-N8 | idem | `CA-N8: un hecho del Gestor sin solicitante conocido no notifica y se cuenta una sola vez en sinDestinatario` |
| CA-N8 | idem | `CA-N8: sinDestinatario cuenta el hecho en la pasada en que no tiene a nadie y no vuelve a contarlo cuando una alta posterior lo resuelve` |
| CA-N9 | idem | `CA-N9: la bandeja es una copia congelada y ordenada, y el módulo expone solo sincronizar y bandeja` |
| CA-N9 | idem | `CA-N9: la bandeja es [] antes de sincronizar y sus notificaciones tienen exactamente las claves del tipo` |
| CA-N10 | `app/test/auditoria/auditoria.test.ts` | `CA-N10: una entrada por hecho con id, origen, en, pedidoId, quien y accion, y de y a en el Gestor` |
| CA-N10 | idem | `CA-N10: las entradas no copian emails, requestId, faltan, candidato ni confianza` |
| CA-N11 | idem | `CA-N11: el orden es total y no depende del orden de llegada` (Gestor llega después que permisos) |
| CA-N11 | idem | `CA-N11: entradas filtra por pedidoId exacto` |
| CA-N12 | idem | `CA-N12: la auditoría expone solo sincronizar y entradas, y no se le puede agregar nada` |
| CA-N12 | idem | `CA-N12: lo que devuelve entradas está congelado y las lecturas siguientes conservan todo` |
| CA-N12 | idem | `CA-N12: no hay operación para editar ni borrar entradas (typecheck)` |
| CA-N13 | `app/test/metricas/metricas.test.ts` | `CA-N13: cicloPorRuta da n, mediana y p90 por ruta final` |
| CA-N13 | idem | `CA-N13: colaPorRuta mide hasta el primer tomado, cuenta las dos colas de un escalado y deja fuera las abiertas` |
| CA-N13 | idem | `CA-N13: un completado sin ingresado o sin ruta no entra en el ciclo` |
| CA-N14 | idem | `CA-N14: resueltosPorPlantilla es 4 de 8 (50 %)` |
| CA-N15 | idem | `CA-N15: incompletosAlIngresar es 3 de 10 (30 %) y un pedido con dos avisos cuenta una vez` |
| CA-N16 | idem | `CA-N16: duplicadosDetectados es 2 y no crece al releer` |
| CA-N17 | idem | `CA-N17: escalamientos es 1 de 5 (20 %)` |
| CA-N18 | idem | `CA-N18: accesosDenegados es 2 de 8 (25 %) y cuenta el acceso sin usuario` |
| CA-N19 | idem | `CA-N19: completadosPorPersonaSemana agrupa por persona y semana UTC en orden` |
| CA-N20 | idem | `CA-N20: sin hechos todos los indicadores quedan en null o cero` |
| CA-N20 | idem | `CA-N20: resumir calcula mediana y p90 con el rango más cercano y devuelve null sin muestras` |
| CA-N21 | idem | `CA-N21: calcular devuelve valores iguales en objetos distintos y solo sincronizar los cambia` |
| CA-N22 | `app/test/metricas/readme.test.ts` | `CA-N22: metricas/README.md define cada indicador de Indicadores en «Cómo se calcula» y conserva las listas` |
| CA-N23 | idem | `CA-N23: PENDIENTES tiene motivo y está en «Todavía no se calcula», y cada punto del README original queda cubierto` |
| CA-N24 | `app/test/modulos/docs.test.ts` | `CA-N24: el README raíz ubica src/lectura y los módulos de #23 y ya no los marca pendientes` |
| CA-N24 | idem | `CA-N24: app/README.md explica lectura, los tres módulos, sincronizar y que no envían nada` |
| CA-N24 | idem | `CA-N24: docs/decisiones.md marca los dos controles como hechos en la app (en memoria)` |
| CA-N25 | `app/test/modulos/privacidad.test.ts` | `CA-N25: las salidas de los tres módulos no contienen TRAMPA ni claves de contenido` (recorre `bandeja()`, `entradas()` con y sin filtro, `calcular()`, `PENDIENTES` y los `ResultadoSync`; verifica que no estén vacías) |
| CA-N25 | idem | `CA-N25: las claves de cada objeto de salida son exactamente las del tipo` (tabla de §6.4) |
| CA-N25 | idem | `CA-N25: los emails solo salen como para de la bandeja` |
| CA-N25 | idem | `CA-N25: un hecho inválido con valores trampa no aparece en el resultado` |
| CA-N26 | `app/test/modulos/reglas.test.ts` | `CA-N26: los archivos de los módulos nuevos solo importan lo permitido` |
| CA-N26 | idem | `CA-N26: los módulos nuevos no contienen any, TODO, enum ni namespace` |
| CA-N26 | idem | `CA-N26: los módulos nuevos no escriben logs ni leen el entorno, el reloj ni el azar` |
| CA-N26 | idem | `CA-N26: cada carpeta nueva tiene un index.ts` |
| CA-N27 | (sin test propio) | Los comandos del perfil y los `git diff` de la tarea V (`06-tareas.md`) |

Detalles para armar los tests:

- **Tandas de a uno (CA-N2).** Se parte de `fuentesFicticias()` vacías, se llama `agregarHecho(f, h)` con cada hecho de la escena **en el orden del arreglo de la escena** y después de cada uno `await modulo.sincronizar()`; se compara con `deepEqual` contra el módulo que leyó todo en una tanda. Luego se llama `sincronizar()` tres veces más y se compara otra vez.
- **Cursor inválido (CA-N3).** Se sincroniza con la escena completa, se llama `f.gestor.vaciar()` y se agrega un hecho nuevo al Intake; `sincronizar()` devuelve `{ clase: 'cursor_invalido', origen: 'gestor' }`; la salida (`bandeja`, `entradas`, `calcular`) es la de antes del hecho nuevo, y `f.intake.llamadas` termina dos veces seguidas en el mismo `desde` (el cursor no avanzó).
- **Hecho inválido (CA-N4).** Se agrega a la fuente un hecho cuyo `origen`, `id`, `en` o `accion` está roto (casteado), junto con un hecho válido en la misma tanda; el resultado es `{ clase: 'hecho_invalido', origen }`; ni el hecho válido de la tanda ni los de otros orígenes quedan aplicados.
- **Una a la vez (CA-N5).** `const a = m.sincronizar(); const b = m.sincronizar(); assert.equal(a, b)`; la fuente tiene una sola llamada por origen. Con `f.gestor.falla = new Error('x')`: `await assert.rejects(m.sincronizar(), /x/)`, salida intacta; con `falla = null`, el siguiente `sincronizar()` aplica todo.
- **Congelado (CA-N9, CA-N12).** Se mutan los resultados con casts (`as unknown as unknown[]`, `as unknown as Record<string, unknown>`) y se espera `TypeError` (los módulos ESM corren en modo estricto); se verifica además `Object.isFrozen`.
- **No exponer nada más (CA-N9, CA-N12).** `assert.deepEqual(Object.keys(modulo).sort(), ['bandeja', 'sincronizar'])` (y `['entradas', 'sincronizar']`); agregar una propiedad al objeto lanza `TypeError` porque está congelado.
- **Privacidad (CA-N25).** Escena `escenaTrampa`; los tres módulos con las mismas `fuentesFicticias(escenaTrampa)`; después de `sincronizar()` se juntan todas las salidas y, para cada una, `JSON.stringify` no coincide con `/TRAMPA/`, ninguna clave recursiva está en `CLAVES_CONTENIDO` ni es `detalle` o `extra`. Para «no vacías»: la bandeja tiene al menos una de cada motivo, `entradas()` tiene 27, y `calcular()` tiene `duplicadosDetectados > 0`, `escalamientos.numerador > 0` y `accesosDenegados.numerador > 0`. Las entradas y los indicadores no contienen `@`.

## 9. Convenciones y riesgos

- **Orden de los archivos de test.** Los tests de módulo corren con `node --test 'test/**/*.test.ts'` y no comparten estado: cada uno crea sus fuentes y sus módulos.
- **Consistencia entre CA-N19 y el contrato.** `completado.actor` puede ser un módulo; esos no se cuentan por persona (la escena no los incluye).
- **Escenas con empate de `en`.** La escena de métricas tiene hechos del Gestor con el mismo `en` (por ejemplo, `ruta_asignada` de P-0101 y `ingresado` de P-0103 a los 10 minutos). No afecta a ningún indicador porque cada pedido plegado va en su orden; `numerar` conserva el orden de la tabla.
- **Riesgo conocido, fuera del alcance.** Un hecho de una acción válida con campos faltantes (por ejemplo, `pedido_incompleto` sin `faltan`) no se valida: D9 valida solo origen, `id`, `en` y `accion`. El tipo lo impide en compilación.
