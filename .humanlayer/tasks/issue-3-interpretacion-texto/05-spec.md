---
task: issue-3-interpretacion-texto
type: spec (funcional + técnica + tareas)
repo: legales-pedidos
fuentes: ticket.md; intake-recepcion/03-design-discussion-intake.md (Q1, Q2), 04-spec-funcional-intake.md, 05-spec-tecnica-intake.md (§2.4, §4, §5.2-§5.5, §6), 06-tareas-intake.md (T2, T3, T4)
---

# Spec: interpretación del texto (normalizar, clasificar, extraer, validar)

Cuatro módulos de funciones puras, sin estado, sin I/O, sin red y sin reloj. Todo dentro de `intake/`; las rutas son relativas a `intake/` y los comandos se corren ahí. Este documento alcanza para implementarlo sin leer las specs de `intake-recepcion/`; si hay diferencia, **manda este documento** (ver «Decisiones»).

## 1. Qué hay que lograr

A partir del texto de un mensaje, devolver: texto normalizado, tipo de pedido (`nda`, `proveedor`, `revision_documento` o `desconocido`), campos extraídos y campos faltantes según el tipo. Reglas en castellano, deterministas, sin modelos de lenguaje (Q1).

Alcance: `normalizar.ts`, `clasificar.ts`, `extraer.ts`, `validar.ts` y sus tests. **No se toca** `src/tipos.ts` (contrato de #1) ni `test/ayudas.ts`: se importan. No se crean otros módulos en `src/`.

## 2. Criterios de aceptación

Los CA vienen de la spec funcional del Intake; se recortan a lo que este issue puede verificar con funciones puras.

- **CA-8 · Tipo por reglas.** Dado un texto normalizado con más señales de un tipo que de los otros («NDA» o «confidencialidad» → `nda`; «proveedor» o «contrato de servicio/suministro» → `proveedor`; «revisar» o «nos mandaron» → `revision_documento`), cuando se clasifica, entonces el tipo es ese. Mayúsculas y acentos no cambian el resultado.
- **CA-9 · Desconocido (parte de clasificación).** Dado un texto sin señales, o con empate en el puntaje máximo entre dos o más tipos, cuando se clasifica, entonces el tipo es `desconocido`. Para `desconocido`, `camposFaltantes` devuelve `['tipo']`. (Estado `incompleto` y aviso al solicitante: issue de orquestación.)
- **CA-10 · Extracción y campos mínimos.** Dado un texto y un tipo, cuando se extraen los campos (por etiqueta `Campo: valor` o por patrón) y se validan, entonces `camposFaltantes` lista, en el orden de `CAMPOS_MINIMOS`, los que no se encontraron; `documento_adjunto` está presente si hay al menos un adjunto. Un texto sin datos da `{}`. (Estado `recibido` y derivación a Triage: issue de orquestación.)
- **T-1 · Normalización (§5.2).** Limpia citas y firmas, quita acentos, descarta stopwords y compara contrapartes: `'Acme Logística'` = `'Acme Logística S.A.'`, distinta de `'Beta Transportes S.A.'`.
- **T-2 · Regex seguras (§6).** Ninguna expresión regular tiene cuantificadores anidados sobre el mismo grupo (ver §4).
- **T-3 · Verde.** `npm run typecheck && npm test` pasan, con los tests de T2, T3 y T4.

Casos de error y vacíos (explícitos): texto vacío → `normalizarTexto('')` es `''`, `palabras('')` es un `Set` vacío, `clasificar('')` es `desconocido`, `extraerCampos('')` es `{}`. Etiqueta con valor vacío → no cuenta. Nombre de contraparte vacío → `mismaContraparte` es `false`. No hay UI: no aplican anchos de pantalla.

## 3. Restricciones de sintaxis (Node strip-only, §2.4)

- Sin `enum`, sin parameter properties, sin `namespace` con valores: uniones de strings y objetos `as const`.
- Imports relativos con extensión `.ts`; tipos con `import type { … } from './tipos.ts'` (`verbatimModuleSyntax`).
- Sin dependencias nuevas. Tests con `node:test` y `node:assert/strict`. Armar mensajes con `mensaje()` de `test/ayudas.ts`.
- `tsconfig` ya trae `strict`, `noUncheckedIndexedAccess` y `erasableSyntaxOnly`: indexar con `?.`/`??`.
- Las regex de constantes exportadas (`SEÑALES`) y las de módulo **no llevan flags `g` ni `y`** (con `.test` y `.exec` guardan `lastIndex` y dan resultados distintos entre llamadas). Para iterar, usar `matchAll`.
- Verificado en el entorno: Node local v24.23.0 corre los `.ts` y `npm test` / `npm run typecheck` pasan sobre #1. No cambiar `engines` (`>=26`).

## 4. Regex sin cuantificadores anidados (§6)

Regla: **ningún grupo, capturante o no, con cuantificador `*`, `+` o `{n,}`/`{n,m}` contiene adentro otro cuantificador**, ni hay alternativas que se solapan bajo un cuantificador. Los largos se acotan (`{8,160}`).

Hallazgo que obliga a apartarse de la spec técnica: los patrones `contraparte (1)` y `(2)` de §5.3 tienen la forma `X*(?:\s+X*)*` y violan la regla. Medido en un prototipo (Node 24): `contraparte (1)` sobre `'Aaaa '.repeat(20000)` (100 000 caracteres) tarda unos 4 s; el reemplazo de §5.3 de abajo, 15-25 ms. Los demás patrones de §5.2, §5.3 y §5.4 cumplen la regla tal cual.

Verificación: `test/regex-seguras.test.ts` (ver §7) hace (a) un escaneo del texto de los cuatro módulos con la heurística `/\((?:\?:)?[^()]*[*+}][^()]*\)[*+{]/` (grupo con cuantificador adentro y cuantificador afuera), que tiene que dar 0 coincidencias; y (b) pruebas de tiempo con entradas hostiles de 100 000 caracteres (`'Aaaa '.repeat(20000)`, `'con Aaaa '.repeat(20000)`, `'para '.repeat(20000)`, `' '.repeat(100000) + 'para'`), cada una por debajo de 500 ms. La heurística es una red, no la regla: si da un falso positivo, reescribir el código (no debilitar el test). Cuidado con los comentarios: no pegar ejemplos de regex anidadas en los `.ts` de `src/`.

## 5. Archivos

| Archivo | Acción |
|---|---|
| `src/normalizar.ts` | crear |
| `src/clasificar.ts` | crear |
| `src/extraer.ts` | crear |
| `src/validar.ts` | crear |
| `test/normalizar.test.ts`, `test/clasificar.test.ts`, `test/extraer.test.ts`, `test/validar.test.ts`, `test/regex-seguras.test.ts` | crear |
| `src/tipos.ts`, `test/ayudas.ts`, `package.json`, `tsconfig.json` | no tocar |

Dependencias entre módulos: `clasificar.ts`, `extraer.ts` y `validar.ts` importan solo tipos y, `clasificar.ts` y `extraer.ts`, `normalizarTexto` de `normalizar.ts`. `validar.ts` no depende de otros módulos.

## 6. Constantes y firmas exportadas

Solo se exporta lo de esta lista. Los helpers internos no se exportan.

### 6.1 `src/normalizar.ts`

```ts
export const STOPWORDS: ReadonlySet<string>;
export function limpiarCuerpo(texto: string): string;
export function normalizarTexto(texto: string): string;
export function palabras(texto: string): Set<string>;
export function textoDe(m: MensajeEntrante): string;     // `${m.asunto ?? ''}\n${limpiarCuerpo(m.cuerpo)}`
export function tokensContraparte(nombre: string): string[];
export function mismaContraparte(a: string, b: string): boolean;
```

`STOPWORDS` (valores exactos, ya normalizados): `a al ante con de del el en la las lo los para por que se un una y o hola buenas buen dia gracias saludos necesito necesitamos favor me nos les es su sus mi este esta hay como pero ya tambien porfa quiero queremos`.

Reglas:
1. `limpiarCuerpo`: parte en líneas (`/\r?\n/`); descarta las que empiezan con `>` (admite espacios o tabs antes); corta desde la primera línea que cumple `/^--\s*$/`, `/^El .+ escribi[oó]:\s*$/`, `/^On .+ wrote:\s*$/` o `/^-{2,}\s*(Mensaje original|Original Message)/i`, sin incluirla; une el resto con `\n`, sin otro cambio.
2. `normalizarTexto`: `normalize('NFD')`, quita `\p{M}` (flag `u`), minúsculas, reemplaza `/[^a-z0-9]+/g` por un espacio, recorta. Ejemplos: `'Logística S.A.'` → `'logistica s a'`; `'Año'` → `'ano'`.
3. `palabras`: `normalizarTexto`, `split(' ')`, conserva las de 3 o más caracteres que no estén en `STOPWORDS`; devuelve un `Set`.
4. `tokensContraparte`: `normalizarTexto(nombre)` partido por espacios, sin tokens de una letra y sin `sa`, `srl`, `sas`. Devuelve un array sin repetidos.
5. `mismaContraparte(a, b)`: `false` si alguno de los dos conjuntos de tokens está vacío; si no, `true` cuando el conjunto más chico (el de `a` si empatan) está incluido en el otro.

### 6.2 `src/clasificar.ts`

```ts
export const SEÑALES: Readonly<Record<TipoConocido, readonly RegExp[]>>;
export function clasificar(texto: string): TipoPedido;   // normaliza adentro con normalizarTexto
```

`SEÑALES`, sobre texto normalizado (valores exactos; el `|` es el de la regex):

| Tipo | Señales |
|---|---|
| `nda` | `/\bnda\b/`, `/confidencialidad/` |
| `proveedor` | `/\bproveedor/`, `/contrato de (servicio\|suministro)/` |
| `revision_documento` | `/\brevis(ar\|ion\|en)\b/`, `/\bnos (mando\|mandaron\|envio\|enviaron\|paso\|pasaron)\b/` |

Puntaje de un tipo = cantidad de sus señales que coinciden (cada una cuenta una vez). Gana el puntaje más alto; si el máximo es 0 o hay empate en el máximo, `desconocido`.

### 6.3 `src/extraer.ts`

```ts
export const ETIQUETAS: Readonly<Record<CampoExtraible, readonly string[]>>;
export function extraerCampos(texto: string): Campos;   // texto = textoDe(m), con mayúsculas y acentos originales
```

`ETIQUETAS` (valores exactos, ya normalizados: sin acentos, minúsculas):

| Campo | Etiquetas |
|---|---|
| `contraparte` | `contraparte`, `empresa`, `razon social`, `proveedor`, `cliente` |
| `proposito` | `proposito`, `motivo`, `objetivo`, `para que` |
| `objeto_servicio` | `objeto`, `servicio`, `objeto del servicio` |
| `plazo` | `plazo`, `duracion`, `vigencia` |

Se extraen siempre los cuatro campos, sin importar el tipo. Cada campo se resuelve por separado: **la etiqueta gana al patrón**. El resultado solo tiene las claves encontradas (nunca una clave con `undefined`): sin datos, `{}` (`assert.deepEqual(x, {})` tiene que pasar).

**Por etiqueta.** Por cada línea (`/\r?\n/`), se corta en el primer `:`; si `normalizarTexto(lo de la izquierda)` es exactamente una etiqueta de un campo, el valor es lo de la derecha recortado y cortado a 200 caracteres. Valor vacío: la línea no cuenta (se cae al patrón). Si un campo tiene varias líneas con etiqueta, gana la primera. Los guiones o viñetas antes de la etiqueta no molestan (se normalizan).

**Por patrón** (solo si el campo no vino por etiqueta); primera coincidencia sobre el texto original, el grupo 1 recortado es el valor. Los `|` son de la regex:
- `proposito`: `/\bpara\s+([^.\n?!]{8,160})/iu`
- `objeto_servicio`: `/\b(?:servicio|suministro)\s+de\s+([^.,\n]{3,120})/iu`
- `plazo`: `/\b(\d{1,3}\s*(?:d[ií]as|semanas|meses|años))\b/iu`

**`contraparte` por patrón, sin regex anidada (reemplaza a (1) y (2) de §5.3).**
- `TOKEN = /(?<![\p{L}\d])[A-ZÁÉÍÓÚÑ][\p{L}\d&.-]*/gu` (palabra con mayúscula inicial, no pegada a una letra o dígito anterior; usar `matchAll`).
- *Corrida*: tokens consecutivos en el texto cuyo único separador es espacio o tab (`/^[ \t]+$/`; un salto de línea corta). Una corrida también termina después de un token que acaba en `.` y no es sufijo.
- *Sufijo*: un token exactamente igual a `S.A.S.`, `S.R.L.` o `S.A.`.
- Primero: en la primera corrida con un sufijo que no sea su primer token, el valor es el texto original desde el inicio de la corrida hasta el fin del primer sufijo. Ejemplo: `'… nos mandó Gamma Software S.A. por licencias'` → `Gamma Software S.A.`.
- Si no: la primera ocurrencia de `/\bcon[ \t]+(?=[A-ZÁÉÍÓÚÑ])/gu` cuyo texto siguiente empiece una corrida; el valor es esa corrida completa, sin puntos finales. Ejemplo: `'NDA con Acme Logística para evaluar'` → `Acme Logística`.

### 6.4 `src/validar.ts`

```ts
export const CAMPOS_MINIMOS: Readonly<Record<TipoPedido, readonly NombreCampo[]>>;
export function camposFaltantes(tipo: TipoPedido, campos: Campos, cantidadAdjuntos: number): NombreCampo[];
```

`CAMPOS_MINIMOS` (Q2, supuesto a validar con Legales; valores y orden exactos):

| Tipo | Campos mínimos |
|---|---|
| `nda` | `contraparte`, `proposito` |
| `proveedor` | `contraparte`, `proposito`, `objeto_servicio`, `plazo` |
| `revision_documento` | `contraparte`, `proposito`, `documento_adjunto` |
| `desconocido` | `tipo` |

`camposFaltantes` recorre `CAMPOS_MINIMOS[tipo]` en orden y devuelve los que faltan: `documento_adjunto` falta si `cantidadAdjuntos === 0`; `tipo` falta siempre (solo existe en `desconocido`); el resto, si `campos[k]` no está o `trim()` queda vacío. Devuelve un array nuevo; no modifica `campos`.

## 7. Tests y trazabilidad CA → test

Un archivo por módulo, `node:test`, datos ficticios (dominio `empresa.test`, razones sociales inventadas).

| Criterio | Test | Tipo |
|---|---|---|
| T-1 | `test/normalizar.test.ts` · «limpiarCuerpo quita citas `>` y firma `-- `, y corta en `El … escribió:`»; «normalizarTexto quita acentos y puntuación (`Logística S.A.` → `logistica s a`)»; «palabras descarta stopwords y palabras de menos de 3 letras»; «tokensContraparte ignora sufijos societarios»; «mismaContraparte: `Acme Logística` = `Acme Logística S.A.`, ≠ `Beta Transportes S.A.`, vacío → false»; «textoDe junta asunto y cuerpo limpio» | unitario |
| CA-8 | `test/clasificar.test.ts` · «reconoce nda, proveedor y revisión» (`Necesitamos un NDA con…` → `nda`; `Contrato de servicio con…` y `contrato con el proveedor…` → `proveedor`; `Revisar el contrato que nos mandó…` → `revision_documento`); «mayúsculas y acentos no cambian el tipo» | unitario |
| CA-9 | `test/clasificar.test.ts` · «sin señales → desconocido» (`Tengo que firmar algo`, `''`); «empate → desconocido» (una señal de `nda` y una de `proveedor`); `test/validar.test.ts` · «desconocido → `['tipo']`» | unitario |
| CA-10 | `test/extraer.test.ts` · «cada etiqueta de la tabla, incluida `Razón social:` con acento»; «la etiqueta gana al patrón»; «etiqueta vacía cae al patrón»; «contraparte con sufijo y con `con`»; «propósito, objeto y plazo por patrón»; «sin datos → `{}`»; `test/validar.test.ts` · «faltantes en orden por tipo»; «`documento_adjunto` por cantidad (0 falta, 1 no)»; «valor en blanco cuenta como faltante» | unitario |
| T-2 | `test/regex-seguras.test.ts` · «sin grupos cuantificados con cuantificador adentro (escaneo de `src/`)»; «entradas hostiles de 100 000 caracteres terminan en menos de 500 ms» | unitario |
| T-3 | `npm run typecheck && npm test` | comando |

Casos con valor esperado (usarlos tal cual; son los oráculos mínimos):

| Entrada | Resultado |
|---|---|
| `extraerCampos('Necesito un NDA con Acme Logística para evaluar la integración de envíos.')` | `{ contraparte: 'Acme Logística', proposito: 'evaluar la integración de envíos' }` |
| `extraerCampos('Contrato de servicio con Limpiezas Sur S.R.L., limpieza de oficinas, 12 meses')` | `{ contraparte: 'Limpiezas Sur S.R.L.', plazo: '12 meses' }` |
| `extraerCampos('Razón social: Zeta Seguridad S.A.\nPropósito: proteger el modelo de datos')` | `{ contraparte: 'Zeta Seguridad S.A.', proposito: 'proteger el modelo de datos' }` |
| `extraerCampos('Objeto: catering para eventos\nPlazo: 6 meses')` | `{ objeto_servicio: 'catering para eventos', plazo: '6 meses' }` (sin `proposito`: tras `para` quedan 7 letras, menos que el mínimo `{8,160}`) |
| `extraerCampos('Contraparte: Beta SRL\nHablar con Gamma Software S.A. para firmar el acuerdo')` | `contraparte` = `Beta SRL` (etiqueta sobre patrón) |
| `extraerCampos('Plazo:\nvigencia 6 meses')` | `{ plazo: '6 meses' }` (etiqueta vacía cae al patrón) |
| `extraerCampos('Tengo que firmar algo')` | `{}` |
| `camposFaltantes('revision_documento', { contraparte: 'Delta Consultores S.A.', proposito: 'revisar el acuerdo' }, 0)` | `['documento_adjunto']` |
| `camposFaltantes('proveedor', { contraparte: 'X', proposito: 'Y', objeto_servicio: 'Z' }, 0)` | `['plazo']` |
| `mismaContraparte('Acme Logística', 'Acme Logística S.A.')` | `true` |

## 8. Tareas (un solo implementador; T2 → T3 → T4)

Son un cambio acoplado: T3 y T4 importan `normalizarTexto` de T2 y T4 puede obligar a ajustar `STOPWORDS` o `SEÑALES` si un caso no da. Las hace la misma persona, en este orden, un commit por tarea. Ninguna escribe estado (funciones puras). Cada una termina con `npm run typecheck` en verde.

**T2 · Normalización.** Archivos: `src/normalizar.ts`, `test/normalizar.test.ts`. Hace: §6.1. CA: T-1 (base de CA-8 y de la comparación de contrapartes). Verificación: `node --test test/normalizar.test.ts && npm run typecheck`. Depende de: #1 (ya en la rama).

**T3 · Clasificación.** Archivos: `src/clasificar.ts`, `test/clasificar.test.ts`. Hace: §6.2. CA: CA-8, CA-9 (clasificación). Verificación: `node --test test/clasificar.test.ts && npm run typecheck`. Depende de: T2.

**T4 · Extracción, validación y regex seguras.** Archivos: `src/extraer.ts`, `src/validar.ts`, `test/extraer.test.ts`, `test/validar.test.ts`, `test/regex-seguras.test.ts`. Hace: §6.3, §6.4 y §4. CA: CA-9 (faltante `tipo`), CA-10, T-2. Verificación: `node --test test/extraer.test.ts test/validar.test.ts test/regex-seguras.test.ts && npm run typecheck && npm test`. Depende de: T2 (T3 por el escaneo de T-2, que lee `clasificar.ts`).

Cierre: `npm run typecheck && npm test` desde `intake/`. Actualizar `.humanlayer/tasks/issue-3-interpretacion-texto/07-progreso.md`.

## 9. Decisiones

| # | Duda | Decisión y motivo |
|---|---|---|
| D1 | Q1 de la discusión de diseño usa `/revis(ar\|ión)/`; §5.4 usa `/\brevis(ar\|ion\|en)\b/` | Vale §5.4: opera sobre texto ya sin acentos (`ión` nunca coincidiría) y es la que cita el ticket. |
| D2 | CA-10 dice «extraen los campos de su tipo»; §5.3 dice «los cuatro campos siempre» | Vale §5.3: `extraerCampos(texto)` no recibe el tipo, y un pedido `desconocido` puede reclasificarse luego sin volver a leer el texto. `validar` decide cuáles cuentan. |
| D3 | Los patrones `contraparte (1)` y `(2)` de §5.3 violan §6 (miden unos 4 s con 100 000 caracteres) | Se reemplazan por el recorrido por tokens de §6.3. Mismo resultado en los ejemplos de las specs (`Gamma Software S.A.`, `Acme Logística`, `Limpiezas Sur S.R.L.`, `Omega Datos S.A.`). |
| D4 | `\s+` entre palabras del nombre admitía saltos de línea | Solo espacio o tab: un nombre no cruza líneas. Una corrida también corta después de un token que termina en `.` (si no, `con Acme. Necesito…` daría `Acme. Necesito` y `mismaContraparte` fallaría). |
| D5 | Etiqueta con valor vacío: ¿se cae al patrón? | Sí (§5.3: «no cuenta»). |
| D6 | Detalles de `limpiarCuerpo` que las specs no fijan | Citas con espacios antes del `>` también se descartan; el resultado une líneas con `\n` sin recortar; se acepta `\r\n`. |
| D7 | Valor «en blanco» de un campo | Cuenta como faltante (`trim()`). |
| D8 | Plazo «1 año», «un mes» o números en letras | No se reconocen (el patrón de §5.3 pide dígitos y `años`/`meses`). Queda como limitación conocida; el issue de integración puede recalibrar `extraer.ts`. |
| D9 | `estado`, avisos, derivación a Triage (parte de CA-9, CA-10) | Fuera de este issue: requieren `intake.ts`. Acá se verifica solo `faltantes`. |
| D10 | Los valores de `STOPWORDS`, `SEÑALES`, `ETIQUETAS` y `CAMPOS_MINIMOS` son definitivos | Son constantes de este issue (ticket). El issue de integración puede recalibrarlas después del merge; no se agregan valores propios. |

## 10. Fuera de alcance

Lectores, asociación por hilo/ID, duplicados, orquestación, evaluación, CLI y la bandeja de demo (otros issues del Intake). Cambios a `src/tipos.ts`: si hicieran falta, se para y se consulta.

## 11. Preguntas abiertas

Ninguna. Los campos mínimos son un supuesto de producto ya decidido (Q2) que se valida con Legales fuera de este issue.
