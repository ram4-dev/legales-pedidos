---
task: intake-recepcion
type: design-discussion
repo: legales-pedidos
branch: main
sha: c9b337c
---

# Design discussion: Intake

## Summary of change request

Construir el Intake completo en TypeScript: la pieza que convierte mensajes del buzón `legales@` y del canal de chat de Legales en pedidos con ID, tipo y campos validados, que detecta duplicados entre canales y que se puede probar con un set ficticio produciendo un resultado observable.

## Current State

Hoy no hay sistema. Los pedidos llegan por correo y chat, a veces sin la información necesaria, y a veces el mismo pedido llega por los dos canales y dos personas trabajan sobre versiones distintas. El repo solo tiene el diseño de alto nivel y un README del Intake con sus cinco responsabilidades.

## Desired End State

Un comando lee una bandeja ficticia (correos `.eml` y mensajes de chat) y produce:

1. **Pedidos**: cada uno con ID, tipo, solicitantes, campos extraídos, campos faltantes, estado (`recibido`, `incompleto`) y los mensajes que lo componen.
2. **Fusiones**: qué mensajes se unieron a qué pedido y por qué motivo (mismo hilo, respuesta con ID, duplicado entre canales), con la confianza.
3. **Salidas simuladas**: lo que se le pasa al Triage y los avisos al solicitante pidiendo datos faltantes (solo ID y nombres de campos).
4. **Eventos de auditoría**: quién, qué, cuándo y pedido, sin contenido.
5. **Evaluación**: comparación contra un archivo de resultados esperados, con precisión y recall de duplicados y de detección de faltantes.

Se prueba con `node --test` y se ejecuta sin paso de compilación.

## What we're not doing

- Lectura real del buzón o del canal (se simula con archivos).
- Adaptadores específicos de Slack, Google Chat o Teams.
- Triage, Gestor, notificaciones reales y API de permisos (se simulan como salidas).
- Base de datos: todo en memoria durante la ejecución.
- Interfaz gráfica.

## Proposed End State Architecture

### Forma de los datos

```ts
type Canal = 'correo' | 'chat';
type TipoPedido = 'nda' | 'proveedor' | 'revision_documento' | 'desconocido';
type EstadoIntake = 'recibido' | 'incompleto';

interface Adjunto { nombre: string; tipoMime: string; sha256: string; bytes: number }

interface MensajeEntrante {            // salida de los lectores, igual para los dos canales
  canal: Canal;
  idOrigen: string;                    // Message-ID o id del mensaje de chat
  hiloOrigen: string[];                // References/In-Reply-To o id del hilo de chat
  remitente: string;                   // email; el chat se traduce con el directorio
  recibidoEn: string;                  // ISO 8601
  asunto?: string;
  cuerpo: string;
  adjuntos: Adjunto[];
}

interface Pedido {
  id: string;                          // P-0001
  tipo: TipoPedido;
  solicitantes: string[];              // Q4: puede haber más de uno tras una fusión
  estado: EstadoIntake;
  campos: Record<string, string>;      // por ejemplo { contraparte: 'Proveedor Uno S.A.' }
  faltantes: string[];                 // nombres de campos, nunca valores
  mensajes: string[];                  // idOrigen
  adjuntos: Adjunto[];                 // solo metadatos y hash
}

interface Fusion { pedidoId: string; idOrigen: string; motivo: 'hilo' | 'id_en_asunto' | 'duplicado'; confianza: number }

interface EventoAuditoria {
  en: string; actor: 'intake'; pedidoId: string;
  accion: 'pedido_creado' | 'mensaje_asociado' | 'solicitante_agregado' | 'pedido_incompleto' | 'datos_completados' | 'derivado_a_triage' | 'posible_duplicado';
  detalle: Record<string, string | number | string[]>;   // ids, motivos, nombres de campos; nunca cuerpo ni adjuntos
}
```

### Flujo

```mermaid
flowchart LR
  A[bandeja/correo/*.eml] --> L1[lector correo<br/>postal-mime]
  B[bandeja/chat/*.json] --> L2[lector chat<br/>formato propio]
  D[directorio.json] --> L2
  L1 --> M[MensajeEntrante]
  L2 --> M
  M --> AS{¿pertenece a un<br/>pedido existente?}
  AS -- hilo / ID en asunto --> UP[actualiza pedido]
  AS -- duplicado --> UP
  AS -- no --> NEW[pedido nuevo + ID]
  NEW --> TI[identifica tipo]
  TI --> EX[extrae campos]
  UP --> EX
  EX --> VA[valida campos mínimos]
  VA -- faltan --> INC[incompleto<br/>aviso al solicitante]
  VA -- completo --> TR[derivado a Triage]
  NEW & UP & INC & TR --> EV[eventos de auditoría]
```

### Estructura de archivos

```
intake/
  package.json            type: module, scripts test / start / typecheck
  tsconfig.json           noEmit, erasableSyntaxOnly, strict
  src/
    tipos.ts              tipos de arriba
    lectores/correo.ts    .eml → MensajeEntrante
    lectores/chat.ts      JSON de chat → MensajeEntrante
    normalizar.ts         texto: minúsculas, acentos, firmas, citas
    clasificar.ts         tipo de pedido
    extraer.ts            campos por tipo
    validar.ts            campos mínimos por tipo
    asociar.ts            hilo, ID en asunto, duplicados
    intake.ts             orquesta todo, emite eventos
    evaluar.ts            compara contra esperado.json
    cli.ts                node src/cli.ts <bandeja>
  test/                   unitarios + escenario completo
  fixtures/bandeja-demo/  ~20 mensajes ficticios + directorio.json + esperado.json
```

## Decisiones tomadas

| Decisión | Motivo / evidencia |
|---|---|
| Node 26 ejecuta TypeScript directo, sin build | Probado: `node src/t.ts` y `node --test` corren `.ts` sin flags (research). |
| Sin `enum`, parameter properties ni namespaces con valores; `tsconfig` con `erasableSyntaxOnly` | Node los rechaza en modo strip-only (probado). Uniones de strings en su lugar. |
| `typescript` como devDependency solo para `tsc --noEmit` | Node no chequea tipos y la máquina no tiene `tsc`. |
| Tests con `node:test` y `node:assert/strict` | Nativos, corren `.ts` y dan cobertura (probado). Sin dependencias extra. |
| Correo: `.eml` reales parseados con `postal-mime` | 0 deps, MIT-0, con tipos; probado con Node 26: devuelve remitente, encabezados de hilo, texto y adjuntos. Usar `.eml` hace realista la prueba. |
| Chat: formato JSON propio y neutro (autor, canal, hilo, fecha, texto, adjuntos) | El caso no dice qué chat usa la empresa y cada plataforma usa campos distintos (research). Un adaptador por plataforma queda fuera. |
| El autor del chat se traduce a email con un `directorio.json` ficticio | En chat el autor es un ID de plataforma, no un email (research); sin eso no se pueden cruzar canales. |
| Lectura simulada desde carpetas | Lo dice `intake/README.md:25`. |
| Similitud de texto implementada en el repo (normalización + Jaccard sobre palabras + hash de adjuntos) | No hay librería mantenida y tipada que sea estándar (research); la lógica es corta y queda testeable. |
| Asociación a un pedido existente, en este orden: encabezados de hilo o hilo de chat → ID `P-0000` en asunto o texto → detección de duplicado | Los encabezados son estándar (RFC 5322) y el ID se le comunica al solicitante en el aviso. |
| IDs secuenciales `P-0001` en memoria | El caso permite datos en memoria; legibles en la demo. |
| Avisos y eventos solo con ID, motivo y nombres de campos | Regla del caso: sin contenido en notificaciones ni registros. Habrá un test que lo verifique. |
| El Intake no decide la ruta | La decide el Triage (`docs/decisiones.md:11`). |

## Design Questions

_(ninguna abierta)_

## Resolved Design Questions

### Q1 · Cómo identificar el tipo y extraer los campos
**A. Reglas y palabras clave en castellano** — determinista, testeable y sin mandar contenido afuera. Lo que no se reconoce queda `desconocido` e incompleto, y se le pide al solicitante que aclare.

```ts
const SEÑALES: Record<Exclude<TipoPedido, 'desconocido'>, RegExp[]> = {
  nda: [/\bnda\b/, /confidencialidad/],
  proveedor: [/proveedor/, /contrato de (servicio|suministro)/],
  revision_documento: [/revis(ar|ión)/, /nos (mandaron|enviaron)/],
};
// gana el tipo con más señales; empate o cero → 'desconocido'
```
Descartadas: modelo de lenguaje (manda contenido a un servicio no aprobado) y plantilla fija (depende de que cambie cómo escribe la gente).

### Q2 · Campos mínimos de cada tipo
**A. Comunes + por tipo** — supuesto a validar con Legales.

```ts
const CAMPOS_MINIMOS: Record<TipoPedido, string[]> = {
  nda: ['contraparte', 'proposito'],
  proveedor: ['contraparte', 'proposito', 'objeto_servicio', 'plazo'],
  revision_documento: ['contraparte', 'proposito', 'documento_adjunto'],
  desconocido: ['tipo'],
};
```
Descartadas: solo comunes (Legales repregunta) y lista amplia (agrega datos que el caso no menciona, como el valor).

### Q3 · Qué hacer cuando se detecta un duplicado
**A. Fusionar solo con confianza alta; zona gris → «posible duplicado»** para que Legales decida.

```ts
if (confianza >= UMBRAL_FUSION) fusionar(pedido, mensaje);          // evento mensaje_asociado, motivo 'duplicado'
else if (confianza >= UMBRAL_REVISION) marcarPosibleDuplicado(...);  // evento posible_duplicado, crea pedido aparte
else crearPedido(mensaje);
```
Los umbrales se calibran con la bandeja de prueba y quedan como pendiente a validar con mensajes reales. Descartadas: fusionar siempre sobre el umbral y nunca fusionar.

### Q4 · Pedidos iguales de distintos solicitantes
**B. Fusionar y sumar a los dos como solicitantes** (elegida por el usuario, distinta de la recomendada). Se aplica la misma regla de Q3: solo con confianza alta; en la zona gris se marca. La fusión agrega al nuevo solicitante a `solicitantes` y emite `solicitante_agregado`, para que quede trazado quién ganó acceso al estado y por qué.

```ts
if (!pedido.solicitantes.includes(msg.remitente)) {
  pedido.solicitantes.push(msg.remitente);
  emitir({ accion: 'solicitante_agregado', pedidoId: pedido.id, detalle: { solicitante: msg.remitente, motivo: 'duplicado', confianza } });
}
```
Consecuencia: con la API de permisos, ambos solicitantes verán el estado del pedido fusionado (no el contenido). Descartada: no fusionar entre solicitantes distintos y solo marcar.

## Patterns to follow

No hay código previo. Patrones a seguir, verificados con el prototipo:

```ts
// imports con extensión y solo-tipos explícitos (Node strip-only)
import type { MensajeEntrante } from '../tipos.ts';
import PostalMime from 'postal-mime';

// uniones de strings en lugar de enum
type Canal = 'correo' | 'chat';

// test nativo
import { test } from 'node:test';
import assert from 'node:assert/strict';
test('un pedido sin contraparte queda incompleto', () => { /* ... */ });
```
