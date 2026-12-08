# Contrato entre app y la API de permisos

Paquete neutro: lo importan los dos servicios y no importa a ninguno. Tiene solo lo que viaja entre ellos:

- **Rutas internas**: `RUTA_VISIBLES`, `RUTA_ACCESO`, `RUTA_CAMPOS`, `RUTA_HECHOS` y `RUTA_PERSONAS`, más `TOPE_CONSULTA`.
- **Firma**: `firmarPedido` y `verificarFirma` (v1, para los `GET`), `firmarConCuerpo` y `verificarFirmaConCuerpo` (v2, para los `POST`), `CABECERA_FIRMA`, `VENTANA_FIRMA_S` y `ENTORNO_SECRETO`.
- **Forma de cada pregunta y respuesta**, con su validador clave por clave: `consultaVisibles`, `consultaAcceso`, `consultaCampos` (las valida permisos), `respuestaVisibles`, `respuestaAcceso`, `respuestaCampos`, `respuestaPersonas` y `lecturaHechosPermisos` (las valida app).
- **Los tipos que esas formas usan**: `FichaEstado`, `CampoVisible`, `RolSobrePedido`, `DecisionVisible`, `Acceso`, `Usuario` y sus roles, `HechoPermisos`, los estados del pedido, los faltantes, las tareas de Legales y el formato del cursor (`cursor`, `numeroDeCursor`).

Lo que no está acá, a propósito:

- Las reglas de permisos (`QUE_VE`, `rolSobre`, `camposVisibles`) y el registro de personas viven solo en `api-permisos/`.
- El cliente HTTP (`llamarInterno`, `decisorHttp`, `fuenteHechosHttp`, `leerPersonas`) y lo que hace app cuando permisos falla viven en `app/src/contrato/cliente-permisos.ts`.

## Cómo se importa

Por ruta relativa y con extensión, desde un paquete con `"type": "module"`:

```ts
import { RUTA_CAMPOS, consultaCampos } from '../../contrato/src/index.ts';
```

## Comandos

Desde `contrato/`: `npm ci`, `npm run typecheck` y `npm test`. Los tests verifican que `src` no importe nada fuera de su carpeta ni tenga reglas de permisos o un cliente HTTP.
