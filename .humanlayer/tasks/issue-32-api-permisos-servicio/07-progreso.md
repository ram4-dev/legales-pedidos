# Progreso issue 32
- Tamaño: completo (complexity:high, riesgo alto: permisos). Perfil en `docs/issue-workflow.md` (sin `modelos por etapa`: modelo por defecto de cada agente; review con Opus).
- Etapa 0: autor `ram4-dev`, sin bloqueos, `preparar` OK. Node local v24.23.0. CodeGraph no instalado.
- Etapa 1: research hecho (01, 02; 2 investigadores).
- Próximo: etapa 2, architect en modo discusión (03).
- Etapa 2a: 03 con D1–D16 (prototipos en /tmp/claude-1001/p32). 2 Design Questions de seguridad preguntadas al dueño: Q1 → A (http solo loopback, https cualquiera); Q2 → B (secreto no vacío, sin largo mínimo).
- Próximo: architect en modo specs (04, 05, 06).
- Etapa 2b: specs 04 (CA-H1…H24), 05 (firmas, textos fijos, tabla CA → test), 06 (grupo A acoplado A1–A5, grupo B independiente B1, verificación V). Cada CA con test y tarea.
- Próximo: etapa 3, implementación (A1–A5 un dueño; B1 en paralelo).
