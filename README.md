# Legales · circuito de pedidos de contratos

Propuesta para ordenar cómo el equipo de Legales recibe y gestiona pedidos de contratos (NDA, contratos con proveedores, revisiones de documentos) que llegan de Compras y Comercial.

**Objetivo:** atender el doble de pedidos con las mismas cuatro personas, sin perder el seguimiento ni bajar la calidad de la revisión, y sin exponer contratos a quien no corresponde.

> Estado: **modelo y primera versión ejecutable**. El Intake, el Gestor en memoria, el servicio app, la API de permisos y el front están construidos y se recorren de punta a punta con datos ficticios (ver [Cómo levantarlo](#cómo-levantarlo)). Son tres procesos: app, la API de permisos y el front.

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
| Intake | Módulo de la aplicación de pedidos. Lee **solo** el buzón dedicado `legales@` y el canal de chat de Legales, normaliza, identifica el tipo, valida campos mínimos, detecta duplicados y asigna ID | Hecho: `cd app && npm run demo-intake` ([`app/src/intake/`](app/src/intake/)) |
| Triage | Módulo. Con el pedido y su tipo decide la ruta: plantilla, redacción o revisión especializada | Mock sin estado en [app/src/triage/](app/src/triage/) (#21) |
| Despacho | Módulo. Asigna responsable a cada pedido que queda en una ruta sin nadie: la persona de esa tarea con menos pedidos activos. Legales no elige ni toma pedidos | Mínimo, sin estado, en [app/src/despacho/](app/src/despacho/); el dispatcher real lo reemplaza |
| Gestor de pedidos | Módulo. Estado, responsable (lo asigna el Despacho), qué falta, link al documento vigente | En memoria en [app/src/gestor/](app/src/gestor/) (`crearGestorEnMemoria`, #24); mocks sin estado de #21 para tests |
| API de permisos | Servicio aparte e interno, gestionado por 021. Decide en el servidor qué ve cada usuario de cada pedido: app le pregunta por HTTP firmado, con las fichas en la pregunta, y ella responde solo la decisión y deja el hecho de acceso. No tiene rutas públicas ni le pide nada a app | Obligatoria · hecha: `cd api-permisos && npm start` ([`api-permisos/`](api-permisos/)) |
| Servicio app | Un servidor HTTP con el circuito y su estado: conecta Intake, Triage, Despacho, Gestor, avisos, auditoría y métricas, atiende `/api/*` y las consultas `GET /pedidos/{id}/estado` y `GET /pedidos/{id}` (contenido solo para quien tomó el pedido), preguntándole a la API de permisos qué ve cada uno | Hecho, en memoria: [`app/src/servidor/`](app/src/servidor/) (lo levanta `cd front && npm start`) |
| Front | La interfaz, con una pantalla por rol e identidades ficticias. Hace de proxy en el mismo origen: `/api/*` y `/pedidos/*` van a app. No tiene estado ni reglas | Hecho: `cd front && npm start` levanta los tres servicios ([`front/`](front/)) |
| Repositorio de documentos | Sistema existente y aprobado. Una versión vigente por pedido, sin enlaces públicos | Se integra, no se construye |
| Notificaciones, auditoría, métricas | Módulos transversales. Reciben eventos, nunca el contenido del contrato | Hecho en la app, en memoria ([`metricas/`](metricas/)) |

## Cómo levantarlo

Hace falta Node 26 o más nuevo. Una vez, en cada paquete:

```bash
cd app && npm ci && cd ..
cd api-permisos && npm ci && cd ..
cd front && npm ci && cd ..
```

Después, desde la raíz:

```bash
cd front && npm start
```

`npm start` compila la interfaz (React y componentes de Obsidian UI, con Vite) y levanta los tres servicios como procesos aparte: app en `127.0.0.1:8023`, la API de permisos en `127.0.0.1:8022` y, cuando esos dos ya escuchan, el front en `127.0.0.1:8024`. Abrí `http://127.0.0.1:8024`. Los puertos se cambian con `PUERTO` (front), `PUERTO_APP` y `PUERTO_PERMISOS`, y las URL con las que se hablan los servicios con `URL_APP` y `URL_PERMISOS` (por defecto `http://127.0.0.1:` y el puerto de cada uno). app y la API de permisos comparten `SECRETO_SERVICIOS`; si no lo pasás, se genera uno por arranque que no se imprime, y el front nunca lo recibe. Si un servicio se cae, el comando baja a los otros dos y termina con código 1. Los tres escuchan solo en `127.0.0.1`, todo vive en memoria y se pierde al reiniciar.

Para el E2E en navegador (`npm test` en `front/`) hace falta el Chromium de Playwright; desde la raíz: `cd front && npx playwright install chromium`.

## Cómo recorrer el flujo

Arriba de la pantalla elegís quién sos (identidades ficticias `@empresa.test`, sin contraseña). Los pasos:

1. **laura** (solicitante), en «Simulador»: mandá por chat «Necesito un NDA» (`T-INC`). Sale «Pedido P-NNNN». En «Mis pedidos» queda «Incompleto» y falta «contraparte, propósito». Abajo, en «Bandeja de entrada», pestaña «Chat», está la respuesta de Legales que pide esos datos.
2. **laura**: contestá en ese mismo chat (ya queda «Respondiendo a P-NNNN») o, en «Mis pedidos», con «Responder». Si contestás sin el dato, Legales te lo vuelve a pedir. Completá «Contraparte: Acme SA» y «Propósito: evaluar integracion». También se puede desde el simulador, eligiendo el mensaje en «Responder a» (`T-RESP`). El pedido queda «En plantilla», el despacho se lo asigna a Carla y en el chat llega «P-NNNN está en plantilla.».
3. **carla** (Legales, plantilla), en «Legales»: el pedido ya está en «Asignados a mí». No hay colas ni «Tomar»: cada persona ve solo lo que el despacho le asignó y los pedidos que esperan datos.
4. **julia** (Legales, redacción) y **pablo** (Legales, plantilla): no ven el pedido en su tablero. El próximo de plantilla le toca a Pablo, que tiene menos carga.
5. **carla**: si lo escala, pasa a revisión especializada y el despacho se lo asigna a Tomás.
6. **carla**: en el kanban de «Asignados a mí», usá «Versión» con un archivo, «Listo» y «Entregar». Sin versión, «Listo» no avanza. «Ver» abre el detalle en un diálogo encima del tablero (se cierra con Escape). Solo ella ve el contenido.
7. **pablo**: abrí el pedido por ID. Ve estado, responsable y qué falta, pero no el contenido.
8. **laura**: en «Mis pedidos» ve «Completado». En el chat de la bandeja, la respuesta de Legales llega con el documento adjunto (`P-NNNN-v1`); «Descargar» lo baja, desde el chat o desde la tarjeta.
9. **diego**: mandá dos veces el mismo pedido, una por correo y otra por chat. Queda un solo ID, y en el chat de la bandeja el segundo mensaje recibe «Ya teníamos este pedido como P-NNNN».
10. **beto** (otro empleado): buscá ese ID en «Buscar por ID» y ves «No encontrado», igual que con un ID que no existe.
11. **irene** (admin): mirá «Auditoría», «Métricas» y en «Avisos» la bandeja de salida completa (lo que se le respondió a cada solicitante). Sobre un pedido es otro empleado: no ve su contenido y no manda mensajes.
12. **diego** (solicitante): mandá por correo «Necesito un NDA con Beta SRL para evaluar distribucion» (asunto «NDA Beta SRL», `T-DUP-1`) y por chat el mismo texto con «por favor» (`T-DUP-2`). Los dos dan el mismo ID y «Mis pedidos» tiene una sola fila.

También podés cargar la bandeja de demo del Intake desde el simulador («Cargar todo»): `19 procesados, 0 repetidos, 1 error de lectura`.

## Estructura del repo

```
docs/
  decisiones.md              decisiones, supuestos y alcance de la v1
  diagrama/
    legales-circuito.excalidraw   fuente editable del diagrama
    legales-circuito.png          imagen para leer en GitHub
    generar_diagrama.py           generador viejo: el .excalidraw ya se edita a mano, no lo corras
    construir_visor.py            arma un visor HTML editable
app/             aplicación de pedidos: un paquete, un módulo por carpeta
  src/contrato/      tipos y datos ficticios que importan todos los módulos, y el cliente de permisos (#20)
  src/intake/        Intake (2): lee correo y chat, valida, detecta duplicados y asigna ID
  src/triage/        ruta de cada pedido derivado, reglas en una tabla, mock sin estado (#21)
  src/despacho/      asigna responsable a lo que queda en una ruta sin nadie: menor carga de la tarea
  src/gestor/        estado, responsable (lo asigna el Despacho), qué falta y documento vigente: en memoria con decidir (#24) y mocks sin estado (#21)
  src/lectura/       lector común de hechos (#23)
  src/notificaciones/   bandeja de salida ficticia (#23)
  src/auditoria/     solo agregar (#23)
  src/metricas/      indicadores (#23)
  src/servidor/      servicio app: el circuito, su estado, /api/* y la consulta de pedidos, que le pregunta a la API de permisos (#33)
contrato/        contrato entre app y la API de permisos: rutas internas, firma y forma de cada pregunta y respuesta; no importa a nadie
api-permisos/    API de permisos obligatoria (3): servicio aparte e interno, con las reglas y el registro de personas; importa solo contrato/ (#22, #32)
front/           interfaz y proxy en el mismo origen; `npm start` levanta los tres servicios (#24, #33)
metricas/        cómo sabemos si funciona (4)
```

## Ver y editar el diagrama

- **En excalidraw.com:** menú → Abrir → `docs/diagrama/legales-circuito.excalidraw`.
- **PNG del README:** después de editar, `cd docs/diagrama && PLAYWRIGHT=../../front/node_modules/playwright/index.js node exportar_png.mjs legales-circuito.excalidraw legales-circuito.png`.
- **Visor local:**

  ```bash
  cd docs/diagrama
  python3 construir_visor.py legales-circuito.excalidraw legales-circuito.html
  open legales-circuito.html
  ```

  El visor corre en tu navegador y solo baja la librería de Excalidraw de un CDN.
- **PNG:** `exportar_png.mjs` dibuja el `.excalidraw` con la misma librería en el Chromium de Playwright (el de `front/`) y escribe la imagen del README:

  ```bash
  cd docs/diagrama
  PLAYWRIGHT=../../front/node_modules/playwright/index.js node exportar_png.mjs legales-circuito.excalidraw legales-circuito.png
  ```

  Solo baja la librería y sus fuentes del CDN; la escena no sale de la página.

## Cómo se trabaja

Los issues se parten y se resuelven con [rstack](https://github.com/ram4-dev/pstack/tree/main/rstack). Labels, comandos de verificación y reglas del repo: [`docs/issue-workflow.md`](docs/issue-workflow.md).

## Próximos pasos

1. Intake: conector real de Gmail (ver [`app/src/intake/README.md`](app/src/intake/README.md)) y una medición de qué tan bien detecta duplicados y faltantes.
2. Métricas: tomar la línea de base con el circuito actual y revisar los indicadores pendientes de [`metricas/README.md`](metricas/README.md).
