---
type: research-questions
task: intake-recepcion
---

# Preguntas de investigación

1. ¿Qué dicen hoy los documentos del repo (README, `docs/decisiones.md`, `intake/README.md`, el diagrama y su generador) sobre las responsabilidades, entradas, salidas y vecinos del Intake (Triage, Gestor, auditoría, notificaciones), y qué datos o reglas quedan sin definir?
2. ¿Qué herramientas de TypeScript y Node hay disponibles en esta máquina (versiones de node, npm, pnpm, tsc) y qué ofrece Node 26 de forma nativa para ejecutar TypeScript y correr tests (type stripping, `node:test`, `assert`)?
3. ¿Cómo se representa un correo en formato `.eml` (RFC 5322 / MIME: encabezados, Message-ID, In-Reply-To, References, partes, adjuntos) y qué librerías de Node lo parsean (por ejemplo `mailparser`, `postal-mime`), con su licencia, dependencias y estado de mantenimiento?
4. ¿Cómo representan un mensaje las plataformas de chat corporativo más comunes (Slack, Google Chat, Microsoft Teams) en sus APIs o exportaciones: autor, canal, hilo, fecha, texto, archivos adjuntos?
5. ¿Qué técnicas existen para detectar textos casi duplicados (normalización, Jaccard sobre shingles, MinHash, distancia de edición, coincidencia de adjuntos por hash) y cómo se comportan con mensajes cortos en español? ¿Qué librerías de JS las implementan?
6. ¿Qué datos piden habitualmente los formularios públicos de recepción de pedidos legales para NDA, contratos con proveedores y revisión de documentos?
7. ¿Cómo se acota el acceso de lectura de una aplicación a un solo buzón en Microsoft 365 (Graph, application access policies / RBAC for Applications) y en Google Workspace (Gmail API, delegación de dominio, scopes)?

## Key Context Pointers

- Repo: `/Users/ramiro/Projects/legales-pedidos` (commit `c9b337c`, rama `main`)
- `README.md`, `docs/decisiones.md`, `intake/README.md`, `api-permisos/README.md`, `metricas/README.md`
- Diagrama: `docs/diagrama/generar_diagrama.py`, `docs/diagrama/legales-circuito.excalidraw`, `docs/diagrama/legales-circuito.png`
- Librerías mencionadas: `mailparser` (nodemailer), `postal-mime`
- Docs externas: Microsoft Graph "application access policy" / "RBAC for Applications in Exchange Online"; Gmail API scopes; Slack `conversations.history`; Google Chat API `spaces.messages`; Microsoft Graph `chatMessage`
