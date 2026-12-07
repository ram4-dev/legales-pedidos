---
task: issue-32-api-permisos-servicio
type: spec-tecnica
precedencia: 03-design-discussion-api-permisos-servicio.md > 02-research-api-permisos-servicio.md > ticket.md
---

# Spec técnica · API de permisos como servicio propio que lee app por HTTP

Implementa `04-spec-funcional-api-permisos-servicio.md`. Las decisiones D1 a D23 y las respuestas Q1 a Q3 están en `03-design-discussion-api-permisos-servicio.md`. Acá van los archivos, las firmas exactas, los textos fijos, el app falso y la tabla CA → test.

## 1. Forma de los datos (resumen del 03, §1)

El cambio cruza dos límites de proceso: permisos → app (ficha y detalle) y app → permisos (hechos).

- **Forma A (descartada): el contrato solo trae tipos y constantes; cada servicio arma su HTTP.** `api-permisos/src/app-http.ts` tiene su `fetch` y su validación de ficha y detalle, y `api-permisos/src/cliente-hechos.ts` es el cliente de hechos. Para usarlo, app importa `../../api-permisos/src/cliente-hechos.ts`: un ciclo `app → api-permisos → app/contrato`. La política de la llamada (header, tiempo, redirecciones) y la validación quedan en dos clientes.
- **Forma B (elegida): el contrato es dueño del formato en el cable; cada servicio, de su lado del secreto.** `servicios.ts` tiene rutas, header, tipos de respuesta, parsers `unknown → T | undefined`, `llamarInterno` y `fuenteHechosHttp`. `api-permisos` envuelve eso en `lecturasHttp` (aviso + excepción), verifica el secreto en `http.ts` con `node:crypto` y lee el entorno en `entorno.ts`.

Con Q3 (firma HMAC por pedido) se esbozaron dos formas más para la firma (03 §1b):

- **Forma 1 (descartada): el contrato firma; cada receptor verifica con `node:crypto`.** El contrato exporta `firmarPedido` y `leerFirma`; `http.ts` de permisos y, en su issue, app recalculan con `createHmac`, chequean la ventana y comparan con `timingSafeEqual`. El formato, el texto firmado y la ventana tienen tres dueños, y nada avisa si dejan de coincidir.
- **Forma 2 (elegida): el contrato firma y verifica con el global `crypto.subtle`.** Exporta `CABECERA_FIRMA`, `VENTANA_FIRMA_S`, `firmarPedido` y `verificarFirma → 'valida' | 'invalida'`; formato, texto y ventana son privados. `llamarInterno` firma por dentro, así que `DestinoInterno`, `lecturasHttp`, `fuenteHechosHttp`, `main.ts` y `Dependencias.interno` no cambian de forma. El receptor solo sabe el nombre del header y que tiene que ver `'valida'`. `subtle.verify` compara con `CRYPTO_memcmp` desde Node v24.15.0 (03 D22).

Se elige B porque cada estado tiene un dueño: el formato del cable es del contrato (un parser por forma, usado por el app real, por el app falso y por permisos), los hechos son de `RegistroAccesos` (el endpoint solo serializa), la regla de la firma (firmar y verificar) es del contrato y la decisión de responder 404 es de quien recibe, y los bytes de la respuesta siguen siendo de `http.ts`. Quien llama sabe menos: app llama `fuenteHechosHttp({ url, secreto })` y recibe una `FuenteHechos<HechoPermisos>`; permisos llama `lecturasHttp({ url, secreto })` y recibe `{ lectura, contenido }` para `Dependencias`. Nadie arma URLs, pone headers, elige el tiempo ni valida JSON por su cuenta. Las dependencias siguen siendo `api-permisos → app/contrato` y `front → api-permisos`, sin ciclos.

## 2. Restricciones de código

- TS 7.0.2 con el `tsconfig` de `app/` (igual en `api-permisos/`): `strict`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `noUncheckedIndexedAccess`, `allowImportingTsExtensions`. Sin `enum`, `namespace`, parameter properties ni decorators. Imports con `.ts`; los de solo tipos con `import type`.
- **Contrato** (`app/src/contrato/servicios.ts`): importa solo `./hechos.ts`, `./permisos.ts`, `./vocabulario.ts` y `./documentos.ts` (CA-C4). No importa `node:*`: usa los globales `fetch`, `AbortSignal`, `JSON` y, desde Q3, `crypto.subtle`, `TextEncoder` y `Date`. No contiene `any`, `TODO`, `enum`, `namespace` ni la palabra `boolean`, tampoco en comentarios (CA-C5): los parsers devuelven `T | undefined`, sin predicados de tipo. La pertenencia a listas se valida con `.find((e) => e === v)`, que devuelve el valor ya tipado, y el único cast permitido es `x as Record<string, unknown>` después de `typeof x === 'object' && x !== null && !Array.isArray(x)`.
- **`api-permisos/src/`**: importa solo `node:*`, `./<x>.ts` y `../../app/src/contrato/index.ts` (CA-P21). Sin `any`, `TODO`, `enum` ni `namespace`. Sin `dependencies` en `package.json` (CA-P1): `fetch`, `AbortSignal` y `crypto.subtle` son nativos. Desde Q3, `src/` no importa `node:crypto` (la verificación es del contrato).
- Respuestas, fichas, detalles y hechos se arman clave por clave, nunca con spread de lo que llegó por el cable.
- Datos de test: solo los ficticios del contrato, cadenas trampa sin dominio real y correos `@empresa.test`. Todo escucha en `127.0.0.1`.
- No se tocan `front/`, `README.md` raíz, `docs/issue-workflow.md`, `app/package.json` ni `app/README.md`. De `app/` solo cambian `src/contrato/servicios.ts` (nuevo), `src/contrato/index.ts` (una línea) y `test/contrato/servicios.test.ts` (nuevo).
- Node local v24.23.0; los paquetes piden `>=26`. `fetch`, `AbortSignal.timeout` y `crypto.subtle` (HMAC) son estables en las dos. `subtle.verify` de HMAC compara en tiempo constante desde v24.15.0 y en toda la 26 (03 D22); CA-H19 lo fija con un test.

## 3. Archivos

### Nuevos

| Archivo | Contenido |
|---|---|
| `app/src/contrato/servicios.ts` | §4.1 |
| `app/test/contrato/servicios.test.ts` | CA-H1 a CA-H8 y parte de CA-H20 (§9) |
| `api-permisos/src/app-http.ts` | §4.2 |
| `api-permisos/src/entorno.ts` | §4.5 |
| `api-permisos/test/app-falso.ts` | App falso (§5), sin sufijo `.test` |
| `api-permisos/test/app-http.test.ts` | CA-H9, CA-H10 |
| `api-permisos/test/app-http.e2e.test.ts` | CA-H11, CA-H12, CA-H13 |
| `api-permisos/test/entorno.test.ts` | CA-H14, CA-H15 |
| `api-permisos/test/interno.e2e.test.ts` | CA-H17, CA-H18, CA-H19, CA-H21 |
| `api-permisos/test/servicio.e2e.test.ts` | CA-H20, CA-H22 |

### Modificados

| Archivo | Cambio |
|---|---|
| `app/src/contrato/index.ts` | Agrega al final `export * from './servicios.ts';` (lo exige `CA-C4`) |
| `api-permisos/src/consulta.ts` | `Dependencias` suma el campo opcional `interno` (§4.3). Nada más |
| `api-permisos/src/http.ts` | Endpoint de hechos (§4.4; con Q3 verifica con `verificarFirma` y ya no tiene `secretoValido`) |
| `api-permisos/src/main.ts` | Reescrito sobre `leerEntorno` y `lecturasHttp` (§4.6) |
| `api-permisos/test/http.e2e.test.ts` | Se borra el test `CA-P4: npm start levanta el servidor con datos ficticios, imprime la URL y responde la Prueba A` y se agrega el de CA-H16 (§9). El de `PUERTO inválido` no cambia |
| `api-permisos/test/paquete.test.ts` | Suma los tests de fuente de CA-H19 y CA-H24 |
| `api-permisos/test/docs.test.ts` | Suma el test de CA-H23. `CA-P2` y `CA-P3` no cambian |
| `api-permisos/README.md` | §7 |

### Cambiados por Q3 (grupo C de 06)

| Archivo | Cambio |
|---|---|
| `app/src/contrato/servicios.ts` | Firma: `CABECERA_FIRMA`, `VENTANA_FIRMA_S`, `VerificacionFirma`, `firmarPedido`, `verificarFirma` (§4.1b); `llamarInterno` firma en vez de mandar el secreto; se borra `CABECERA_SECRETO` |
| `app/test/contrato/servicios.test.ts` | CA-H1, CA-H6, CA-H8 y CA-H20 ajustados; nuevos CA-H19 (contrato), CA-H25, CA-H26, CA-H27 y CA-H28 (contrato) |
| `api-permisos/src/http.ts` | El endpoint de hechos usa `verificarFirma`; se borran `secretoValido` y el import de `node:crypto` (§4.4) |
| `api-permisos/src/entorno.ts` | Solo el comentario de la regla ASCII del secreto (§4.5); el código no cambia |
| `api-permisos/test/app-falso.ts` | Verifica con `verificarFirma`; `Recibida` cambia (§5) |
| `api-permisos/test/interno.e2e.test.ts` | CA-H17, CA-H18 y CA-H21 con firmas; se borra el test de `secretoValido` (CA-H19 pasa a `paquete.test.ts` y al contrato) |
| `api-permisos/test/app-http.test.ts` | CA-H9: la firma valida y el secreto no viaja |
| `api-permisos/test/servicio.e2e.test.ts` | CA-H20, CA-H22 y CA-H28 (E2E) con firmas |
| `api-permisos/test/paquete.test.ts` | CA-H19 (fuente) reescrito; CA-H28 (fuente) nuevo |
| `api-permisos/test/docs.test.ts` | CA-H23 ajustado |
| `api-permisos/README.md` | §7 |

`app-http.e2e.test.ts` y `http.e2e.test.ts` no cambian: su caso «secreto incorrecto» firma con otro secreto, y el app falso nuevo responde 404 igual.

`api-permisos/src/lectura-memoria.ts` y `api-permisos/test/ayudas.ts` no cambian (los siguen usando los tests y el front; `CA-P21` pide al menos 5 archivos en `src/`, ahora hay 7).

## 4. Código

### 4.1 `app/src/contrato/servicios.ts`

```ts
import { numeroDeCursor } from './hechos.ts';
import type { Cursor, FuenteHechos, HechoPermisos, LecturaHechos } from './hechos.ts';
import type { AdjuntoVisible, CampoContenido, ContenidoPedido, DetallePedido, FichaEstado } from './permisos.ts';
import { ESTADOS_PEDIDO, NOMBRES_CAMPO } from './vocabulario.ts';
import { linkInterno } from './documentos.ts';
import type { VersionDocumento } from './documentos.ts';

export const CABECERA_FIRMA = 'x-firma-servicio';       // en minúsculas, como lo da node:http (Q3; reemplaza a CABECERA_SECRETO)
export const VENTANA_FIRMA_S = 60;                       // segundos aceptados hacia atrás y hacia adelante
export const ENTORNO_SECRETO = 'SECRETO_SERVICIOS';     // mismo nombre de variable en los dos servicios
export const TIEMPO_MAXIMO_MS = 2000;                   // por llamada, cuerpo incluido
export const rutaFicha = (id: string): string => `/interno/pedidos/${encodeURIComponent(id)}/ficha`;
export const rutaDetalle = (id: string): string => `/interno/pedidos/${encodeURIComponent(id)}/detalle`;
export const RUTA_HECHOS = '/interno/permisos/hechos';
export const rutaHechos = (desde: Cursor | null): string => (desde === null ? RUTA_HECHOS : `${RUTA_HECHOS}?desde=${encodeURIComponent(desde)}`);

// Respuestas 200 de app. Todo status distinto de 200 es una falla (rechazado), nunca «no existe».
export type RespuestaFicha = { readonly clase: 'ok'; readonly ficha: FichaEstado } | { readonly clase: 'no_existe' };
export type RespuestaDetalle = { readonly clase: 'ok'; readonly detalle: DetallePedido } | { readonly clase: 'no_existe' };

export function respuestaFicha(x: unknown, pedidoId: string): RespuestaFicha | undefined;
export function respuestaDetalle(x: unknown, pedidoId: string): RespuestaDetalle | undefined;
export function lecturaHechosPermisos(x: unknown): LecturaHechos<HechoPermisos> | undefined;

export const FALLAS_INTERNAS = ['sin_respuesta', 'tiempo_agotado', 'rechazado', 'fuera_de_contrato'] as const;
export type FallaInterna = (typeof FALLAS_INTERNAS)[number];
export type Llamada = { readonly clase: 'ok'; readonly cuerpo: unknown } | { readonly clase: 'falla'; readonly falla: FallaInterna };
export interface DestinoInterno { readonly url: string; readonly secreto: string; readonly tiempoMs?: number }   // url = origen; una barra final es tolerada (la ruta se resuelve con new URL), un path base no

export function llamarInterno(d: DestinoInterno, ruta: string): Promise<Llamada>;
export function fuenteHechosHttp(d: DestinoInterno): FuenteHechos<HechoPermisos>;

export type VerificacionFirma = 'valida' | 'invalida';
export function firmarPedido(secreto: string, metodo: string, ruta: string, t?: number): Promise<string>;
export function verificarFirma(valor: unknown, secreto: string, metodo: string, ruta: string, ahora?: number): Promise<VerificacionFirma>;
```

Si algún import de tipo queda sin uso (por ejemplo `ContenidoPedido`, `AdjuntoVisible` o `VersionDocumento`, útiles para anotar los objetos armados), se quita: el typecheck no lo exige, pero no se dejan imports muertos.

**Parsers (D12).** Helpers privados del módulo: `objeto(x): Record<string, unknown> | undefined`, `texto(v): string | undefined`, `entero(v, min): number | undefined` (`typeof v === 'number' && Number.isSafeInteger(v) && v >= min`), `textos(v): readonly string[] | undefined`. Cada parser arma un objeto nuevo clave por clave y devuelve `undefined` en cuanto una pieza falla. Las claves que sobran se descartan, salvo en los hechos (exactamente seis).

- `respuestaFicha(x, pedidoId)`: `o = objeto(x)`. `o.clase === 'no_existe'` → `{ clase: 'no_existe' }`. `o.clase === 'ok'` → `f = objeto(o.ficha)` y:
  - `id`: `f.id === pedidoId`;
  - `estado`: `ESTADOS_PEDIDO.find((e) => e === f.estado)`;
  - `responsable`: `f.responsable === null ? null : texto(f.responsable)` (distinguir `undefined` de `null`);
  - `falta`: lista, y cada uno `NOMBRES_CAMPO.find((n) => n === v)`;
  - `solicitantes`: `textos(f.solicitantes)`.
  Resultado: `{ clase: 'ok', ficha: { id, estado, responsable, falta, solicitantes } }`. Otra `clase` → `undefined`.
- `respuestaDetalle(x, pedidoId)`: mismo sobre, con `d = objeto(o.detalle)`:
  - `c = objeto(d.contenido)`; `campos = objeto(c.campos)`; para cada `k` de `CAMPOS: readonly CampoContenido[] = ['contraparte', 'proposito', 'objeto_servicio', 'plazo']`: si `campos[k] === undefined` se omite; si es texto se copia; si no, `undefined` (todo). Claves de `campos` fuera de esa lista se descartan.
  - `versiones`: lista; cada `v = objeto(…)` con `v.pedidoId === pedidoId`, `version = entero(v.version, 1)`, `bytes = entero(v.bytes, 0)`, `sha256`, `subidoPor`, `en` texto, y `v.link === linkInterno(pedidoId, version)`; el `link` del resultado es `linkInterno(pedidoId, version)` (sin cast). Esto precisa D12 («empieza con `interno:documentos/`») al único link que el contrato sabe construir.
  - `adjuntos`: lista; cada uno con `nombre` y `tipoMime` texto y `bytes = entero(…, 0)`.
  Resultado: `{ clase: 'ok', detalle: { contenido: { campos, versiones }, adjuntos } }`.
- `lecturaHechosPermisos(x)`: `o.clase === 'cursor_invalido'` → `{ clase: 'cursor_invalido' }`. `o.clase === 'ok'` → `o.cursor` es `null` o texto; `o.hechos` es lista; cada hecho `h = objeto(…)` con `Object.keys(h).length === 6`, `typeof h.id === 'string' && numeroDeCursor('permisos', h.id) !== undefined`, `h.origen === 'permisos'`, `en` texto con `!Number.isNaN(Date.parse(en))`, `pedidoId` texto, `usuario` `null` o texto, `accion` `'acceso_permitido'` o `'acceso_denegado'` (con `.find` sobre una tupla local `as const`). Resultado: `{ clase: 'ok', hechos, cursor }` con cada hecho armado clave por clave.

**`llamarInterno(d, ruta)`** (D5, D6, D19, D23). Nunca rechaza:
0. `senal = AbortSignal.timeout(d.tiempoMs ?? TIEMPO_MAXIMO_MS)`. Dentro de un `try`: `u = new URL(ruta, d.url)` (si lanza → `sin_respuesta`, como hoy). Después, en otro `try`: `firma = await firmarPedido(d.secreto, 'GET', <href de u sin fragmento, menos el origen>)` (si lanza, por ejemplo con secreto vacío → `rechazado`, sin hacer el pedido). Se firma `u.pathname + u.search`, no `ruta`, porque `new URL` normaliza `..` (CA-H27).
1. `r = await fetch(u, { method: 'GET', headers: { [CABECERA_FIRMA]: firma }, redirect: 'error', signal: senal })`. Ningún otro header lleva datos del destino; el secreto no se manda. Si rechaza: `esTiempo(e) ? 'tiempo_agotado' : 'sin_respuesta'`, donde `esTiempo(e) = typeof e === 'object' && e !== null && 'name' in e && e.name === 'TimeoutError'`. Un 3xx rechaza por `redirect: 'error'` y cae en `sin_respuesta`.
2. `r.status !== 200` → descartar el cuerpo (`try { await r.body?.cancel(); } catch { … }`, sin propagar) y devolver `rechazado`.
3. `t = await r.text()` (lo cubre la misma señal). Si rechaza: `tiempo_agotado` o `sin_respuesta`, con el mismo `esTiempo`.
4. `JSON.parse(t)` dentro de `try`: si lanza, `fuera_de_contrato`; si no, `{ clase: 'ok', cuerpo }`.

El resultado de falla lleva solo la `FallaInterna`, nunca el error, la URL, el secreto ni la firma.

### 4.1b Firma (Q3; D17 a D23), en `servicios.ts`

Privados del módulo:

```ts
const FORMATO_FIRMA = /^t=([1-9]\d{0,11}),f=([0-9a-f]{64})$/;                     // completo, sin espacios (D18)
const textoFirmado = (metodo: string, ruta: string, t: number): string => `v1\n${metodo}\n${ruta}\n${t}`;   // D19
const segundosAhora = (): number => Math.floor(Date.now() / 1000);
const claveHmac = (secreto: string, uso: 'sign' | 'verify'): Promise<CryptoKey> =>
  crypto.subtle.importKey('raw', new TextEncoder().encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, [uso]);
// hex(ArrayBuffer) -> minúsculas; bytesDeHex(64 hex) -> Uint8Array<ArrayBuffer> de 32
```

- `firmarPedido(secreto, metodo, ruta, t = segundosAhora())`: `f = hex(await crypto.subtle.sign('HMAC', await claveHmac(secreto, 'sign'), new TextEncoder().encode(textoFirmado(metodo, ruta, t))))`; devuelve `` `t=${t},f=${f}` ``. Con secreto vacío, `importKey` rechaza (`DataError`) y la promesa también.
- `verificarFirma(valor, secreto, metodo, ruta, ahora = segundosAhora())`:
  1. `typeof valor !== 'string'` → `'invalida'` (cubre `undefined` y listas). `m = FORMATO_FIRMA.exec(valor)`; si `null` → `'invalida'`. `t = Number(m[1])`.
  2. `Math.abs(ahora - t) > VENTANA_FIRMA_S` → `'invalida'`.
  3. Dentro de `try`: `(await crypto.subtle.verify('HMAC', await claveHmac(secreto, 'verify'), bytesDeHex(m[2] ?? ''), new TextEncoder().encode(textoFirmado(metodo, ruta, t)))) ? 'valida' : 'invalida'`. `catch` → `'invalida'`.
  4. Nunca compara la firma ni el secreto con `===`, `!==` ni `includes` (CA-H19).

La palabra `boolean` no aparece (CA-C5): el resultado de `verify` se usa en el ternario sin anotarlo. La clave importada no se guarda (D22: ~80 µs por verificación, sin estado nuevo).

**`fuenteHechosHttp(d)`** (D13): `{ leerDesde: async (desde) => { const l = await llamarInterno(d, rutaHechos(desde)); if (l.clase === 'falla') throw new Error(`permisos: ${l.falla}`); const v = lecturaHechosPermisos(l.cuerpo); if (v === undefined) throw new Error('permisos: fuera_de_contrato'); return v; } }`.

### 4.2 `api-permisos/src/app-http.ts`

```ts
import { llamarInterno, respuestaDetalle, respuestaFicha, rutaDetalle, rutaFicha } from '../../app/src/contrato/index.ts';
import type { DestinoInterno, FallaInterna, LecturaContenido, LecturaEstado } from '../../app/src/contrato/index.ts';
import { avisarPorDefecto } from './consulta.ts';

export const AVISOS_APP: Readonly<Record<FallaInterna, string>> = {
  sin_respuesta: 'api-permisos: app no responde',
  tiempo_agotado: 'api-permisos: app tardó de más',
  rechazado: 'api-permisos: app rechazó la consulta',
  fuera_de_contrato: 'api-permisos: respuesta de app fuera de contrato',
};
export function lecturasHttp(d: DestinoInterno & { readonly avisar?: (linea: string) => void }): { readonly lectura: LecturaEstado; readonly contenido: LecturaContenido };
```

Algoritmo de `lectura.ficha(id)` (y de `contenido.detalle(id)`, igual con `rutaDetalle` y `respuestaDetalle`):
1. `l = await llamarInterno(d, rutaFicha(id))`. Si `l.clase === 'falla'`: `avisar(AVISOS_APP[l.falla])` y `throw new Error(l.falla)`.
2. `r = respuestaFicha(l.cuerpo, id)`. Si `r === undefined`: `avisar(AVISOS_APP.fuera_de_contrato)` y `throw new Error('fuera_de_contrato')`.
3. `r.clase === 'no_existe'` → `undefined`; si no, `r.ficha` (o `r.detalle`).

Se puede factorizar en una función privada `fallar(f: FallaInterna): never` que avisa y lanza. `avisar` es `d.avisar ?? avisarPorDefecto`. El `catch` de `consulta.ts` agrega después `AVISO_LECTURA` o `AVISO_CONTENIDO` (D7); `consulta.ts` no cambia su lógica.

### 4.3 `api-permisos/src/consulta.ts`

Solo cambia `Dependencias` (y el `import type` de `FuenteHechos` y `HechoPermisos`):

```ts
export interface Dependencias {
  readonly lectura: LecturaEstado;
  readonly registro: Pick<RegistroAccesos, 'registrar'>;
  readonly contenido?: LecturaContenido;
  readonly avisar?: (linea: string) => void;
  readonly interno?: { readonly secreto: string; readonly hechos: FuenteHechos<HechoPermisos> };   // sin él, /interno/* da 404
}
```

### 4.4 `api-permisos/src/http.ts`

```ts
// Q3: se borran secretoValido y el import de node:crypto.
import { CABECERA_FIRMA, RUTA_HECHOS, verificarFirma } from '../../app/src/contrato/index.ts';
```

En `responder`, dentro del `try` existente y antes de las rutas públicas (D10, D19):

```ts
const url = req.url ?? '';
const ruta = url.split('?', 1)[0] ?? '';
if (ruta === RUTA_HECHOS) {
  const interno = deps.interno;
  // url es req.url crudo: la firma cubre la ruta con su query tal como llegó. El || corta antes de verificar.
  if (req.method !== 'GET' || interno === undefined || (await verificarFirma(req.headers[CABECERA_FIRMA], interno.secreto, 'GET', url)) !== 'valida') { noEncontrado(res); return; }
  const i = url.indexOf('?');
  const desde = i < 0 ? null : new URLSearchParams(url.slice(i + 1)).get('desde');   // sin desde: null; repetido: el primero
  const cuerpo = Buffer.from(JSON.stringify(await interno.hechos.leerDesde(desde)));
  res.writeHead(200, cabeceras(cuerpo.length));
  res.end(cuerpo);
  return;
}
```

El resto de `responder` (rutas públicas, `X-User`, `catch` con `AVISO_INESPERADO`) queda igual. Las ramas de denegación no avisan ni registran. `crearManejador` y `escuchar` mantienen la firma.

### 4.5 `api-permisos/src/entorno.ts`

```ts
import type { DestinoInterno } from '../../app/src/contrato/index.ts';

export const ERROR_PUERTO = 'api-permisos: PUERTO inválido';
export const ERROR_FALTA_URL = 'api-permisos: falta URL_APP';
export const ERROR_URL = 'api-permisos: URL_APP inválida';
export const ERROR_FALTA_SECRETO = 'api-permisos: falta SECRETO_SERVICIOS';
export const ERROR_SECRETO = 'api-permisos: SECRETO_SERVICIOS inválido';   // secreto fuera de /^[\x21-\x7e]+$/

export type Entorno =
  | { readonly clase: 'ok'; readonly puerto: number; readonly app: DestinoInterno }
  | { readonly clase: 'error'; readonly mensaje: string };
export function leerEntorno(env: Readonly<Record<string, string | undefined>>): Entorno;
```

En este orden (D8, Q1, Q2):
1. `p = env['PUERTO'] ?? '8022'`; si no cumple `/^\d{1,5}$/` o `Number(p) > 65535` → `ERROR_PUERTO` (vacío es inválido, como hoy).
2. `u = env['URL_APP']`; `undefined` o `''` → `ERROR_FALTA_URL`. `new URL(u)` dentro de `try` (si lanza → `ERROR_URL`). Rechazar con `ERROR_URL` si `username !== ''`, `password !== ''`, `pathname !== '/'`, `search !== ''`, `hash !== ''`, o si no se cumple `protocol === 'https:' || (protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(hostname))`. Guardar `url.origin`.
3. `s = env[ENTORNO_SECRETO]` (importado del contrato, vale `'SECRETO_SERVICIOS'`); `undefined` o `''` → `ERROR_FALTA_SECRETO`; si no cumple `/^[\x21-\x7e]+$/` → `ERROR_SECRETO`. Sin largo mínimo. Q3 no cambia el código; solo el comentario de esa línea pasa a: `// ASCII imprimible sin espacios: es la clave HMAC, y así app y permisos derivan la misma clave del mismo texto (Q3)`.
4. `{ clase: 'ok', puerto: Number(p), app: { url: origin, secreto: s } }`.

Ningún mensaje lleva el valor recibido.

### 4.6 `api-permisos/src/main.ts`

```ts
const e = leerEntorno(process.env);
if (e.clase === 'error') {
  process.stderr.write(`${e.mensaje}\n`);
  process.exitCode = 1;
} else {
  const registro = new RegistroAccesos();
  const { lectura, contenido } = lecturasHttp(e.app);
  try {
    const server = await escuchar({ lectura, contenido, registro, interno: { secreto: e.app.secreto, hechos: registro } }, e.puerto);
    process.stdout.write(`api-permisos escuchando en http://127.0.0.1:${(server.address() as AddressInfo).port}\n`);
  } catch {
    process.stderr.write(`api-permisos: no se pudo escuchar en el puerto ${e.puerto}\n`);
    process.exitCode = 1;
  }
}
```

No importa `FICHAS` ni `lectura-memoria.ts`. No hay chequeo de salud de app ni manejo de señales.

## 5. App falso (`api-permisos/test/app-falso.ts`)

```ts
export type ModoApp = 'normal' | 'lento' | 'cuerpo_colgado' | 'basura' | 'error500' | 'ajena' | 'trampa' | 'redirige';
// Q3: Recibida ya no tiene secreto. firma = valor de x-firma-servicio si es texto; verificacion = verificarFirma al recibir; crudos = req.rawHeaders.
export interface Recibida { readonly metodo: string; readonly ruta: string; readonly firma: string | undefined; readonly verificacion: VerificacionFirma; readonly crudos: readonly string[] }
export interface AppFalso {
  readonly url: string;                       // http://127.0.0.1:<puerto>
  readonly recibidas: Recibida[];
  modo: ModoApp;                              // vale para ficha y detalle
  modoDetalle: ModoApp | undefined;           // si está, pisa a modo solo en /detalle
  redirigirA: string | undefined;             // origen destino para modo redirige
  cerrar(): Promise<void>;                    // closeAllConnections + close
}
export function levantarAppFalso(secreto: string): Promise<AppFalso>;
export function urlCaida(): Promise<string>;  // escucha en 0, toma el puerto, cierra y devuelve http://127.0.0.1:<puerto>
export const SECRETO_TEST = 'secreto-e2e-4b9d';
```

Comportamiento por request (registra cada una en `recibidas` antes de responder):
- Ruta `^/interno/pedidos/([^/]+)/(ficha|detalle)$` (con `decodeURIComponent`) y `GET`; si no, `404 {"error":"no encontrado"}`. Antes de eso, `verificacion = await verificarFirma(req.headers[CABECERA_FIRMA], secreto, req.method ?? '', req.url ?? '')` (del contrato, Q3: el app falso verifica igual que lo hará app) y se registra la request; si no es `'valida'` → el mismo 404. El parámetro `secreto` de `levantarAppFalso` es la clave con la que verifica.
- `normal`: ficha → `{clase:'ok', ficha}` con la ficha de `Object.values(FICHAS)` de ese id o `{clase:'no_existe'}`; detalle → `{clase:'ok', detalle: DETALLE_P0004}` solo para `P-0004`, si no `{clase:'no_existe'}`. Siempre `200` y `content-type: application/json`.
- `lento`: no responde nunca (la request queda abierta hasta `cerrar`).
- `cuerpo_colgado`: `writeHead(200)` + `write('{"clase":')` y no termina.
- `basura`: `200` con `no es json`.
- `error500`: `500 {"error":"x"}`.
- `ajena`: ficha de `P-0004` para cualquier id pedido (y detalle con `pedidoId: 'P-0003'` en las versiones).
- `trampa`: como `normal`, pero agrega `contenido: TRAMPAS.contenido`, `cuerpo: TRAMPAS.cuerpo` a la ficha y al sobre, y al detalle `texto: TRAMPAS_CONTENIDO.texto` en la raíz, en `contenido`, en `campos`, en cada versión y en cada adjunto, más `cuerpo: TRAMPAS_CONTENIDO.cuerpo` (usa `TRAMPAS` y `TRAMPAS_CONTENIDO` de `ayudas.ts`).
- `redirige`: `302` con `location: ${redirigirA}${req.url}`.

`app/test/contrato/servicios.test.ts` **no** importa este archivo (app no importa nada de `api-permisos/`): arma sus propios servidores mínimos con `node:http` en el mismo archivo.

## 6. Flujo

```
usuario ─GET /pedidos/P-0004 (X-User)─> http.ts ─> consulta.ts (sin cambios)
                                                  │ lectura.ficha(id)  = lecturasHttp
                                                  │   llamarInterno(app, rutaFicha(id)) ─GET + x-firma-servicio─> app (verificarFirma)
                                                  │     200 ok ─> respuestaFicha ─> FichaEstado
                                                  │     200 no_existe ─> undefined ─> acceso_denegado ─> 404
                                                  │     falla ─> AVISOS_APP[f] + throw ─> AVISO_LECTURA, acceso_denegado ─> 404
                                                  │ registrar ─> (solo responsable) contenido.detalle(id): igual, con AVISO_CONTENIDO
                                                  v
                                               200 | 404 constante

app ─fuenteHechosHttp.leerDesde(c)─> GET /interno/permisos/hechos?desde=c + x-firma-servicio: t=<s>,f=<hex>
        http.ts: GET y ruta exacta y deps.interno y verificarFirma(header, secreto, 'GET', req.url) === 'valida' ─> 200 JSON(leerDesde(desde))
                 si no ─> 404 constante (sin hecho, sin aviso)
```

| Situación | Status | Avisos (en orden) | Hecho |
|---|---|---|---|
| app sano, rol con permiso | 200 | — | `acceso_permitido` |
| app dice `no_existe` | 404 | — | `acceso_denegado` |
| ficha: app caído / lento / rechaza / fuera de contrato | 404 | `AVISOS_APP[f]`, `api-permisos: falló la lectura de estado` | `acceso_denegado` |
| detalle (responsable): cualquier falla | 404 | `AVISOS_APP[f]`, `api-permisos: falló la lectura de contenido` | `acceso_permitido` (ya registrado) |
| hechos con firma válida | 200 | — | ninguno |
| hechos sin firma, mal formada, de otro secreto, ruta o método, vencida, otro método, sin `interno` | 404 | — | ninguno |
| app rechaza la firma (otro secreto, relojes a más de 60 s) | 404 | `api-permisos: app rechazó la consulta`, `api-permisos: falló la lectura de estado` | `acceso_denegado` |

## 7. `api-permisos/README.md`

Cambios (todas las cadenas que fija `CA-P3` se conservan):
1. En «Comandos», la línea de `npm start` pasa a: `` - `npm start`: escucha en `http://127.0.0.1:8022` (otro puerto con la variable `PUERTO`) y lee las fichas y el detalle de los pedidos del servicio app por HTTP. Necesita `URL_APP` y `SECRETO_SERVICIOS` (ver «Levantarla con app»). ``
2. Nueva sección `## Levantarla con app`, después de «Comandos», con:
   - el bloque `URL_APP=http://127.0.0.1:8023 SECRETO_SERVICIOS=<secreto> npm start`;
   - `URL_APP`: origen de app, sin path, query, fragmento ni credenciales; `http://` solo hacia `127.0.0.1`, `[::1]` o `localhost`; `https://` hacia cualquier host;
   - `SECRETO_SERVICIOS`: el mismo valor en app y en la API. **Q3:** el secreto nunca viaja: cada pedido interno lleva el header `x-firma-servicio: t=<unix s>,f=<hex>`, donde `f` es el `HMAC-SHA-256` de `v1\n<MÉTODO>\n<ruta con query>\n<t>` con el secreto como clave; quien recibe acepta solo una firma de ese mismo pedido con `t` a `60 s` o menos de su hora, la verifica en tiempo constante, y responde el 404 si no; ni el secreto ni las firmas se escriben en logs ni en respuestas. Si los relojes de app y de la API difieren en más de 60 s, app rechaza los pedidos y stderr muestra `api-permisos: app rechazó la consulta`. Una firma reusada dentro de esos 60 s se acepta (son lecturas `GET`). Se necesita Node 26 o superior (`engines`);
   - si falta algo, el proceso termina con código 1 y una línea: `api-permisos: falta URL_APP`, `api-permisos: URL_APP inválida`, `api-permisos: falta SECRETO_SERVICIOS`, `api-permisos: SECRETO_SERVICIOS inválido`;
   - lo que la API pide a app: `GET /interno/pedidos/{id}/ficha` y `GET /interno/pedidos/{id}/detalle` (el detalle, solo para el responsable), con respuesta `200 {"clase":"ok",…}` o `200 {"clase":"no_existe"}`; todo otro status es una falla; tiempo máximo de 2 s por llamada; no sigue redirecciones; el contrato está en `app/src/contrato/servicios.ts`;
   - si app falla, el usuario recibe el 404 de siempre y stderr una de: `api-permisos: app no responde`, `api-permisos: app tardó de más`, `api-permisos: app rechazó la consulta`, `api-permisos: respuesta de app fuera de contrato`, seguida de la línea de siempre;
   - lo que app pide a la API: `GET /interno/permisos/hechos?desde=<cursor>` con la firma, que devuelve `LecturaHechos<HechoPermisos>`; sin firma válida, 404 igual a cualquier otro; app lo lee con `fuenteHechosHttp({ url, secreto })` del contrato, que firma por dentro; para verificar las firmas que le manda la API, app usa `verificarFirma` del contrato.
   - el README no menciona `x-secreto-servicio`.
3. «Fuera de la v1» pasa a: `Escritura, login, base de datos, despliegue, persistencia de hechos, consultas por lote y rotación del secreto.`

## 8. Migraciones, compatibilidad y seguridad

- **Migraciones: ninguna.** No hay base; los hechos siguen en memoria (un reinicio da `cursor_invalido` a un cursor viejo, como prevé el contrato).
- **Compatibilidad.** `servicios.ts` solo agrega exports respecto de `main`; ningún tipo existente cambia. Q3 borra `CABECERA_SECRETO`, que solo existía en esta rama (nadie fuera de `api-permisos/` lo usa). Q3 cambia el cable de los dos lados a la vez: una API con Q3 y un app sin Q3 no se entienden (404 → `rechazado`); como el app real todavía no existe, no hay versión vieja que convivir. `Dependencias.interno` es opcional: el front, que arma `Dependencias` sin él y monta `crearManejador`, no nota nada y su endpoint interno queda apagado. El único comportamiento que se pierde es `npm start` sin variables (ahora termina con `api-permisos: falta URL_APP`), lo que pide el ticket. Rollback: revertir el commit; nadie más depende todavía de `servicios.ts` (el issue de app lo va a usar después), así que si el rollback llega después de ese issue, hay que revertir los dos juntos.
- **Permisos (riesgo alto).** La decisión sigue en `camposVisibles`; las fallas de app terminan en el mismo 404 constante por los `catch` que ya existen. El endpoint interno pasa por `noEncontrado` en toda rama que no sea «GET + ruta exacta + `interno` + secreto válido»: no puede diferir de una ruta inexistente.
- **Secreto y firma (Q3).** El secreto no viaja (CA-H28): es la clave del HMAC-SHA-256 de `v1\n<MÉTODO>\n<ruta con query>\n<t>`. La firma vale para ese método y esa ruta con su query, durante ±60 s (CA-H25 a CA-H27). Se verifica en tiempo constante con `crypto.subtle.verify` (`CRYPTO_memcmp` desde Node v24.15.0, CA-H19). Sin cache anti-repetición (D21): una firma capturada se puede reusar para el mismo `GET` dentro de la ventana. `redirect: 'error'` (CA-H7) y solo `https://` o loopback por `http://` (Q1) protegen las firmas y los datos en tránsito. Ni el secreto ni las firmas entran en avisos, errores, resultados de `Llamada`, respuestas ni hechos (CA-H20).
- **Privacidad.** Los parsers copian clave por clave; claves trampa de app no salen (CA-H12). Los avisos son constantes, sin ID, URL, status ni mensaje de error.
- **Superficie.** La API escucha solo en `127.0.0.1` (`CA-P20`). El tiempo máximo acota la espera, no los bytes (fuera de alcance).

## 9. Tabla CA → test

Todos usan `node:test` y `node:assert/strict`; los nombres son literales. Los servidores se cierran en `after`. «Igual al 404» se verifica como en `http.e2e.test.ts` (`igualA404`: status, cuerpo y `sinDate(crudos)`, y que haya `date`), contra `beto` en `GET /pedidos/P-9999/estado` de un servidor con `depsFicticias()`.

| CA | Archivo | Test |
|---|---|---|
| CA-H1 | `app/test/contrato/servicios.test.ts` | `CA-H1: servicios.ts exporta el header de firma, la ventana, la variable, el tiempo máximo y las rutas internas con el ID y el cursor codificados` (Q3: renombrado) |
| CA-H2 | `app/test/contrato/servicios.test.ts` | `CA-H2: no_existe es un 200 con clase no_existe, y un 404 de app es rechazado, no no_existe` |
| CA-H3 | `app/test/contrato/servicios.test.ts` | `CA-H3: respuestaFicha copia la ficha válida sin claves extra y devuelve undefined ante cualquier pieza inválida` |
| CA-H4 | `app/test/contrato/servicios.test.ts` | `CA-H4: respuestaDetalle copia el detalle válido sin claves extra y devuelve undefined ante campos, versiones, links o adjuntos inválidos` |
| CA-H5 | `app/test/contrato/servicios.test.ts` | `CA-H5: lecturaHechosPermisos acepta ok y cursor_invalido y rechaza hechos con otra forma o una clave de más` |
| CA-H6 | `app/test/contrato/servicios.test.ts` | `CA-H6: llamarInterno hace GET firmado y clasifica puerto cerrado, silencio, cuerpo colgado, 404, 500, JSON inválido y secreto vacío sin rechazar` (Q3: renombrado) |
| CA-H7 | `app/test/contrato/servicios.test.ts` | `CA-H7: llamarInterno no sigue un 302 y el segundo servidor no recibe nada` |
| CA-H8 | `app/test/contrato/servicios.test.ts` | `CA-H8: fuenteHechosHttp pide los hechos con el cursor en la query, devuelve la lectura validada y rechaza con permisos: <falla>` |
| CA-H8 | `app/test/contrato/servicios.test.ts` | `CA-H8: fuenteHechosHttp cumple FuenteHechos<HechoPermisos> (typecheck)` |
| CA-H9 | `api-permisos/test/app-http.test.ts` | `CA-H9: con app sano, ficha y detalle devuelven lo de app o undefined, cada request lleva una firma válida sin el secreto y no hay avisos` (Q3: renombrado) |
| CA-H10 | `api-permisos/test/app-http.test.ts` | `CA-H10: app caído, lento, que rechaza o fuera de contrato rechaza la lectura con un solo aviso fijo sin ID, URL ni secreto` |
| CA-H11 | `api-permisos/test/app-http.e2e.test.ts` | `CA-H11: con cada falla de app, /estado y /pedidos/{id} dan el 404 de siempre, un hecho denegado y dos avisos fijos` |
| CA-H11 | `api-permisos/test/app-http.e2e.test.ts` | `CA-H11: si solo falla el detalle, el responsable recibe el 404 y los avisos de app y de contenido` |
| CA-H12 | `api-permisos/test/app-http.e2e.test.ts` | `CA-H12: las claves trampa de la ficha y el detalle de app no salen en las respuestas ni en los hechos` |
| CA-H13 | `api-permisos/test/app-http.e2e.test.ts` | `CA-H13: con app falso, las rutas públicas responden igual que con lecturas en memoria para cada usuario y pedido` |
| CA-H13 | `api-permisos/test/app-http.e2e.test.ts` | `CA-H13: /estado y los roles sin contenido piden solo la ficha; el detalle se pide solo para el responsable` |
| CA-H14 | `api-permisos/test/entorno.test.ts` | `CA-H14: sin entorno válido, leerEntorno da el mensaje fijo en el orden PUERTO, URL_APP, SECRETO_SERVICIOS y sin repetir el valor` |
| CA-H14 | `api-permisos/test/entorno.test.ts` | `CA-H14: node src/main.ts sin entorno válido termina con código 1, stdout vacío y la línea fija` |
| CA-H15 | `api-permisos/test/entorno.test.ts` | `CA-H15: las URLs de app válidas se guardan como origen sin barra final, con cualquier secreto ASCII imprimible` |
| CA-H16 | `api-permisos/test/http.e2e.test.ts` | `CA-H16: npm start con entorno arranca contra app, imprime la URL y responde la Prueba A` |
| CA-H17 | `api-permisos/test/interno.e2e.test.ts` | `CA-H17: con firma válida, el endpoint de hechos devuelve leerDesde como JSON con los headers de siempre` (Q3: renombrado) |
| CA-H17 | `api-permisos/test/interno.e2e.test.ts` | `CA-H17: desde en la query: codificado, sin novedades, vacío, de otro origen, posterior al último y repetido` |
| CA-H17 | `api-permisos/test/interno.e2e.test.ts` | `CA-H17: la misma firma reusada para la misma ruta dentro de la ventana vuelve a dar 200` (Q3: nuevo) |
| CA-H18 | `api-permisos/test/interno.e2e.test.ts` | `CA-H18: sin firma, mal formada, repetida, de otro secreto, ruta o método, vencida o del futuro, con el header viejo o en una ruta casi igual, el endpoint da el 404 de siempre sin hecho ni aviso` (Q3: reescrito) |
| CA-H18 | `api-permisos/test/interno.e2e.test.ts` | `CA-H18: una firma de hace 55 s o para dentro de 55 s da 200` (Q3: nuevo) |
| CA-H19 | `app/test/contrato/servicios.test.ts` | `CA-H19: verificarFirma usa crypto.subtle.verify y nunca calcula la firma esperada para compararla a mano` (Q3: reemplaza al test de `secretoValido` de `interno.e2e.test.ts`, que se borra) |
| CA-H19 | `app/test/contrato/servicios.test.ts` | `CA-H19: la versión de Node compara HMAC en tiempo constante (24.15 o más en la 24, o 26 o más)` (Q3: nuevo) |
| CA-H19 | `api-permisos/test/paquete.test.ts` | `CA-H19: http.ts verifica con verificarFirma del contrato, sin node:crypto ni secretoValido, y src no compara el secreto con ===, !== ni includes` (Q3: reescrito) |
| CA-H20 | `api-permisos/test/servicio.e2e.test.ts` | `CA-H20: ni el secreto ni las firmas aparecen en stdout, stderr, respuestas, headers ni hechos de la corrida completa` (Q3: reescrito) |
| CA-H20 | `app/test/contrato/servicios.test.ts` | `CA-H20: ni la falla de llamarInterno ni el error de fuenteHechosHttp contienen el secreto, la firma ni la URL` (Q3: renombrado) |
| CA-H21 | `api-permisos/test/interno.e2e.test.ts` | `CA-H21: sin interno en Dependencias, el endpoint de hechos da el 404 aun con firma válida y las rutas públicas responden como antes` (Q3: renombrado) |
| CA-H22 | `api-permisos/test/servicio.e2e.test.ts` | `CA-H22: la API real contra un app falso: solicitante 200 sin contenido, responsable 200 con contenido, otro empleado 404, hechos con firma sí y sin firma 404, app caído 404` (Q3: renombrado) |
| CA-H23 | `api-permisos/test/docs.test.ts` | `CA-H23: el README de api-permisos explica cómo levantarla con app, la firma, las rutas internas y los avisos` (Q3: renombrado) |
| CA-H24 | `api-permisos/test/paquete.test.ts` | `CA-H24: main.ts usa leerEntorno y lecturasHttp, y no menciona FICHAS ni lectura-memoria` |
| CA-H25 | `app/test/contrato/servicios.test.ts` | `CA-H25: firmarPedido da t=<t>,f=<hex> igual a createHmac sobre v1, método, ruta y t, sin el secreto, y rechaza con secreto vacío` (Q3) |
| CA-H26 | `app/test/contrato/servicios.test.ts` | `CA-H26: verificarFirma acepta solo el formato exacto del mismo pedido dentro de ±60 s y da invalida sin rechazar en cualquier otro caso` (Q3) |
| CA-H27 | `app/test/contrato/servicios.test.ts` | `CA-H27: llamarInterno firma la ruta tal como llega a req.url, también con barras codificadas, no ASCII, query y ..` (Q3) |
| CA-H28 | `app/test/contrato/servicios.test.ts` | `CA-H28: llamarInterno y fuenteHechosHttp no mandan el secreto en ningún header ni en la URL, y el contrato no menciona x-secreto-servicio` (Q3) |
| CA-H28 | `api-permisos/test/servicio.e2e.test.ts` | `CA-H28: ninguna request que recibe el app falso de la API real trae el secreto ni x-secreto-servicio` (Q3) |
| CA-H28 | `api-permisos/test/paquete.test.ts` | `CA-H28: api-permisos/src no menciona x-secreto-servicio ni CABECERA_SECRETO` (Q3) |

Además, para CA-H21 y CA-H24 cuentan los tests existentes sin cambios: `CA-P1`, `CA-P20`, `CA-P21` (`paquete.test.ts`), toda la suite de `api-permisos/` de #22 y #24, y `cd front && npm run typecheck && npm test`. Para CA-H1, `CA-C4` y `CA-C5` de `app/test/contrato/reglas.test.ts`.

Detalles de los tests:
- **CA-H2**: con un servidor que responde `200 {"clase":"no_existe"}`, `llamarInterno` + `respuestaFicha` da `{clase:'no_existe'}`; con uno que responde `404 {"error":"no encontrado"}`, `llamarInterno` da `{clase:'falla', falla:'rechazado'}`. Más un `// @ts-expect-error` asignando `{ clase: 'no_encontrado' }` a `RespuestaFicha`.
- **CA-H3/H4/H5**: una tabla `[descripción, entrada]` de casos inválidos y `assert.equal(parser(entrada, id), undefined, descripción)`. Para el caso válido, `deepEqual` contra la ficha/detalle esperado y `notEqual` (referencia) contra la entrada. Para las claves extra: `JSON.stringify(resultado)` no contiene las cadenas trampa.
- **CA-H6/H7/H8/H20/H27/H28 (contrato)**: un helper local `servidor(manejador): Promise<{ url, recibidas, cerrar }>` con `node:http` en `127.0.0.1:0`. **Q3:** cada recibida es `{ url: req.url, firma: req.headers['x-firma-servicio'], verificacion: await verificarFirma(firma, SECRETO, req.method, req.url), crudos: req.rawHeaders }`; los tests que antes comparaban `secreto: SECRETO` ahora comparan `verificacion: 'valida'` y que `crudos.join('\n') + url` no contenga `SECRETO` ni `x-secreto-servicio`. CA-H6 suma: `llamarInterno({ url, secreto: '' }, '/x')` da `rechazado` y `recibidas` queda vacío. Silencio y cuerpo colgado con `tiempoMs: 200` (y `assert.ok(duración < 1500)`). Puerto cerrado: escuchar, cerrar y usar ese puerto.
- **CA-H10**: una tabla `[situación, preparar, aviso]`; para «rechaza» se usa `lecturasHttp({ url, secreto: 'otro-secreto' })` contra el app falso normal (con Q3 la firma no valida y responde 404; el test no cambia). Comprobar `avisos` exactamente `[aviso]` y que `avisos.join() + error.message` no contiene `P-0003`, `127.0.0.1` ni el secreto. «Lento» con `tiempoMs: 200`.
- **CA-H11**: servidor de la API con `lecturasHttp({ ...app, tiempoMs: 200, avisar })` como `lectura` y `contenido`, y `avisar` capturando en el mismo array que `depsFicticias`. Por cada modo (`caído` vía `urlCaida()`, `lento`, `secreto incorrecto`, `basura`, `ajena`): `igualA404`, `avisos` exactamente `[AVISOS_APP[f], AVISO_LECTURA]` por request, y el último hecho `{usuario: 'ana', accion: 'acceso_denegado'}`. Detalle: `modoDetalle = 'basura'`, `carla` en `GET /pedidos/P-0004` → `[AVISOS_APP.fuera_de_contrato, AVISO_CONTENIDO]`.
- **CA-H13**: la matriz de 04 CA-H13 (7 identidades × 3 pedidos × 2 rutas) contra dos servidores: `depsFicticias({ contenido: contenidoFicticio() })` y `depsFicticias(lecturasHttp(app))`. Para el conteo de llamadas, vaciar `app.recibidas` antes de cada request y comparar las rutas.
- **CA-H14**: unidad sobre `leerEntorno` con la tabla de 04 (y que `mensaje` no contenga el valor de `URL_APP`), más `spawnSync(process.execPath, [MAIN], { env, encoding: 'utf8', timeout: 10000 })` para los cuatro textos nuevos, con `env` copiado de `process.env` y `delete env['URL_APP']; delete env['SECRETO_SERVICIOS'];` antes de setear lo que toque.
- **CA-H16**: como el `CA-P4` borrado (`spawn`, primera línea de stdout, `kill`, esperar `exit`), con `URL_APP: app.url`, `SECRETO_SERVICIOS: SECRETO_TEST`, `PUERTO: '0'`.
- **CA-H17/H18/H21 (Q3)**: `levantar({ ...depsFicticias().deps, interno: { secreto: SECRETO_TEST, hechos: registro } })` y un helper `firmado(ruta, o?: { metodo?, t?, secreto? }) => ({ 'x-firma-servicio': await firmarPedido(o.secreto ?? SECRETO_TEST, o.metodo ?? 'GET', ruta, o.t ?? ahora()) })`, con `ahora = () => Math.floor(Date.now() / 1000)`. Cada request de CA-H17 firma su propia ruta con query. CA-H18: los casos de 04 en una tabla `[descripción, método, ruta, headers]`; repetido como `[f, f]` (lista, `node:http` la manda como dos líneas); mayúsculas con `f.toUpperCase()`; 63 caracteres con `f.slice(0, -1)`; vencida y futura con `t: ahora() ∓ 65`; header viejo `{ 'x-secreto-servicio': SECRETO_TEST }`. El de 55 s, aparte, espera `200`. CA-H17 «reusada»: la misma `firmado(RUTA)` dos veces, las dos `200` con el mismo cuerpo. CA-H21: `firmado(RUTA)` válida → 404. Hechos y avisos se leen antes y después de cada request.
- **CA-H19 (contrato, Q3)**: se toma el cuerpo de `verificarFirma` (de `export async function verificarFirma` hasta la primera línea `}` sola). Contiene `crypto.subtle.verify(` y no contiene `crypto.subtle.sign(`, `hex(` ni `.includes(`: nunca calcula la firma esperada como texto para compararla a mano. Versión: `const [ma = 0, mi = 0] = process.versions.node.split('.').map(Number)`; `assert.ok(ma >= 26 || (ma === 24 && mi >= 15), 'subtle.verify de HMAC compara con memcmp en esta versión de Node; usar 26 o superior')`.
- **CA-H19 (fuente, Q3)**: `http.ts` contiene `verificarFirma` y no contiene `node:crypto`, `timingSafeEqual` ni `secretoValido`; ningún `src/*.ts` cumple `/\.secreto\s*[!=]==|[!=]==\s*[\w.]*\.secreto\b|\.secreto\)?\.includes\(|includes\([\w.]*\.secreto\b/` (se mira el acceso a la propiedad `.secreto`; en `entorno.ts` la variable local del valor leído no se llama `secreto` con punto delante, así que su chequeo de vacío no choca).
- **CA-H20/H22/H28 (E2E)**: un solo `spawn` de `src/main.ts` contra `levantarAppFalso(SECRETO_TEST)`, juntando stdout y stderr. **Q3:** las requests al endpoint de hechos van con `firmado(RUTA_HECHOS)`; «sin firma» sin header; «incorrecto» con `firmado(RUTA_HECHOS, { secreto: 'secreto-incorrecto' })`; «header viejo» con `{ 'x-secreto-servicio': SECRETO_TEST }`. Se juntan en `firmas` todos los valores de firma que viajaron (`app.recibidas[].firma` y los que mandó el test). CA-H22: `app.recibidas.every((r) => r.verificacion === 'valida')`. CA-H28: ningún `r.crudos` ni `r.ruta` contiene `SECRETO_TEST` ni `x-secreto-servicio`. CA-H20: además del secreto, ninguna salida contiene un valor de `firmas` ni su parte `f`. Las requests de la tabla de 04 CA-H22, en ese orden; después `app.cerrar()` y la última. Las líneas de stderr que empiezan con `api-permisos:` son exactamente las dos esperadas (otras líneas, como avisos experimentales de Node, se ignoran). `app.recibidas.every((r) => r.verificacion === 'valida')` (Q3). `fuenteHechosHttp({ url: 'http://127.0.0.1:<puerto>', secreto: SECRETO_TEST }).leerDesde(null)` da lo mismo que el cuerpo del endpoint. CA-H20 hace la misma corrida (o reusa la del test anterior en el mismo archivo) y busca `SECRETO_TEST` en stdout, stderr, cada `cuerpo`, cada par de `crudos` y el JSON de los hechos.
- **CA-H23 (Q3)**: `md.includes` de: `## Levantarla con app`, `URL_APP=http://127.0.0.1:8023 SECRETO_SERVICIOS=<secreto> npm start`, `x-firma-servicio`, `t=<unix s>,f=<hex>`, `HMAC-SHA-256`, `v1\n<MÉTODO>\n<ruta con query>\n<t>`, `60 s`, `nunca viaja`, `/interno/pedidos/{id}/ficha`, `/interno/pedidos/{id}/detalle`, `/interno/permisos/hechos?desde=<cursor>`, `{"clase":"no_existe"}`, `fuenteHechosHttp`, `2 s`, `[::1]`, `https://`, los cuatro textos de `entorno.ts` y los cuatro de `AVISOS_APP`; y que no incluya `usa los usuarios y las fichas ficticios del contrato`, `endpoint de auditoría` ni `x-secreto-servicio`.
- **CA-H24**: lee `src/main.ts`: contiene `leerEntorno` y `lecturasHttp`; no cumple `/FICHAS|lectura-memoria/`.
- **CA-H25 (Q3)**: `assert.equal(await firmarPedido('secreto-e2e-4b9d', 'GET', '/interno/pedidos/P-0004/ficha', 1765100000), 't=1765100000,f=bfc62904c27b1e07b07c409e5df732ce62b14af5b851a6a4ba42509edd6d1400')` y lo mismo contra `` `t=1765100000,f=${createHmac('sha256', SECRETO).update('v1\nGET\n/interno/pedidos/P-0004/ficha\n1765100000').digest('hex')}` `` (el test puede importar `node:crypto`; el contrato no). Sin `t`: parsear `t` y comparar con `Math.floor(Date.now() / 1000)` (diferencia ≤ 1). `await assert.rejects(firmarPedido('', 'GET', '/x', 1))`.
- **CA-H26 (Q3)**: con `h` = la firma de CA-H25 y `f` su parte hex, una tabla `[descripción, valor, metodo, ruta, ahora, secreto, esperado]` con los casos de 04 CA-H26; cada uno `assert.equal(await verificarFirma(...), esperado, descripción)`. Que ninguno rechace se ve en que todos devuelven.
- **CA-H27 (Q3)**: `servidor` que responde `200 {}` y registra `verificacion` con `req.method` y `req.url`; `llamarInterno({ url, secreto: SECRETO }, r)` para las cinco rutas de 04; las cinco `verificacion === 'valida'` y la de `rutaFicha('..')` con `url === '/interno/ficha'`.
- **CA-H28 (contrato, Q3)**: con el mismo `servidor`, `llamarInterno` y `fuenteHechosHttp(...).leerDesde('permisos:2')`: ningún `crudos` ni `url` contiene `SECRETO` ni `x-secreto-servicio`; y ningún archivo de `app/src/contrato/` contiene `x-secreto-servicio` ni `CABECERA_SECRETO` (leídos con `readdirSync`, como en `reglas.test.ts`).
- **CA-H28 (fuente, Q3)**: ningún `api-permisos/src/*.ts` contiene `x-secreto-servicio` ni `CABECERA_SECRETO`.

Ningún CA queda sin test.
