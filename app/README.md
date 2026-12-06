# app

`app/` es la aplicación de pedidos de Legales. Hoy solo tiene el contrato (`src/contrato/`): los tipos, las reglas y los datos ficticios que importan todos los módulos. Cada módulo nuevo va en su carpeta de `src/` (`triage/`, `gestor/`, `notificaciones/`, `auditoria/`, `metricas/`).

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

## Reglas

- El contrato no importa nada fuera de su carpeta: ni `node:*`, ni paquetes, ni `..`.
- Los hechos nunca llevan contenido (asunto, cuerpo, campos, adjuntos, texto ni `idOrigen`).
- `camposVisibles` vacío equivale a 404: no se distingue «no existe» de «no tenés permiso».
- Solo el responsable actual de un pedido ve su contenido y sus adjuntos.
