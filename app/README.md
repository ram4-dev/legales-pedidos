# app

`app/` es la aplicación de pedidos de Legales. Hoy tiene el contrato (`src/contrato/`: los tipos, las reglas y los datos ficticios que importan todos los módulos), el Triage (`src/triage/`, mock sin estado) y el Gestor de pedidos (`src/gestor/`, en memoria y con mocks sin estado para tests), el lector común de hechos (`src/lectura/`) y los módulos transversales de #23 (`src/notificaciones/`, `src/auditoria/`, `src/metricas/`). Cada módulo nuevo va en su carpeta de `src/`.

## Comandos

```bash
cd app
npm ci
npm run typecheck
npm test
```

## Qué exporta el contrato

`src/contrato/index.ts` re-exporta todo:

- **Vocabulario y usuarios**: canales, tipos de pedido, estados del Intake y del Gestor, rutas, faltantes, áreas, roles (`solicitante`, `legales`, `empleado` y `admin`, con `esAdmin`) y `Usuario`.
- **Hechos**: `HechoIntake`, `HechoGestor` y `HechoPermisos`, la interfaz `FuenteHechos<H>` con `leerDesde(cursor)`, y `cursor`/`numeroDeCursor` para el formato del cursor. Los hechos nunca llevan contenido.
- **Gestor**: `decidir` (función pura de transición e idempotencia por `requestId`), `huellaDe`, `ComandoGestor`, `PedidoGestor` y la interfaz `Gestor`.
- **Permisos**: `QUE_VE`, `rolSobre`, `camposVisibles`, `LecturaEstado` y `LecturaContenido` (con `DetallePedido`, `ContenidoPedido` y `AdjuntoVisible`: el contenido que solo ve quien tomó el pedido).
- **Documentos**: `RepositorioDocumentos`, `VersionDocumento` y `linkInterno`.
- **Datos ficticios** (11 usuarios, con el admin `irene`): `USUARIOS`, `usuarioPorId`, `contextoFicticio`, `FICHAS` y `HECHOS_EJEMPLO`, todos con correos `empresa.test`.

## Triage (`src/triage/`)

Es un mock sin estado: una consulta a una tabla a partir del input, con datos ficticios fijos.

`comandosDeTriage(hecho)` traduce un hecho `derivado_a_triage` del Intake en dos comandos del Gestor: `ingresar` y `asignar_ruta`. Cualquier otro hecho da una lista vacía. Las reglas son un supuesto a validar con Legales y se cambian en `CRITERIOS_POR_TIPO`:

| Tipo | Plantilla aprobada | Cambios de la contraparte | Revisión especializada | Ruta |
|---|---|---|---|---|
| `nda` | sí | no | no | `plantilla` |
| `proveedor` | no | no | no | `redaccion` |
| `revision_documento` | no | sí | sí | `revision_especializada` |

## Despacho (`src/despacho/`)

`comandosDeDespacho(pedidos, usuarios?)` es puro y sin estado. Por cada pedido del Gestor que está en una ruta sin responsable (recién derivado por el Triage o escalado), devuelve un `tomar` a nombre de la persona de Legales de esa tarea con menos pedidos activos (en ruta o listos para entregar; los completados no cuentan). Si empatan, va la primera de `USUARIOS`. El `requestId` es `despacho:<pedido>:<estado>`, así que repetir el despacho no asigna dos veces. Si nadie tiene esa tarea, el pedido queda sin responsable. Es un punto de partida: el dispatcher real (disponibilidad, especialidad, prioridad) lo reemplaza.

## Gestor (`src/gestor/`)

Hay dos versiones del Gestor.

**En memoria** (`memoria.ts`, la que usa `front/`): `crearGestorEnMemoria` y `crearRepositorioEnMemoria` guardan pedidos, hechos y versiones en el proceso, aplican `decidir` (transiciones, idempotencia por `requestId`) y se pierden al reiniciar.

**Mocks sin estado** (para tests): `crearGestor` y `crearRepositorioMock` siguen como mocks sin estado: responden con el input o con datos ficticios fijos, y nada se guarda entre llamadas. El Triage también es un mock sin estado.

```ts
const g = crearGestor({ ahora: () => new Date().toISOString() });
```

- `ejecutar(comando)` siempre devuelve `aplicado`, con el pedido y el hecho armados a partir del comando.
- `cola(ruta)` devuelve una lista fija de pedidos ficticios por ruta.
- `ficha(id)` devuelve la ficha de `FICHAS` con ese id, o `undefined`.
- `leerDesde(cursor)` devuelve los hechos del Gestor de `HECHOS_EJEMPLO` con `null` y una lista vacía con otro cursor.
- `crearRepositorioMock()` (`documentos.ts`) implementa `RepositorioDocumentos` sin guardar: sube la versión 1 con el input y lee datos ficticios fijos.

## Cómo lo importa un paquete hermano

Un paquete hermano (`api-permisos/`, `front/`) con `"type": "module"` en su `package.json` lo importa por ruta relativa y con extensión:

```ts
import { decidir } from '../../app/src/contrato/index.ts';
```

`npm ci` en la carpeta del paquete alcanza para importar el contrato: no necesita `app/node_modules`. Importar el Intake (`app/src/intake/`) sí lo necesita: usa `postal-mime`, que se instala con `cd app && npm ci`.

## Notificaciones, auditoría y métricas

Los tres módulos de #23 reciben las fuentes de hechos (`FuenteHechos`) y exponen `sincronizar()`:

```ts
import { crearNotificaciones } from './src/notificaciones/index.ts';
import { crearAuditoria } from './src/auditoria/index.ts';
import { crearMetricas } from './src/metricas/index.ts';

const notificaciones = crearNotificaciones({ intake, gestor });   // lee intake y gestor
const auditoria = crearAuditoria({ intake, gestor, permisos });   // lee los tres orígenes
const metricas = crearMetricas({ intake, gestor, permisos });     // lee los tres orígenes

await notificaciones.sincronizar();   // { clase: 'ok', nuevos }
notificaciones.bandeja();             // qué se le avisaría a quién
await auditoria.sincronizar();
auditoria.entradas({ pedidoId: 'P-0001' });
await metricas.sincronizar();
metricas.calcular();                  // los indicadores
```

- **`sincronizar()`** lee los hechos nuevos desde el cursor de cada origen, los aplica y recién entonces confirma los cursores. Leer dos veces los mismos hechos no cambia nada (un hecho se cuenta una sola vez), y dos llamadas a la vez comparten la misma lectura.
- **`cursor_invalido` y `hecho_invalido`** no confirman nada: ni los cursores ni los hechos de los otros orígenes. Una fuente que falla deja el estado como estaba.
- **`src/lectura/`** es el lector compartido: funciones puras y sin estado (`leerNuevos`, `claveDeHecho`, `compararHechos`, `unaALaVez`) que usan los tres módulos.
- **Notificaciones**: la bandeja de salida es ficticia. Las notificaciones solo se registran y no envían nada: ni correo ni chat. `redactarAviso(n)` (`src/notificaciones/mensaje.ts`) arma el texto que recibiría el solicitante (`titulo` y `mensaje`): para `faltan_datos`, un renglón por dato con la etiqueta que el Intake lee en la respuesta («Contraparte:», «Propósito:», «Objeto del servicio:», «Plazo:») y, si falta el tipo, las tres opciones. Un `faltan_datos` con `reiterado: true` es la repregunta: el solicitante contestó el pedido de datos y no completó nada, y `redactarAviso` arma «Recibimos tu respuesta, pero todavía nos falta…». La genera el circuito del front, que es quien sabe que el mensaje contestaba ese pedido (el Intake no repregunta: un «gracias» en el hilo no es una respuesta). Una fusión por duplicado (`mensaje_asociado` con motivo `duplicado`) avisa a quien mandó el mensaje con el motivo `duplicado`: «Ya teníamos este pedido como P-0001. Sumamos tu mensaje ahí…», sin contenido. Las fusiones por hilo o por ID no avisan, porque la persona ya respondió en ese pedido. Para `completado`, `redactarAviso(n, adjunto)` nombra el documento que va adjunto a la respuesta («Va adjunto P-0001-v2.»). Usa solo ID, estado y nombres de campo.
- **Auditoría**: solo agrega. No hay editar, borrar ni reemplazar una entrada.
- **Métricas**: calculan los indicadores a partir de los hechos; los que todavía no se pueden calcular están en `PENDIENTES` y en [`../metricas/README.md`](../metricas/README.md).
- **Todo vive en memoria** y se pierde al reiniciar; no hay base de datos.
- **Privacidad**: ninguna salida lleva contenido del contrato (asunto, cuerpo, valores de campos ni adjuntos). Solo ID, estado, quién, qué acción y cuándo; los correos `empresa.test` solo salen como destinatario (`para`) de la bandeja.

## Reglas

- El contrato no importa nada fuera de su carpeta: ni `node:*`, ni paquetes, ni `..`.
- Los módulos de #23 importan solo el contrato y `src/lectura/`; ninguno importa a otro.
- Los hechos nunca llevan contenido (asunto, cuerpo, campos, adjuntos, texto ni `idOrigen`).
- `camposVisibles` vacío equivale a 404: no se distingue «no existe» de «no tenés permiso».
- Solo el responsable actual de un pedido ve su contenido y sus adjuntos.
