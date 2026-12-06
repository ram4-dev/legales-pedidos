# app

`app/` es la aplicación de pedidos de Legales. Hoy tiene el contrato (`src/contrato/`: los tipos, las reglas y los datos ficticios que importan todos los módulos), el lector común de hechos (`src/lectura/`) y los módulos transversales de #23 (`src/notificaciones/`, `src/auditoria/`, `src/metricas/`). `triage/` y `gestor/` los suma #21. Cada módulo nuevo va en su carpeta de `src/`.

## Comandos

```bash
cd app
npm ci
npm run typecheck
npm test
```

## Qué exporta el contrato

`src/contrato/index.ts` re-exporta todo:

- **Vocabulario y usuarios**: canales, tipos de pedido, estados del Intake y del Gestor, rutas, faltantes, áreas, roles y `Usuario`.
- **Hechos**: `HechoIntake`, `HechoGestor` y `HechoPermisos`, la interfaz `FuenteHechos<H>` con `leerDesde(cursor)`, y `cursor`/`numeroDeCursor` para el formato del cursor. Los hechos nunca llevan contenido.
- **Gestor**: `decidir` (función pura de transición e idempotencia por `requestId`), `huellaDe`, `ComandoGestor`, `PedidoGestor` y la interfaz `Gestor`.
- **Permisos**: `QUE_VE`, `rolSobre`, `camposVisibles` y `LecturaEstado`.
- **Documentos**: `RepositorioDocumentos`, `VersionDocumento` y `linkInterno`.
- **Datos ficticios**: `USUARIOS`, `usuarioPorId`, `contextoFicticio`, `FICHAS` y `HECHOS_EJEMPLO`, todos con correos `empresa.test`.

## Cómo lo importa un paquete hermano

Un paquete hermano (`intake/`, `api-permisos/`, `front/`) con `"type": "module"` en su `package.json` lo importa por ruta relativa y con extensión:

```ts
import { decidir } from '../../app/src/contrato/index.ts';
```

`cd intake && npm ci` alcanza: el contrato no necesita `app/node_modules`.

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
- **Notificaciones**: la bandeja de salida es ficticia. Las notificaciones solo se registran y no envían nada: ni correo ni chat.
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
