---
task: issue-5-asociacion-orquestacion
type: spec-tecnica
repo: legales-pedidos
fuentes: 03-design-discussion-asociacion.md (RDQ1, D1–D17), 04-spec-funcional-asociacion.md, ../intake-recepcion/05-spec-tecnica-intake.md §1, §2.4, §4, §5.6–§5.8, §6
---

# Spec técnica: asociación y orquestación (issue 5)

Es un **delta** sobre [05-spec-tecnica-intake](../intake-recepcion/05-spec-tecnica-intake.md) («05 previa»). Lo que no aparece acá rige tal como está en §5.6–§5.8 de ese archivo. Lo que sí aparece prevalece sobre la 05 previa. Las rutas son relativas a `intake/`.

## 1. Forma de los datos

**Límite externo, ya decidido (05 previa §1, Forma A):** `procesarBandeja(mensajes: readonly MensajeEntrante[]): ResultadoIntake`. El estado de la corrida es local a la función y las salidas son arrays.

**Límite interno `intake → asociar → similitud`.** Se evaluaron dos formas:

- **A (elegida).** `asociar(m, vistas: readonly VistaPedido[]): Asociacion` y `confianzaDuplicado(c: Candidato, p: VistaPedido): number`. `intake.ts` arma una vista de solo lectura por pedido y es el único que escribe.
- **B.** `asociar(m, pedidos: Pedido[], mensajesPorId: Map<string, MensajeEntrante>)`. `asociar` tendría que conocer el índice interno del orquestador y recibiría `Pedido` mutables.

**Motivo:** A deja un solo dueño del estado (`intake.ts`), `asociar` y `similitud` no pueden escribir (`readonly`, `ReadonlySet`) y quien llama sabe menos. Además, los tipos `VistaPedido` y `Asociacion` ya existen en `tipos.ts:69-76`. Rearmar las vistas por mensaje es O(n²) en el peor caso, irrelevante para unos 20 mensajes.

**`tipos.ts` no cambia (D1).** RDQ1 solo cambia una condición: `MotivoFusion` ya incluye `'hilo'` y `DetalleEvento` ya admite `solicitante`, `motivo` y `confianza` para `solicitante_agregado`.

## 2. Interfaces

```ts
// src/similitud.ts — sin cambios de firma respecto de §5.6
import type { MensajeEntrante, TipoPedido, VistaPedido } from './tipos.ts';
export const PESO_TEXTO = 0.5;
export const PESO_CONTRAPARTE = 0.3;
export const PESO_ADJUNTO = 0.2;
export const UMBRAL_FUSION = 0.5;
export const UMBRAL_REVISION = 0.35;
export const VENTANA_HORAS = 72;
export interface Candidato {
  recibidoEn: string; tipo: TipoPedido; contraparte?: string;
  palabras: ReadonlySet<string>; hashes: ReadonlySet<string>;
}
export function jaccard(a: ReadonlySet<string>, b: ReadonlySet<string>): number;
export function candidatoDe(m: MensajeEntrante): Candidato;
export function confianzaDuplicado(c: Candidato, p: VistaPedido): number;

// src/asociar.ts — sin cambios de firma respecto de §5.7
import type { Asociacion, MensajeEntrante, VistaPedido } from './tipos.ts';
export const PATRON_ID: RegExp;   // /\bP-\d{4}\b/gi
export function asociar(m: MensajeEntrante, pedidos: readonly VistaPedido[]): Asociacion;

// src/intake.ts — sin cambios de firma respecto de §5.8
import type { MensajeEntrante, ResultadoIntake } from './tipos.ts';
export function formatearId(n: number): string;   // 1 → 'P-0001'
export function procesarBandeja(mensajes: readonly MensajeEntrante[]): ResultadoIntake;
```

Ningún otro export. Las funciones auxiliares de `intake.ts` (`crearPedido`, `aplicarExistente`, `emitir`, `avisar`, `derivar`, `vistaDe`) son privadas del módulo y reciben el objeto `estado` local.

## 3. `similitud.ts`: algoritmo (§5.6 con precisiones)

- `jaccard`: si `a.size === 0 && b.size === 0` devuelve 0. Si no, devuelve `|a∩b| / |a∪b|`.
- `candidatoDe(m)`: `t = textoDe(m)`. Devuelve `{ recibidoEn: m.recibidoEn, tipo: clasificar(t), contraparte: extraerCampos(t).contraparte, palabras: palabras(t), hashes: new Set(m.adjuntos.map(a => a.sha256)) }`. Si no hay contraparte, la clave se omite: no se escribe `contraparte: undefined`, porque con `exactOptionalPropertyTypes` apagado compila igual, pero así se evitan claves vacías.
- `confianzaDuplicado(c, p)`, pasos 1 a 7 de §5.6 sin cambios, con estas precisiones:
  - Ventana (D11): `Math.abs(Date.parse(c.recibidoEn) - Date.parse(x.recibidoEn)) <= VENTANA_HORAS * 3_600_000` para algún `x` de `p.mensajes`. Es inclusiva.
  - El tipo `desconocido` en cualquiera de los dos lados no veta.
  - Sin mensajes en `p` (no debería pasar), devuelve 0.
  - Redondeo: `Math.round(v * 1000) / 1000`.

## 4. `asociar.ts`: algoritmo (DELTA de §5.7 por RDQ1)

```ts
export function asociar(m, pedidos) {
  // 1. Hilo (CAMBIA: ya no exige que m.remitente sea solicitante; CA-14a, D16)
  for (const p of pedidos)
    if (p.mensajes.some(x => m.hiloOrigen.includes(x.idOrigen)))
      return { clase: 'existente', pedidoId: p.id, motivo: 'hilo', confianza: 1 };
  // 2. ID en asunto o texto (SIN CAMBIOS: exige solicitante; CA-13, CA-14b)
  for (const texto of [m.asunto ?? '', m.cuerpo])
    for (const [id] of texto.toUpperCase().matchAll(PATRON_ID)) {
      const p = pedidos.find(q => q.id === id);
      if (p && p.solicitantes.includes(m.remitente))
        return { clase: 'existente', pedidoId: p.id, motivo: 'id_en_asunto', confianza: 1 };
    }
  // 3. Duplicado (SIN CAMBIOS)
  const c = candidatoDe(m);
  let mejor: VistaPedido | undefined; let conf = 0;
  for (const p of pedidos) { const v = confianzaDuplicado(c, p); if (v > conf) { conf = v; mejor = p; } }
  if (mejor && conf >= UMBRAL_FUSION) return { clase: 'existente', pedidoId: mejor.id, motivo: 'duplicado', confianza: conf };
  if (mejor && conf >= UMBRAL_REVISION) return { clase: 'nuevo', posibleDuplicado: { candidato: mejor.id, confianza: conf } };
  return { clase: 'nuevo' };
}
```

- `pedidos` llega en orden de creación. El empate se resuelve con `>` estricto, así que gana el pedido creado antes (D11).
- `PATRON_ID` tiene `g`. Se usa solo con `matchAll`, nunca con `.test()` ni `.exec()` en bucle (D10). `matchAll` clona la regex, así que `lastIndex` no queda sucio.
- Los IDs inexistentes o de pedidos ajenos se ignoran y se sigue con la próxima coincidencia y, al final, con el paso 3.

## 5. `intake.ts`: algoritmo (DELTA de §5.8)

Estado local, con un solo dueño:

```ts
const estado = {
  pedidos: [] as Pedido[],
  mensajesPorId: new Map<string, MensajeEntrante>(),
  siguiente: 1,
  derivados: new Set<string>(),
  fusiones: [] as Fusion[], posiblesDuplicados: [] as PosibleDuplicado[],
  derivaciones: [] as Derivacion[], avisos: [] as Aviso[], eventos: [] as EventoAuditoria[],
};
```

Flujo por corrida:

1. **Orden (D3).** `[...mensajes].sort((a, b) => a.recibidoEn < b.recibidoEn ? -1 : a.recibidoEn > b.recibidoEn ? 1 : a.idOrigen < b.idOrigen ? -1 : a.idOrigen > b.idOrigen ? 1 : 0)`. No se usa `localeCompare` y no se modifica la entrada.
2. **Repetidos.** Si `mensajesPorId.has(m.idOrigen)`, se hace `continue` sin eventos. Si no, se guarda.
3. **Vistas.** `vistaDe(p)` devuelve `{ id, tipo, solicitantes, mensajes: p.mensajes.map(id => mensajesPorId.get(id)).filter(x => x !== undefined), hashes: new Set(p.adjuntos.map(a => a.sha256)) }` y agrega `contraparte` solo si `p.campos.contraparte` existe. Hay que usar guardas por `noUncheckedIndexedAccess`.
4. `a = asociar(m, estado.pedidos.map(vistaDe))`.

**Pedido nuevo:** igual que §5.8, con estas precisiones:
- `solicitantes = [m.remitente]` (D5).
- Adjuntos deduplicados por `sha256`, también dentro del mismo mensaje, quedándose con el primero (D6). `camposFaltantes(tipo, campos, pedido.adjuntos.length)`.
- Orden de eventos: `pedido_creado`, después `posible_duplicado` si corresponde, después `pedido_incompleto` con sus avisos o `derivado_a_triage`.

**Pedido existente:** pasos 1 a 6 de §5.8, con estos cambios:
- **Paso 2 (CAMBIA por RDQ1):** «si `!pedido.solicitantes.includes(m.remitente)`: `push` al final y `solicitante_agregado` con `{ solicitante: m.remitente, motivo: a.motivo, confianza: a.confianza }`». Antes la condición era `motivo === 'duplicado' && …`. Ahora vale para `hilo` (confianza 1) y para `duplicado`. Con `id_en_asunto` no pasa nunca, porque `asociar` ya exige ser solicitante. El evento va inmediatamente después de `mensaje_asociado`.
- Paso 3 (D7): reclasifica solo si `tipo === 'desconocido'`, con `clasificar(textos.join('\n'))`, donde `textos` son los `textoDe` de los mensajes de `pedido.mensajes` resueltos con `mensajesPorId` (con guarda, sin `!`), en orden de llegada y después de agregar `m`. Si sale un tipo conocido, `completados` incluye `tipo` porque estaba en `antes`, y además los campos mínimos del tipo nuevo que faltaban con los datos previos a `m` y que `m` completa (p. ej. `['tipo', 'proposito']`, test 6 de T10). Para decidir si se emite `pedido_incompleto` se compara con el `antes` original.
- Paso 4: los campos se extraen solo de `textoDe(m)`. Solo se agregan las claves que no existen en `pedido.campos`.
- Paso 6 (D8): un pedido `recibido` no vuelve a `incompleto`. En la práctica no puede pasar, porque los faltantes de un tipo conocido nunca crecen. `derivados` evita una segunda derivación.
- La comparación de «la lista cambió» es por igualdad ordenada de los arrays de faltantes (`antes.join() !== despues.join()`).

**Avisos (D12, D13, D17).** Hay un `Aviso` por solicitante, en el orden de `solicitantes`, y solo cuando se emite `pedido_incompleto`. Su canal es el del último mensaje de ese solicitante en el pedido, buscando de atrás hacia adelante en `mensajes` con `mensajesPorId`. Si no hay ninguno, se usa `m.canal`. Texto: el literal de §5.8.

**Eventos (D9).** Cada `detalle` es un literal con exactamente las claves de la tabla de CA-21 de la [spec funcional](04-spec-funcional-asociacion.md). Sin spread y sin claves con valor `undefined`. `en = m.recibidoEn` y `actor: 'intake'`.

**Resultado.** Se devuelven `{ pedidos, fusiones, posiblesDuplicados, derivaciones, avisos, eventos }` con los arrays del estado. Después de devolverlos, la corrida no los toca más.

## 6. Seguridad y privacidad (DELTA de §6)

- **Acceso por hilo (CAMBIA, RDQ1):** quien responde en un hilo de un pedido se asocia y se suma como solicitante. Queda trazado en `solicitante_agregado` con motivo `hilo`. El acceso al contenido lo decide la API de permisos, que está fuera del Intake. **Riesgo aceptado por el dueño:** `In-Reply-To`/`References` los escribe el cliente de correo, y alguien que conoce un `Message-ID` puede falsificarlos. En chat, el `hilo` lo pone la plataforma. Lo mitigan la traza y el chequeo individual de permisos.
- **Acceso por ID (sin cambios):** solo para quien ya es solicitante (CA-14b). Un ID ajeno no da acceso. Solo el paso de duplicado, con confianza `>= UMBRAL_FUSION`, puede sumar al remitente (Q4).
- **Sin contenido en salidas:** `detalle` con claves cerradas (tipo `DetalleEvento` + test de claves). Los avisos llevan solo ID, destinatario, canal, nombres de campos y el texto fijo. Los adjuntos solo tienen metadatos y hash.
- **Regex:** `PATRON_ID` no tiene cuantificadores anidados. `test/regex-seguras.test.ts` no se toca: su lista `MODULOS` no incluye los módulos nuevos, y agregarlos es opcional en T13.
- Sin red ni reloj. Datos de test solo con `@empresa.test`.

## 7. Migraciones

No aplica: no hay persistencia ni datos guardados. El rollback consiste en borrar los tres módulos nuevos. Ningún módulo existente depende de ellos, salvo `package.json` `start`, que apunta a `cli.ts` de T12 y no existe todavía.

## 8. Archivos

| Archivo | Acción | Tarea |
|---|---|---|
| `intake/src/similitud.ts` | crear | T8 |
| `intake/test/similitud.test.ts` | crear | T8 |
| `intake/src/asociar.ts` | crear | T9 |
| `intake/test/asociar.test.ts` | crear | T9 |
| `intake/src/intake.ts` | crear | T10 |
| `intake/test/intake.test.ts` | crear | T10 |
| `intake/test/intake.e2e.test.ts` | crear | T10-E2E (tester) |

No se tocan: `src/tipos.ts`, `src/normalizar.ts`, `src/clasificar.ts`, `src/extraer.ts`, `src/validar.ts`, `src/evaluar.ts`, `src/bandeja.ts`, `src/lectores/*`, `test/ayudas.ts`, `test/regex-seguras.test.ts`, `package.json`, `.github/workflows/`.

## 9. Restricciones de sintaxis (05 previa §2.4)

- Sin `enum`, sin *parameter properties* y sin `namespace` con valores. Se usan uniones de strings y `as const`.
- Imports relativos con `.ts`. Los tipos van con `import type`, que exige `verbatimModuleSyntax`.
- `noUncheckedIndexedAccess`: `arr[0]` y `map.get()` son `T | undefined` y necesitan una guarda.
- Sin dependencias nuevas. Tests con `node:test` (`test(...)` plano) y `node:assert/strict`, con nombres en español. Los E2E llevan el prefijo `CA-n:`.
- En los tests de `intake`, cada mensaje lleva `recibidoEn` explícito y creciente (D4), porque `mensaje()` repite la fecha y el contador de `idOrigen` no ordena bien de `msg-9` a `msg-10`.

## 10. Criterios de aceptación → tests

Unitarios en `test/similitud.test.ts` (S), `test/asociar.test.ts` (A) e `test/intake.test.ts` (I). El E2E de módulo va en `test/intake.e2e.test.ts` (E): recorre `procesarBandeja` sobre los 19 mensajes de la demo armados en memoria con `mensaje()` (`@empresa.test`) y después corre `evaluar` contra un `Esperado` inline.

| CA | Unitario | E2E / integración |
|---|---|---|
| CA-7 | I «mensaje nuevo crea P-0001 con solicitante, adjuntos sin repetir y pedido_creado»; I «mensajes desordenados → IDs cronológicos»; I «idOrigen repetido se ignora sin eventos»; I «entrada vacía → resultado vacío» | E «CA-7: 12 pedidos P-0001..P-0012 en el orden de la tabla y dos corridas dan el mismo JSON» |
| CA-9 | I «desconocido queda incompleto con faltante tipo y aviso» | E «CA-9: P-0006 y P-0012 ingresan con [tipo]» |
| CA-11 | I «incompleto emite pedido_incompleto y aviso solo con ID, destinatario, canal, faltantes y texto fijo» | E «CA-11: 6 pedidos con faltantes al ingresar y avisos sin contenido» |
| CA-12 | A «In-Reply-To / References / hilo de chat → hilo»; I «respuesta en hilo completa, datos_completados y deriva» | E «CA-12: m05, c06 y m10 se asocian por hilo» |
| CA-13 | A «ID en asunto o cuerpo → id_en_asunto»; A «P-9999 se ignora y sigue a duplicado»; A «minúsculas p-0001 también» | E «CA-13: m06 se asocia a P-0005 por ID» |
| CA-14a | A «hilo de un no solicitante → existente hilo 1»; A «hilo gana sobre ID y duplicado»; A «hilo en dos pedidos → el creado antes»; I «hilo de un no solicitante lo suma y emite solicitante_agregado (hilo, 1), sin pedido nuevo» | E «CA-14a: Ana responde en el hilo de m01 → P-0001 con [laura, ana]» (corrida aparte) |
| CA-14b | A «ID de un no solicitante no asocia y sigue a duplicado»; I «ID de un no solicitante sin parecido → pedido nuevo, no lo suma»; I «ID de un no solicitante con duplicado alto → fusiona por duplicado y lo suma» | E «CA-14b: m12 crea P-0012 y P-0001 conserva [laura]» |
| CA-15 | I «no pisa campos»; I «aviso solo si cambian faltantes (también para quien se suma)»; I «reclasifica desconocido; tipo conocido no cambia» | E «CA-15: P-0006 pasa a nda» |
| CA-16 | S «correo + chat ≥ UMBRAL_FUSION»; S «mismo PDF + misma contraparte ≥ UMBRAL_FUSION»; A «duplicado sobre umbral → existente»; I «duplicado del mismo solicitante no crea pedido ni suma» | E «CA-16: c01 → P-0001 y c03 → P-0003 por duplicado» |
| CA-17 | S «entre solicitantes ≥ UMBRAL_FUSION»; I «duplicado de otro solicitante lo suma al final con solicitante_agregado» | E «CA-17: P-0002 con [martin, sofia]» |
| CA-18 | S «misma contraparte, otro propósito en zona gris»; A «zona gris → nuevo con posibleDuplicado»; A «empate → el creado antes»; I «zona gris crea pedido y posible_duplicado» | E «CA-18: m07 → P-0007 con posible duplicado de P-0001» |
| CA-19 | S «otra contraparte / otro tipo / fuera de ventana → 0»; S «72 h exactas cuentan»; S «desconocido no veta»; S «jaccard 1, 0 y vacíos» | E «CA-19: m08, c07 y m11 crean pedidos sin fusión» |
| CA-20 | I «completo deriva una sola vez aunque se fusionen más mensajes» | E «CA-20: 10 derivaciones, una por pedido» |
| CA-21 | I «eventos con actor intake, en del mensaje y claves exactas por acción» | E «CA-21: todas las claves de detalle ⊆ DetalleEvento, sin undefined, y JSON de eventos y avisos sin asuntos, cuerpos ni valores de campos» |

Verificación: `cd intake && npm run typecheck && npm test`.
