---
task: intake-recepcion
type: spec-tecnica
repo: legales-pedidos
fuentes: 03-design-discussion-intake.md, 04-spec-funcional-intake.md
---

# Spec técnica: Intake

Todo vive en `intake/`. Node 26 ejecuta los `.ts` directo, sin compilar (*type stripping*). `tsc` se usa solo para chequear tipos.

## 1. Forma de los datos: dos opciones y la elegida

El cambio cruza varios módulos: lectores → asociación → orquestación → evaluación. Hay dos formas posibles para el límite entre el Intake y quien lo usa (CLI, tests y, más adelante, la aplicación).

**Forma A · Función pura sobre un lote (elegida).**

```ts
// src/intake.ts
export function procesarBandeja(mensajes: readonly MensajeEntrante[]): ResultadoIntake;
```

El estado de la corrida (pedidos, índice de mensajes, contador de IDs, derivados) es local a `procesarBandeja`. Las salidas hacia otras piezas (derivaciones, avisos, eventos) se devuelven como arrays en `ResultadoIntake`. `asociar.ts` y `similitud.ts` son funciones puras que leen una vista del estado y no la modifican.

**Forma B · Objeto con puertos inyectados.**

```ts
interface Puertos { triage(d: Derivacion): void; notificar(a: Aviso): void; auditar(e: EventoAuditoria): void; repo: RepositorioPedidos }
export function crearIntake(p: Puertos): { recibir(m: MensajeEntrante): void };
```

El estado vive en un repositorio externo y las salidas se emiten por callbacks.

**Por qué A.** Hay un solo dueño del estado (`intake.ts`); en B el estado se reparte entre el repositorio y el orquestador, y los puertos pueden ver estados intermedios. Quien llama solo pasa mensajes y lee un resultado; en B tiene que armar cuatro dependencias, y los tests, cuatro dobles. A es determinista y se compara contra `esperado.json` sin más. Su límite es que procesa por lotes y no en tiempo real. Para la demo alcanza; cuando haya integración real, un adaptador puede consumir `ResultadoIntake` o envolver A en B sin cambiar la lógica.

## 2. Proyecto

### 2.1 Estructura

```
intake/
  package.json
  package-lock.json
  tsconfig.json
  README.md                     (se actualiza en la última tarea)
  src/
    tipos.ts                    todos los tipos compartidos (§4)
    lectores/adjunto.ts         nombre saneado + SHA-256
    lectores/correo.ts          .eml → MensajeEntrante (postal-mime)
    lectores/chat.ts            JSON de chat → MensajeEntrante
    bandeja.ts                  lee la carpeta: directorio, correo, chat, esperado
    normalizar.ts               limpieza y normalización de texto, contraparte
    clasificar.ts               tipo por señales
    extraer.ts                  campos por etiqueta y patrones
    validar.ts                  campos mínimos y faltantes
    similitud.ts                Jaccard, confianza, umbrales
    asociar.ts                  hilo → ID → duplicado
    intake.ts                   procesarBandeja: orquesta y emite salidas
    evaluar.ts                  compara contra esperado.json
    resumen.ts                  texto para la terminal (sin contenido)
    cli.ts                      punto de entrada
  test/
    ayudas.ts                   constructores de MensajeEntrante para tests
    *.test.ts, lectores/*.test.ts
  fixtures/bandeja-demo/
    correo/m01.eml … m12.eml
    chat/c01.json … c08.json
    directorio.json
    esperado.json
```

### 2.2 `package.json`

```json
{
  "name": "intake",
  "private": true,
  "type": "module",
  "engines": { "node": ">=26" },
  "scripts": {
    "test": "node --test 'test/**/*.test.ts'",
    "start": "node src/cli.ts fixtures/bandeja-demo",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": { "postal-mime": "4.2.1" },
  "devDependencies": { "typescript": "7.0.2", "@types/node": "26.6.11" }
}
```

Versiones exactas, vigentes en npm el 2026-12-05. Probado en un directorio temporal: con TypeScript 7.0.2 y este `tsconfig`, `tsc --noEmit` pasa con un import de `postal-mime` (`import type { Email }`) y de `./u.ts`, y falla con `enum` (TS1294).

### 2.3 `tsconfig.json`

```json
{
  "compilerOptions": {
    "target": "esnext",
    "module": "nodenext",
    "moduleResolution": "nodenext",
    "noEmit": true,
    "strict": true,
    "erasableSyntaxOnly": true,
    "allowImportingTsExtensions": true,
    "verbatimModuleSyntax": true,
    "noUncheckedIndexedAccess": true,
    "skipLibCheck": true,
    "types": ["node"]
  },
  "include": ["src", "test"]
}
```

### 2.4 Restricciones de sintaxis (Node strip-only)

- Sin `enum`, sin *parameter properties*, sin `namespace` con valores: usar uniones de strings y objetos `as const`.
- Imports relativos con extensión `.ts`; tipos con `import type` (lo exige `verbatimModuleSyntax`).
- Sin dependencias además de `postal-mime`. Tests con `node:test` y `node:assert/strict`.

## 3. Formatos de archivo

### 3.1 Mensaje de chat (`chat/*.json`, un mensaje por archivo)

```json
{
  "id": "c06",
  "canal": "legales",
  "autor": "U01",
  "hilo": "c05",
  "fecha": "2026-11-16T11:40:00-03:00",
  "texto": "Es un NDA para compartir el modelo de datos.",
  "adjuntos": [
    { "nombre": "contrato-gamma.pdf", "tipoMime": "application/pdf", "contenidoBase64": "JVBERi0x..." }
  ]
}
```

| Campo | Obligatorio | Regla |
|---|---|---|
| `id` | sí | string no vacío; `idOrigen` = `chat:<id>` |
| `autor` | sí | string; tiene que estar en el directorio, si no: `autor_desconocido` |
| `fecha` | sí | ISO 8601 que `Date` pueda parsear; `recibidoEn` = `new Date(fecha).toISOString()` |
| `texto` | sí | string (puede ser vacío) |
| `hilo` | no | string o `null`; `hiloOrigen` = `["chat:<hilo>"]` o `[]` |
| `canal` | no | informativo, no se valida |
| `adjuntos` | no | array (si falta, `[]`); cada uno con `nombre`, `tipoMime`, `contenidoBase64` string |

El hilo de un chat es siempre el `id` del mensaje raíz. JSON inválido: `json_invalido`. Falta o tipo incorrecto de un campo obligatorio: `campo_faltante`.

### 3.2 Directorio (`directorio.json`)

Mapa plano de ID de usuario de chat a email:

```json
{ "U01": "laura.gomez@empresa.test", "U02": "martin.ruiz@empresa.test" }
```

Si falta, no es JSON, no es un objeto o algún valor no es un string con `@`, la bandeja es inválida y el CLI termina con código 1. Los emails se guardan en minúsculas.

### 3.3 Resultado esperado (`esperado.json`)

Los pedidos se identifican por su mensaje de origen (el primero en orden cronológico), no por su ID, para que el archivo no dependa de la numeración.

```json
{
  "pedidos": [
    {
      "mensajes": [
        { "idOrigen": "m01@empresa.test", "motivo": "origen" },
        { "idOrigen": "chat:c01", "motivo": "duplicado" }
      ],
      "tipo": "nda",
      "estado": "recibido",
      "solicitantes": ["laura.gomez@empresa.test"],
      "faltantesAlIngresar": [],
      "faltantes": []
    }
  ],
  "posiblesDuplicados": [
    { "idOrigen": "m07@empresa.test", "candidatoOrigen": "m01@empresa.test" }
  ],
  "erroresLectura": [
    { "archivo": "chat/c08.json", "motivo": "autor_desconocido" }
  ]
}
```

`motivo` de cada mensaje: `origen` | `hilo` | `id_en_asunto` | `duplicado`. El primer mensaje de cada pedido tiene `origen`.

### 3.4 Reporte de salida (`--salida <archivo>`)

JSON con indentación de 2 espacios y forma `Reporte` (§4):

```json
{
  "mensajesLeidos": 19,
  "erroresLectura": [{ "archivo": "chat/c08.json", "motivo": "autor_desconocido" }],
  "pedidos": [{ "id": "P-0001", "tipo": "nda", "solicitantes": ["laura.gomez@empresa.test"], "estado": "recibido",
                "campos": { "contraparte": "Acme Logística S.A.", "proposito": "evaluar la integración del sistema de envíos" },
                "faltantes": [], "mensajes": ["m01@empresa.test", "chat:c01"], "adjuntos": [] }],
  "fusiones": [{ "pedidoId": "P-0001", "idOrigen": "chat:c01", "motivo": "duplicado", "confianza": 0.55 }],
  "posiblesDuplicados": [{ "pedidoId": "P-0007", "candidato": "P-0001", "idOrigen": "m07@empresa.test", "confianza": 0.435 }],
  "derivaciones": [{ "pedidoId": "P-0001", "tipo": "nda", "en": "2026-11-16T13:00:00.000Z" }],
  "avisos": [{ "pedidoId": "P-0004", "para": "ana.torres@empresa.test", "canal": "correo", "faltantes": ["objeto_servicio", "plazo"],
               "texto": "Pedido P-0004: faltan datos (objeto_servicio, plazo). Responda en este mismo hilo o incluya P-0004 en el asunto o el texto.",
               "en": "2026-11-16T14:00:00.000Z" }],
  "eventos": [{ "en": "2026-11-16T13:00:00.000Z", "actor": "intake", "pedidoId": "P-0001", "accion": "pedido_creado",
                "detalle": { "idOrigen": "m01@empresa.test", "canal": "correo", "tipo": "nda", "solicitante": "laura.gomez@empresa.test" } }],
  "evaluacion": { "...": "ver Evaluacion en §4; null si no hay esperado.json" }
}
```

El reporte sí incluye `campos` con valores: es el estado simulado del Gestor, no un log ni una notificación. Se escribe solo si se pide con `--salida`.

## 4. Tipos (`src/tipos.ts`)

Todos los tipos compartidos viven acá. Se crean en la primera tarea y el resto de los módulos los importan con `import type`.

```ts
export type Canal = 'correo' | 'chat';
export type TipoPedido = 'nda' | 'proveedor' | 'revision_documento' | 'desconocido';
export type TipoConocido = Exclude<TipoPedido, 'desconocido'>;
export type EstadoIntake = 'recibido' | 'incompleto';
export type MotivoFusion = 'hilo' | 'id_en_asunto' | 'duplicado';   // id_en_asunto cubre asunto o texto
export type NombreCampo = 'contraparte' | 'proposito' | 'objeto_servicio' | 'plazo' | 'documento_adjunto' | 'tipo';
export type CampoExtraible = 'contraparte' | 'proposito' | 'objeto_servicio' | 'plazo';
export type Campos = Partial<Record<CampoExtraible, string>>;

export interface Adjunto { nombre: string; tipoMime: string; sha256: string; bytes: number }

export interface MensajeEntrante {
  canal: Canal;
  idOrigen: string;          // correo: Message-ID sin <>; chat: 'chat:<id>'
  hiloOrigen: string[];      // correo: In-Reply-To + References sin <>; chat: ['chat:<hilo>'] o []
  remitente: string;         // email en minúsculas
  recibidoEn: string;        // ISO 8601 UTC (toISOString)
  asunto?: string;
  cuerpo: string;
  adjuntos: Adjunto[];
}

export interface Pedido {
  id: string;                // 'P-0001'
  tipo: TipoPedido;
  solicitantes: string[];
  estado: EstadoIntake;
  campos: Campos;
  faltantes: NombreCampo[];
  mensajes: string[];        // idOrigen, en orden de llegada; [0] es el origen
  adjuntos: Adjunto[];       // sin repetir sha256
}

export interface Fusion { pedidoId: string; idOrigen: string; motivo: MotivoFusion; confianza: number }
export interface PosibleDuplicado { pedidoId: string; candidato: string; idOrigen: string; confianza: number }
export interface Derivacion { pedidoId: string; tipo: TipoConocido; en: string }
export interface Aviso { pedidoId: string; para: string; canal: Canal; faltantes: NombreCampo[]; texto: string; en: string }

export type AccionAuditoria =
  | 'pedido_creado' | 'mensaje_asociado' | 'solicitante_agregado' | 'pedido_incompleto'
  | 'datos_completados' | 'derivado_a_triage' | 'posible_duplicado';

// Lista cerrada de claves (CA-21): no hay forma de meter cuerpo, asunto ni adjuntos por tipos.
export interface DetalleEvento {
  idOrigen?: string; canal?: Canal; motivo?: MotivoFusion; confianza?: number;
  campos?: NombreCampo[]; solicitante?: string; candidato?: string; tipo?: TipoPedido;
  // Claves de contenido prohibidas con never: cierra el hueco de asignar una variable o spread de MensajeEntrante.
  cuerpo?: never; asunto?: never; adjuntos?: never;
}
export interface EventoAuditoria { en: string; actor: 'intake'; pedidoId: string; accion: AccionAuditoria; detalle: DetalleEvento }

export type MotivoErrorLectura =
  | 'eml_invalido' | 'sin_remitente' | 'sin_fecha'
  | 'json_invalido' | 'campo_faltante' | 'autor_desconocido';
export interface ErrorLectura { archivo: string; motivo: MotivoErrorLectura }   // archivo: 'correo/m01.eml'

export type Directorio = Readonly<Record<string, string>>;

export interface ResultadoIntake {
  pedidos: Pedido[];
  fusiones: Fusion[];
  posiblesDuplicados: PosibleDuplicado[];
  derivaciones: Derivacion[];
  avisos: Aviso[];
  eventos: EventoAuditoria[];
}

// Asociación (asociar.ts)
export interface VistaPedido {
  id: string; tipo: TipoPedido; solicitantes: readonly string[]; contraparte?: string;
  mensajes: readonly MensajeEntrante[];   // mensajes completos del pedido, para hilo y similitud
  hashes: ReadonlySet<string>;
}
export type Asociacion =
  | { clase: 'existente'; pedidoId: string; motivo: MotivoFusion; confianza: number }
  | { clase: 'nuevo'; posibleDuplicado?: { candidato: string; confianza: number } };

// Esperado y evaluación (evaluar.ts)
export interface Esperado {
  pedidos: {
    mensajes: { idOrigen: string; motivo: 'origen' | MotivoFusion }[];
    tipo: TipoPedido; estado: EstadoIntake; solicitantes: string[];
    faltantesAlIngresar: NombreCampo[]; faltantes: NombreCampo[];
  }[];
  posiblesDuplicados: { idOrigen: string; candidatoOrigen: string }[];
  erroresLectura: ErrorLectura[];
}
export interface Metrica { vp: number; fp: number; fn: number; precision: number; recall: number }
export interface Diferencia { origen: string; pedidoId?: string; problema: string }  // solo IDs, tipos, estados, nombres de campos y emails
export interface Evaluacion {
  duplicados: Metrica;
  posiblesDuplicados: { esperados: number; marcados: number; coinciden: number };
  faltantesAlIngresar: Metrica;
  pedidos: { esperados: number; obtenidos: number; diferencias: Diferencia[] };
  erroresLectura: { esperados: number; obtenidos: number; coinciden: number };
}

export interface Reporte extends ResultadoIntake {
  mensajesLeidos: number;
  erroresLectura: ErrorLectura[];
  evaluacion: Evaluacion | null;
}
```

## 5. Módulos y firmas

### 5.1 Lectores y bandeja

```ts
// src/lectores/adjunto.ts
export function sanearNombre(nombre: string | undefined): string;
export function aAdjunto(nombre: string | undefined, tipoMime: string | undefined, bytes: Uint8Array): Adjunto;

// src/lectores/correo.ts
export class ErrorDeLectura extends Error { motivo: MotivoErrorLectura }   // campo declarado y asignado en el constructor (sin parameter properties)
export async function leerCorreo(archivo: string, contenido: Uint8Array | string): Promise<MensajeEntrante>;

// src/lectores/chat.ts
export function leerChat(archivo: string, json: string, directorio: Directorio): MensajeEntrante;

// src/bandeja.ts
export class BandejaInvalida extends Error {}
export async function leerBandeja(ruta: string): Promise<{
  mensajes: MensajeEntrante[]; errores: ErrorLectura[]; esperado: Esperado | null;
}>;
```

- `sanearNombre`: toma el último segmento tras `/` o `\`, quita caracteres de control, recorta espacios, corta en 120 caracteres; si queda vacío, `adjunto`.
- `aAdjunto`: `sha256` en hex con `node:crypto`, `bytes` = longitud; `tipoMime` por defecto `application/octet-stream`. El contenido no se guarda.
- `leerCorreo`: `PostalMime.parse(contenido)`. `from.address` ausente → `sin_remitente`; `date` ausente o inválida → `sin_fecha`; excepción del parser → `eml_invalido`. `idOrigen` = `messageId` sin `<>` ni espacios, o `eml:<archivo>`. `hiloOrigen` = `inReplyTo` + los tokens de `references` (separados por espacios), sin `<>`, sin repetidos. `cuerpo` = `text ?? ''`. Adjuntos: `content` como `ArrayBuffer | Uint8Array | string` se pasa a `Uint8Array` antes de `aAdjunto`.
- `leerChat`: valida según §3.1 y lanza `ErrorDeLectura` con el motivo.
- `leerBandeja`: lee `directorio.json` (si falla, `BandejaInvalida`), después `correo/*.eml` y `chat/*.json` en orden alfabético (si una subcarpeta no existe, se trata como vacía), captura `ErrorDeLectura` por archivo y lo convierte en `ErrorLectura` con `archivo` relativo a la bandeja. Lee `esperado.json` si existe. Si `ruta` no existe, `BandejaInvalida`.

### 5.2 Normalización (`src/normalizar.ts`)

```ts
export const STOPWORDS: ReadonlySet<string>;
export function limpiarCuerpo(texto: string): string;
export function normalizarTexto(texto: string): string;
export function palabras(texto: string): Set<string>;
export function textoDe(m: MensajeEntrante): string;            // `${asunto ?? ''}\n${limpiarCuerpo(cuerpo)}`
export function tokensContraparte(nombre: string): string[];
export function mismaContraparte(a: string, b: string): boolean;
```

1. `limpiarCuerpo`: descarta las líneas que empiezan con `>`; corta desde la primera línea que cumpla `/^--\s*$/`, `/^El .+ escribi[oó]:\s*$/`, `/^On .+ wrote:\s*$/` o `/^-{2,}\s*(Mensaje original|Original Message)/i`.
2. `normalizarTexto`: `normalize('NFD')`, quita `\p{M}`, minúsculas, reemplaza `/[^a-z0-9]+/g` por espacio, colapsa y recorta. («Logística» → `logistica`, «S.A.» → `s a`).
3. `palabras`: `normalizarTexto` + `split(' ')`, se queda con las de 3 o más caracteres que no estén en `STOPWORDS`.
4. `STOPWORDS` (lista inicial): `a al ante con de del el en la las lo los para por que se un una y o hola buenas buen dia gracias saludos necesito necesitamos favor me nos les es su sus mi este esta hay como pero ya tambien porfa quiero queremos`.
5. `tokensContraparte`: `normalizarTexto(nombre)` partido en palabras, sin tokens de una letra ni `sa`, `srl`, `sas`.
6. `mismaContraparte`: los dos conjuntos de tokens no están vacíos y el más chico está incluido en el otro. («Acme Logística» = «Acme Logística S.A.»; «Acme Logística S.A.» ≠ «Beta Transportes S.A.»).

### 5.3 Extracción (`src/extraer.ts`)

```ts
export const ETIQUETAS: Readonly<Record<CampoExtraible, readonly string[]>>;
export function extraerCampos(texto: string): Campos;
```

Se extraen los cuatro campos siempre, sin importar el tipo; la validación decide cuáles cuentan. `texto` es `textoDe(mensaje)` (con mayúsculas y acentos originales).

**Por etiqueta (tiene prioridad).** Una línea `Etiqueta: valor`, donde la etiqueta normalizada está en:

| Campo | Etiquetas |
|---|---|
| `contraparte` | `contraparte`, `empresa`, `razon social`, `proveedor`, `cliente` |
| `proposito` | `proposito`, `motivo`, `objetivo`, `para que` |
| `objeto_servicio` | `objeto`, `servicio`, `objeto del servicio` |
| `plazo` | `plazo`, `duracion`, `vigencia` |

El valor es lo que sigue a `:`, recortado y cortado en 200 caracteres; si queda vacío, no cuenta.

**Por patrón (si no hubo etiqueta),** primera coincidencia sobre el texto original. En las tablas, `\|` es el `|` de la expresión regular (escapado por Markdown); el grupo 1 es el valor:

| Campo | Patrón |
|---|---|
| `contraparte` (1) | `/\b([A-ZÁÉÍÓÚÑ][\p{L}\d&.-]*(?:\s+[A-ZÁÉÍÓÚÑ][\p{L}\d&.-]*)*\s+(?:S\.A\.S\.\|S\.R\.L\.\|S\.A\.))/u` (razón social con sufijo, el valor lo incluye) |
| `contraparte` (2) | `/\bcon\s+([A-ZÁÉÍÓÚÑ][\p{L}\d&.-]*(?:\s+[A-ZÁÉÍÓÚÑ][\p{L}\d&.-]*)*)/u` (palabras con mayúscula después de «con») |
| `proposito` | `/\bpara\s+([^.\n?!]{8,160})/iu` |
| `objeto_servicio` | `/\b(?:servicio\|suministro)\s+de\s+([^.,\n]{3,120})/iu` |
| `plazo` | `/\b(\d{1,3}\s*(?:d[ií]as\|semanas\|meses\|años))\b/iu` |

`documento_adjunto` no se extrae del texto: lo resuelve `validar.ts` contando adjuntos del pedido. `tipo` lo resuelve `clasificar.ts`.

### 5.4 Clasificación (`src/clasificar.ts`)

```ts
export const SEÑALES: Readonly<Record<TipoConocido, readonly RegExp[]>>;
export function clasificar(texto: string): TipoPedido;   // texto sin normalizar; normaliza adentro
```

Señales sobre el texto normalizado (sin acentos, minúsculas):

| Tipo | Señales |
|---|---|
| `nda` | `/\bnda\b/`, `/confidencialidad/` |
| `proveedor` | `/\bproveedor/`, `/contrato de (servicio\|suministro)/` |
| `revision_documento` | `/\brevis(ar\|ion\|en)\b/`, `/\bnos (mando\|mandaron\|envio\|enviaron\|paso\|pasaron)\b/` |

Puntaje = cantidad de señales del tipo que coinciden (cada una cuenta una vez). Gana el puntaje más alto; si es 0 o hay empate en el máximo, `desconocido`.

### 5.5 Validación (`src/validar.ts`)

```ts
export const CAMPOS_MINIMOS: Readonly<Record<TipoPedido, readonly NombreCampo[]>>;   // tabla Q2
export function camposFaltantes(tipo: TipoPedido, campos: Campos, cantidadAdjuntos: number): NombreCampo[];
```

Devuelve, en el orden de `CAMPOS_MINIMOS[tipo]`, los que faltan: `documento_adjunto` falta si `cantidadAdjuntos === 0`; `tipo` falta siempre que `tipo === 'desconocido'`; el resto, si `campos[k]` no está o está vacío.

### 5.6 Similitud y confianza (`src/similitud.ts`)

```ts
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
export function jaccard(a: ReadonlySet<string>, b: ReadonlySet<string>): number;   // 0 si ambos vacíos
export function candidatoDe(m: MensajeEntrante): Candidato;                         // usa textoDe, palabras, clasificar, extraerCampos
export function confianzaDuplicado(c: Candidato, p: VistaPedido): number;
```

Algoritmo de `confianzaDuplicado`:

1. **Ventana.** Si ningún mensaje de `p` está a `VENTANA_HORAS` o menos de `c.recibidoEn`, devuelve 0.
2. **Mismo tipo.** Si los dos tipos son conocidos y distintos, devuelve 0. (Si uno es `desconocido`, no veta.)
3. **Contraparte.** Si las dos están presentes y `!mismaContraparte`, devuelve 0.
4. `J` = máximo de `jaccard(c.palabras, palabras(textoDe(m)))` sobre los mensajes `m` de `p`.
5. `C` = 1 si las dos contrapartes están presentes y coinciden; si no, 0.
6. `H` = 1 si `c.hashes` y `p.hashes` comparten algún SHA-256; si no, 0.
7. Devuelve `min(1, PESO_TEXTO·J + PESO_CONTRAPARTE·C + PESO_ADJUNTO·H)` redondeado a 3 decimales.

Decisión según Q3: `>= UMBRAL_FUSION` fusiona; `>= UMBRAL_REVISION` marca posible duplicado; menos, pedido nuevo sin marca.

**Por qué estos valores (prototipo propio, Node 26, `palabras` con la lista de stopwords de §5.2).** Jaccard medido: duplicado correo + chat 0,50; duplicado entre solicitantes 0,55; misma contraparte con otro propósito 0,27; misma frase con otra contraparte 0,56. Con estos pesos: duplicados 0,55 y 0,575 (fusionan); otro propósito 0,435 (zona gris); otra contraparte 0 por veto (el texto solo la habría fusionado, por eso el veto). Un reenvío corto con el mismo PDF y la misma contraparte da al menos 0,5. Los valores se recalibran con la bandeja de demo (última tarea) y quedan pendientes de validar con mensajes reales (`docs/decisiones.md`).

### 5.7 Asociación (`src/asociar.ts`)

```ts
export const PATRON_ID: RegExp;   // /\bP-\d{4}\b/gi
export function asociar(m: MensajeEntrante, pedidos: readonly VistaPedido[]): Asociacion;
```

Orden (la primera que aplica gana):

1. **Hilo.** Primer pedido (en orden de creación) con un mensaje cuyo `idOrigen` esté en `m.hiloOrigen` **y** con `m.remitente` entre sus solicitantes → `{ clase: 'existente', motivo: 'hilo', confianza: 1 }`.
2. **ID en asunto o texto.** Por cada coincidencia de `PATRON_ID` en `m.asunto` y después en `m.cuerpo` (en mayúsculas), el primer ID que exista **y** tenga a `m.remitente` entre sus solicitantes → `motivo: 'id_en_asunto'`, confianza 1. IDs inexistentes o ajenos se ignoran.
3. **Duplicado.** `c = candidatoDe(m)`; se calcula `confianzaDuplicado(c, p)` para cada pedido y se toma la mayor (empate: el pedido creado antes). Si `>= UMBRAL_FUSION` → `existente` con `motivo: 'duplicado'`. Si `>= UMBRAL_REVISION` → `{ clase: 'nuevo', posibleDuplicado: { candidato, confianza } }`. Si no → `{ clase: 'nuevo' }`.

Los pasos 1 y 2 exigen que el remitente ya sea solicitante (CA-14). El paso 3 no: es el que permite sumar solicitantes (Q4).

### 5.8 Orquestación (`src/intake.ts`)

```ts
export function formatearId(n: number): string;   // 1 → 'P-0001'
export function procesarBandeja(mensajes: readonly MensajeEntrante[]): ResultadoIntake;
```

Estado local (único dueño): `pedidos: Pedido[]`, `mensajesPorId: Map<string, MensajeEntrante>`, `siguiente: number`, `derivados: Set<string>` y los arrays de salida. Antes de procesar, copia y ordena los mensajes por `recibidoEn` y luego `idOrigen`. Si un `idOrigen` ya se procesó, el mensaje se ignora (no genera eventos). Por cada mensaje arma las `VistaPedido` (contraparte = `campos.contraparte`; hashes de `adjuntos`), llama a `asociar` y aplica:

**Pedido nuevo.** `tipo = clasificar(textoDe(m))`; `campos = extraerCampos(textoDe(m))`; adjuntos sin repetir hash; `faltantes = camposFaltantes(...)`. Eventos en este orden: `pedido_creado` {idOrigen, canal, tipo, solicitante}; si hay posible duplicado, `posible_duplicado` {idOrigen, candidato, confianza} y una entrada en `posiblesDuplicados`; si hay faltantes, estado `incompleto`, `pedido_incompleto` {campos: faltantes} y un `Aviso` por solicitante; si no hay faltantes, estado `recibido`, una `Derivacion` y `derivado_a_triage` {tipo}.

**Pedido existente.**
1. Agrega `idOrigen` a `mensajes`, suma adjuntos nuevos (por hash), registra la `Fusion` y emite `mensaje_asociado` {idOrigen, canal, motivo, confianza}.
2. Si `motivo === 'duplicado'` y el remitente no es solicitante: lo agrega al final y emite `solicitante_agregado` {solicitante, motivo, confianza}.
3. Guarda `antes = faltantes`. Si `tipo === 'desconocido'`, reclasifica con el texto de todos los mensajes del pedido unido por `\n`; si sale un tipo conocido, lo fija.
4. Por cada campo de `extraerCampos(textoDe(m))` que el pedido no tenga, lo agrega (nunca pisa).
5. Recalcula `faltantes`. `completados` = los de `antes` que ya no están; si hay alguno, `datos_completados` {idOrigen, motivo, campos: completados}.
6. Sin faltantes: estado `recibido`; si el pedido no está en `derivados`, `Derivacion` + `derivado_a_triage`. Con faltantes: estado `incompleto`; si la lista cambió respecto de `antes`, `pedido_incompleto` + un aviso por solicitante.

`en` de todo evento, aviso y derivación = `m.recibidoEn`. Texto fijo del aviso:

```ts
`Pedido ${id}: faltan datos (${faltantes.join(', ')}). Responda en este mismo hilo o incluya ${id} en el asunto o el texto.`
```

### 5.9 Evaluación (`src/evaluar.ts`)

```ts
export function evaluar(r: ResultadoIntake, errores: readonly ErrorLectura[], e: Esperado): Evaluacion;
export function metrica(vp: number, fp: number, fn: number): Metrica;   // denominador 0 → 1
```

- Emparejamiento: un pedido obtenido corresponde al esperado con el mismo origen (`pedido.mensajes[0]` = el `idOrigen` con motivo `origen`).
- **Duplicados**: obtenidos = pares (`idOrigen`, origen del pedido destino) de las `fusiones` con motivo `duplicado`; esperados = pares (mensaje con motivo `duplicado`, origen de su pedido). VP = intersección; FP = obtenidos − esperados; FN = esperados − obtenidos.
- **Posibles duplicados**: pares (`idOrigen`, origen del candidato) contra `esperado.posiblesDuplicados`.
- **Faltantes al ingresar**: obtenidos = pares (origen, campo) tomados del primer `pedido_incompleto` de cada pedido; esperados = pares de `faltantesAlIngresar`.
- **Pedidos**: un `Diferencia` por cada esperado sin pedido (`problema: 'falta pedido'`), cada obtenido sin esperado (`'pedido sobrante'`) y cada par cuyo `tipo`, `estado`, `solicitantes` (mismo orden) o `faltantes` no coincidan (por ejemplo `'tipo: esperado nda, obtenido desconocido'`).
- **Errores de lectura**: coincidencia por (`archivo`, `motivo`).

### 5.10 Resumen y CLI

```ts
// src/resumen.ts
export function resumen(reporte: Reporte): string;

// src/cli.ts
// uso: node src/cli.ts <bandeja> [--salida <archivo>]
```

- `resumen` solo usa cantidades, IDs, tipos, estados, motivos, nombres de campos, nombres de archivo de la bandeja y métricas. Con 0 mensajes incluye la línea `0 mensajes, 0 pedidos`. Sin evaluación, `Sin esperado.json: no se evalúa`.
- `cli.ts`: `parseArgs` de `node:util`; `leerBandeja` → `procesarBandeja` → `evaluar` (si hay esperado) → arma `Reporte` → imprime `resumen` en stdout → si hay `--salida`, escribe el JSON. Sin argumento de bandeja o con `BandejaInvalida`: mensaje en stderr con la ruta y código 1. Si no, código 0 (los errores de lectura no cambian el código).

## 6. Seguridad y privacidad

- **Sin contenido en salidas transversales.** `DetalleEvento` es una lista cerrada de claves; `Aviso` solo tiene ID, destinatario, canal, nombres de campos y un texto fijo; `ErrorLectura` solo archivo y motivo; `Diferencia` y el resumen solo IDs, tipos, estados, emails y nombres de campos. CA-22 lo verifica con la bandeja de demo.
- **Adjuntos**: se guarda nombre saneado, tipo, tamaño y hash; el contenido se descarta después de calcular el hash.
- **Acceso por ID o hilo**: solo para quien ya es solicitante (CA-14). Sumar un solicitante solo pasa por duplicado con confianza alta y queda trazado en `solicitante_agregado` (Q4).
- **Sin red**: el Intake solo lee archivos locales; `postal-mime` no hace llamadas. No se manda contenido a servicios externos.
- **Entrada no confiable**: los `.eml` y `.json` se tratan como datos; no se evalúa nada de su contenido. Las expresiones regulares no tienen cuantificadores anidados sobre el mismo grupo para evitar backtracking excesivo; los patrones de §5.3 limitan largos.
- **Datos ficticios**: la bandeja usa solo `empresa.test` y razones sociales inventadas.

## 7. Migraciones

No aplica: no hay persistencia; todo vive en memoria durante la corrida. No hay código anterior con el cual mantener compatibilidad.

## 8. Archivos a crear o tocar

Todos nuevos, dentro de `intake/` (§2.1), más la actualización de `intake/README.md`. No se tocan otras carpetas del repo.

## 9. Criterios de aceptación y tests

Tests en `intake/test/`, con `node:test`. `test/ayudas.ts` exporta `mensaje(parcial)` para armar `MensajeEntrante` en memoria. Los tests de correo arman los `.eml` como strings dentro del test; los de bandeja y CLI usan carpetas temporales (`fs.mkdtemp` en `os.tmpdir()`).

| CA | Test | Tipo |
|---|---|---|
| CA-1 | `test/lectores/correo.test.ts` · «lee remitente, fecha, Message-ID, hilo, texto y adjunto con hash» | unitario |
| CA-2 | `test/lectores/correo.test.ts` · «sin From / sin Date / inválido lanza el motivo»; «sin Message-ID usa eml:<archivo>»; `test/bandeja.test.ts` · «un archivo con error no frena el resto» | unitario |
| CA-3 | `test/lectores/chat.test.ts` · «lee id, hilo, fecha y adjuntos con hash» | unitario |
| CA-4 | `test/lectores/chat.test.ts` · «traduce el autor con el directorio» | unitario |
| CA-5 | `test/lectores/chat.test.ts` · «autor desconocido / JSON inválido / campo faltante»; `test/bandeja.test.ts` · «registra el error con archivo relativo» | unitario |
| CA-6 | `test/cli.test.ts` · «bandeja vacía: código 0 y 0 pedidos»; «ruta inexistente o sin directorio: código 1» | E2E (proceso) |
| CA-7 | `test/intake.test.ts` · «mensaje nuevo crea P-0001 con solicitante y pedido_creado» | unitario |
| CA-8 | `test/clasificar.test.ts` · «reconoce nda, proveedor y revisión» | unitario |
| CA-9 | `test/clasificar.test.ts` · «sin señales o empate → desconocido»; `test/intake.test.ts` · «desconocido queda incompleto con faltante tipo y aviso» | unitario |
| CA-10 | `test/extraer.test.ts` · «etiquetas y patrones por campo»; `test/validar.test.ts` · «faltantes en orden por tipo, documento_adjunto por cantidad» | unitario |
| CA-11 | `test/intake.test.ts` · «incompleto emite pedido_incompleto y aviso solo con ID y nombres de campos» | unitario |
| CA-12 | `test/asociar.test.ts` · «asocia por In-Reply-To/References y por hilo de chat»; `test/intake.test.ts` · «respuesta en hilo completa, datos_completados y deriva» | unitario |
| CA-13 | `test/asociar.test.ts` · «asocia por ID en asunto o texto; ID inexistente se ignora» | unitario |
| CA-14 | `test/asociar.test.ts` · «hilo o ID de un no solicitante no asocia»; `test/intake.test.ts` · «no suma solicitante por ID» | unitario |
| CA-15 | `test/intake.test.ts` · «no pisa campos»; «aviso solo si cambian faltantes»; «reclasifica desconocido y no cambia un tipo conocido» | unitario |
| CA-16 | `test/similitud.test.ts` · «correo + chat del mismo pedido ≥ UMBRAL_FUSION»; `test/intake.test.ts` · «fusiona sin crear pedido» | unitario |
| CA-17 | `test/intake.test.ts` · «duplicado de otro solicitante lo suma y emite solicitante_agregado» | unitario |
| CA-18 | `test/similitud.test.ts` · «misma contraparte, otro propósito en zona gris»; `test/intake.test.ts` · «zona gris crea pedido y posible_duplicado» | unitario |
| CA-19 | `test/similitud.test.ts` · «otra contraparte / otro tipo / fuera de ventana → 0» | unitario |
| CA-20 | `test/intake.test.ts` · «completo deriva una sola vez aunque se fusionen más mensajes» | unitario |
| CA-21 | `test/intake.test.ts` · «eventos con actor intake, fecha del mensaje y claves de detalle permitidas» | unitario |
| CA-22 | `test/privacidad.test.ts` · «eventos, avisos, errores y resumen sin asunto, cuerpo, adjuntos ni valores de campos» (bandeja de demo) | E2E (escenario) |
| CA-23 | `test/evaluar.test.ts` · «VP/FP/FN, precisión y recall; denominador 0 → 1; diferencias» | unitario |
| CA-24 | `test/escenario.test.ts` · «bandeja de demo coincide con esperado.json, métricas de duplicados = 1»; `test/cli.test.ts` · «npm start imprime resumen y --salida escribe el reporte» | E2E (escenario y proceso) |

Verificación global, dentro de `intake/`: `npm install && npm run typecheck && npm test && npm start`.
