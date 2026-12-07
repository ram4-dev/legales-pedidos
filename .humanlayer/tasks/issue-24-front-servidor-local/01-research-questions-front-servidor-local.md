---
type: research-questions
task: issue-24-front-servidor-local
---

# Preguntas de research

## A · Contrato y Gestor/Triage (`app/src/contrato`, `app/src/gestor`, `app/src/triage`)
1. ¿Qué tipos, interfaces y funciones exporta `app/src/contrato/index.ts`? En particular: forma del pedido, estados, rutas, usuarios/roles ficticios, permisos («Qué ve cada uno»), hechos/eventos y repositorio de documentos. ¿Qué datos ficticios trae `ficticios.ts`?
2. ¿Cómo funcionan hoy el Gestor y el Triage? ¿Qué operaciones exponen (tomar, escalar, subir versión, completar, colas por ruta, qué falta), qué significa que sean «mocks sin estado», dónde vive el estado entre llamadas y qué entra y sale de cada operación? ¿Qué decidió `docs/decisiones.md` y `.humanlayer/tasks/issue-21-triage-gestor/08-mocks.md` sobre esto?

## B · Intake (`intake/`)
3. ¿Cómo funciona `procesarNuevos` de punta a punta: qué recibe (fuentes, lectores, store), qué devuelve, cómo detecta faltantes, cómo se responde en el hilo para completar un pedido, cómo fusiona duplicados (mismo ID) y qué emite hacia el resto de la app (hechos, avisos)? ¿Cómo se puede alimentar con un mensaje armado en memoria (mail o chat) en vez de leer una carpeta?
4. ¿Qué hay en `intake/fixtures/bandeja-demo` (formatos, casos: incompletos, duplicados por chat, respuestas en hilo)? ¿Qué hacen `npm start` (`cli.ts`) y `npm run recibir`? ¿El Intake importa el contrato de `app/`?

## C · API de permisos y módulos transversales (`api-permisos/`, `app/src/{lectura,notificaciones,auditoria,metricas}`)
5. ¿Cómo está armada la API de permisos: servidor HTTP (librería o `node:http`), rutas, cómo identifica al usuario que llama, qué devuelve `GET /pedidos/{id}/estado` en cada caso (autorizado, ajeno, inexistente), de dónde lee los pedidos (`lectura-memoria.ts`, `registro.ts`) y cómo se arranca y se testea?
6. ¿Qué exponen notificaciones, auditoría, métricas y lectura: de dónde toman los hechos, qué forma tienen sus salidas, qué contenido excluyen y cómo se conectan con el Gestor y el Intake? ¿Qué dice la tabla «Qué ve cada uno» de `docs/decisiones.md`?

## D · Tooling, tests y UI
7. ¿Qué versión de Node y de TypeScript usa el repo, cómo se corren `.ts` sin build (type stripping), qué patrones de test hay (`node --test`, estructura de `test/`), qué `tsconfig` comparten los paquetes y cómo importa un paquete el contrato de `app/`? ¿Hay algún front, bundler, framework de UI, guía de diseño (colores hex, tipografía, espaciado, theming) o Playwright en el repo o en la máquina (`~/.cache/ms-playwright`)?
8. ¿Qué dice hoy el README raíz en sus secciones de estado, piezas y estructura, y qué documentación de cómo correr cada paquete existe?

## Key Context Pointers
- `docs/decisiones.md`, `docs/diagrama/legales-circuito.png`, `docs/issue-workflow.md` (sección «Perfil rstack»)
- `app/src/contrato/`, `app/src/gestor/`, `app/src/triage/`, `app/src/lectura/`, `app/src/notificaciones/`, `app/src/auditoria/`, `app/src/metricas/`
- `intake/src/intake.ts` (`procesarNuevos`), `intake/src/cli.ts`, `intake/src/recibir.ts`, `intake/fixtures/bandeja-demo`
- `api-permisos/src/{http,consulta,registro,lectura-memoria,main}.ts`
- Tareas previas: `.humanlayer/tasks/issue-20-contrato-app-pedidos/`, `issue-21-triage-gestor/` (incluye `08-mocks.md`), `issue-22-api-permisos/`, `issue-23-notificaciones-auditoria-metricas/`
- Playwright: https://playwright.dev/docs/intro · navegador en `~/.cache/ms-playwright/chromium-1248`
