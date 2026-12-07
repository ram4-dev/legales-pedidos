# #32 API de permisos · servicio propio que lee los pedidos de app por HTTP

## Problema
La API de permisos tiene que ser un servicio aparte que decide la autorización en el servidor (`docs/decisiones.md`). Hoy, levantada sola (`api-permisos/src/main.ts`), lee fichas ficticias (`FICHAS`) y no ve los pedidos reales; con datos reales solo funciona montada adentro del proceso del front (`front/src/servidor/http.ts:190` y `:268`, decisión D7 de #24). Su registro de accesos vive en memoria del front y Auditoría y Métricas lo leen en el mismo proceso.

## Resultado esperado
La API de permisos corre como servicio propio y lee los pedidos reales del servicio app por HTTP:
- obtiene la ficha (`FichaEstado`) y el detalle (`DetallePedido`) de un pedido de unos endpoints internos de app, definidos por un contrato en código;
- expone sus hechos de acceso (`HechoPermisos`) en un endpoint interno, para que Auditoría y Métricas de app los lean con un cursor;
- los endpoints internos (los de app y el suyo) no aceptan pedidos sin un secreto compartido entre servicios.

El servicio app todavía no existe (lo crea otro issue): acá se prueba contra un servidor falso que cumple el contrato.

## Criterios de aceptación
- [ ] **Contrato como código** en `app/src/contrato/` (archivo nuevo): rutas de los endpoints internos de app (ficha y detalle por ID) y de permisos (hechos desde un cursor), forma de las respuestas, el header del secreto y cómo se representa «no existe». Estados y errores como uniones de tipos, sin `any` ni `TODO`. Tests que fijan sus reglas.
- [ ] En `api-permisos/`: implementaciones HTTP de `LecturaEstado` y `LecturaContenido` contra app, y `main.ts` que las usa con la URL de app y el secreto por variables de entorno. Sin URL o sin secreto, el proceso no arranca y lo dice en stderr (texto fijo).
- [ ] Si app no responde, tarda de más o devuelve algo que no cumple el contrato: 404 de siempre (mismo status, cuerpo y headers) y aviso fijo en stderr. Nunca un 5xx ni un cuerpo distinto que revele el error.
- [ ] Endpoint interno de hechos: devuelve los `HechoPermisos` desde un cursor (`RegistroAccesos.leerDesde`), solo con el secreto; sin él o con uno incorrecto, 404 igual a cualquier otro. Más un cliente HTTP que implementa `FuenteHechos<HechoPermisos>`, para que app lo use.
- [ ] El secreto se compara en tiempo constante y nunca se escribe en logs ni en respuestas.
- [ ] Los endpoints públicos no cambian: `GET /pedidos/{id}/estado` y `GET /pedidos/{id}` dan las mismas respuestas que hoy con los mismos datos (los tests actuales siguen pasando). `X-User` sigue siendo la identidad simulada.
- [ ] `crearManejador(deps)` sigue funcionando con dependencias en memoria, para que el front actual no se rompa hasta que el issue del servicio app lo reemplace.
- [ ] Un E2E levanta la API de permisos real contra un app falso por HTTP y verifica: solicitante 200 sin contenido, responsable 200 con contenido, otro empleado 404, app caído 404, hechos con secreto sí y sin secreto 404.
- [ ] `api-permisos/README.md` dice cómo levantarla con app.

## Módulos y estado
Le pertenece: `api-permisos/` (incluido el registro de accesos, del que es dueña) y el archivo nuevo del contrato entre servicios en `app/src/contrato/` con sus tests.
No toca: `front/`, el README raíz, `docs/issue-workflow.md` ni `app/package.json` (cambian en otro issue que corre en paralelo). No implementa los endpoints internos de app: los implementa el issue del servicio app sobre este contrato.

## Contexto
- Decisión del dueño (2026-12-07): tres servicios separados; la API de permisos es la única que decide quién ve qué (consultas por lote en un issue posterior).
- Interfaces inyectables que ya existen: `LecturaEstado`, `LecturaContenido` (`app/src/contrato/permisos.ts`) y `Dependencias` (`api-permisos/src/consulta.ts`). Hoy, si la lectura falla, ya se responde 404 (`consulta.ts`, `autorizar`).
- Riesgo alto según el perfil: permisos y autorización.

Depende de: ninguno

