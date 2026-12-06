# Legales · circuito de pedidos de contratos

Propuesta para ordenar cómo el equipo de Legales recibe y gestiona pedidos de contratos (NDA, contratos con proveedores, revisiones de documentos) que llegan de Compras y Comercial.

**Objetivo:** atender el doble de pedidos con las mismas cuatro personas, sin perder el seguimiento ni bajar la calidad de la revisión, y sin exponer contratos a quien no corresponde.

> Estado: **primera revisión del modelo** (diagrama y decisiones). El código de las piezas todavía no está.

![Diagrama del circuito](docs/diagrama/legales-circuito.png)

## Qué resuelve

| Problema | Cómo lo aborda el diseño |
|---|---|
| Los pedidos llegan por correo y por chat, sin un lugar único | El Intake unifica todo en un pedido con ID; el Gestor de pedidos es la fuente única de verdad |
| A veces falta información para empezar | Campos mínimos por tipo de pedido; si faltan, el pedido queda «Incompleto» y vuelve al solicitante con el mismo ID |
| El mismo pedido llega por dos canales y se trabaja en dos versiones | Detección y fusión de duplicados; una sola versión vigente por pedido en el repositorio |
| «¿En qué quedó mi contrato?» obliga a reconstruir todo | Consulta de estado self-service a través de la API de permisos |
| Un pedido habitual se vuelve complejo | Transición explícita «escala» de plantilla a revisión especializada |
| Hay contratos que no debe ver toda la empresa | Acceso por pedido decidido en el servidor; ver el estado no da acceso al contenido |

## Piezas

| Pieza | Qué es | Estado |
|---|---|---|
| Intake | Módulo de la aplicación de pedidos. Lee **solo** el buzón dedicado `legales@` y el canal de chat de Legales, normaliza, identifica el tipo, valida campos mínimos, detecta duplicados y asigna ID | Pieza elegida para construir · pendiente ([`intake/`](intake/)) |
| Triage | Módulo. Con el pedido y su tipo decide la ruta: plantilla, redacción o revisión especializada | Mock sin estado en [app/src/triage/](app/src/triage/) (#21) |
| Gestor de pedidos | Módulo. Estado, quién lo tomó, qué falta, una cola por ruta, link al documento vigente | Mock sin estado en [app/src/gestor/](app/src/gestor/) (#21) |
| API de permisos | Servicio aparte, gestionado por 021. `GET /pedidos/{id}/estado` con autorización del lado del servidor | Obligatoria · hecha: `cd api-permisos && npm start` ([`api-permisos/`](api-permisos/)) |
| Repositorio de documentos | Sistema existente y aprobado. Una versión vigente por pedido, sin enlaces públicos | Se integra, no se construye |
| Notificaciones, auditoría, métricas | Módulos transversales. Reciben eventos, nunca el contenido del contrato | Hecho en la app, en memoria ([`metricas/`](metricas/)) |

## Estructura del repo

```
docs/
  decisiones.md              decisiones, supuestos y alcance de la v1
  diagrama/
    legales-circuito.excalidraw   fuente editable del diagrama
    legales-circuito.png          imagen para leer en GitHub
    generar_diagrama.py           genera el .excalidraw desde código
    construir_visor.py            arma un visor HTML editable
app/             aplicación de pedidos: un paquete, un módulo por carpeta
  src/contrato/      tipos, reglas y datos ficticios que importan todos los módulos (#20)
  src/triage/        ruta de cada pedido derivado, reglas en una tabla, mock sin estado (#21)
  src/gestor/        estado, colas, responsable, qué falta y documento vigente, mock sin estado (#21)
  src/lectura/       lector común de hechos (#23)
  src/notificaciones/   bandeja de salida ficticia (#23)
  src/auditoria/     solo agregar (#23)
  src/metricas/      indicadores (#23)
intake/          pieza a construir (2)
api-permisos/    API de permisos obligatoria (3): paquete aparte que importa app/src/contrato (#22)
front/           front de pedidos: paquete aparte (#24, pendiente)
metricas/        cómo sabemos si funciona (4)
```

## Ver y editar el diagrama

- **En excalidraw.com:** menú → Abrir → `docs/diagrama/legales-circuito.excalidraw`.
- **Visor local:**

  ```bash
  cd docs/diagrama
  python3 generar_diagrama.py legales-circuito.excalidraw   # opcional: regenerar desde el código
  python3 construir_visor.py legales-circuito.excalidraw legales-circuito.html
  open legales-circuito.html
  ```

  El visor corre en tu navegador y solo baja la librería de Excalidraw de un CDN.

## Cómo se trabaja

Los issues se parten y se resuelven con [rstack](https://github.com/ram4-dev/pstack/tree/main/rstack). Labels, comandos de verificación y reglas del repo: [`docs/issue-workflow.md`](docs/issue-workflow.md).

## Próximos pasos

1. API de permisos: endpoint de lectura con usuarios, pedidos y permisos ficticios en memoria, y las dos pruebas (autorizada y no autorizada).
2. Intake: set de mensajes ficticios de correo y chat con duplicados y faltantes, y una medición de qué tan bien los detecta.
3. Métricas: tomar la línea de base con el circuito actual y revisar los indicadores pendientes de [`metricas/README.md`](metricas/README.md).
