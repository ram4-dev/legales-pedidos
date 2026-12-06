# app

`app/` es la aplicación de pedidos de Legales. Hoy tiene el contrato (`src/contrato/`: los tipos, las reglas y los datos ficticios que importan todos los módulos), el Triage (`src/triage/`) y el Gestor de pedidos (`src/gestor/`). Cada módulo nuevo va en su carpeta de `src/` (`triage/`, `gestor/`, `notificaciones/`, `auditoria/`, `metricas/`).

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

## Triage (`src/triage/`)

Es un mock sin estado: una consulta a una tabla a partir del input, con datos ficticios fijos.

`comandosDeTriage(hecho)` traduce un hecho `derivado_a_triage` del Intake en dos comandos del Gestor: `ingresar` y `asignar_ruta`. Cualquier otro hecho da una lista vacía. Las reglas son un supuesto a validar con Legales y se cambian en `CRITERIOS_POR_TIPO`:

| Tipo | Plantilla aprobada | Cambios de la contraparte | Revisión especializada | Ruta |
|---|---|---|---|---|
| `nda` | sí | no | no | `plantilla` |
| `proveedor` | no | no | no | `redaccion` |
| `revision_documento` | no | sí | sí | `revision_especializada` |

## Gestor (`src/gestor/`)

El Triage y el Gestor son **mocks sin estado**: responden con el input o con datos ficticios fijos, y nada se guarda entre llamadas. La lógica real (estado, validaciones, idempotencia) queda pendiente.

```ts
const g = crearGestor({ ahora: () => new Date().toISOString() });
```

- `ejecutar(comando)` siempre devuelve `aplicado`, con el pedido y el hecho armados a partir del comando.
- `cola(ruta)` devuelve una lista fija de pedidos ficticios por ruta.
- `ficha(id)` devuelve la ficha de `FICHAS` con ese id, o `undefined`.
- `leerDesde(cursor)` devuelve los hechos del Gestor de `HECHOS_EJEMPLO` con `null` y una lista vacía con otro cursor.
- `crearRepositorioMock()` (`documentos.ts`) implementa `RepositorioDocumentos` sin guardar: sube la versión 1 con el input y lee datos ficticios fijos.

## Cómo lo importa un paquete hermano

Un paquete hermano (`intake/`, `api-permisos/`, `front/`) con `"type": "module"` en su `package.json` lo importa por ruta relativa y con extensión:

```ts
import { decidir } from '../../app/src/contrato/index.ts';
```

`cd intake && npm ci` alcanza: el contrato no necesita `app/node_modules`.

## Reglas

- El contrato no importa nada fuera de su carpeta: ni `node:*`, ni paquetes, ni `..`.
- Los hechos nunca llevan contenido (asunto, cuerpo, campos, adjuntos, texto ni `idOrigen`).
- `camposVisibles` vacío equivale a 404: no se distingue «no existe» de «no tenés permiso».
- Solo el responsable actual de un pedido ve su contenido y sus adjuntos.
