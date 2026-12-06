# Progreso issue 21
- Tamaño: completo (complexity:high → Opus high). Perfil en `docs/issue-workflow.md` (sin `modelos por etapa`: modelo por defecto de cada agente; review con Opus).
- Etapa 0: autor `ram4-dev`, sin bloqueos, `npm ci` en intake y app, baseline verde. CodeGraph no instalado: exploración con herramientas normales.
- Etapa 1: research hecho (01, 02, 02a-c; 3 investigadores).
- Etapa 2: 03 escrito, sin Design Questions abiertas (forma B: un solo `crearGestor`; ruteo por tipo; contrato + `sin_documento`).
- Etapa 2 (specs): 04 (CA-T1…CA-T32), 05 (tabla CA → test), 06 (grupo A acoplado A1–A8, grupo B independiente B1–B2, C1 verificación). Cada CA con test y tarea.
- Etapa 3: A1–A8 (un dueño), B1 y B2 implementadas y commiteadas. app 133/133, intake 315/315.
- Etapa 4: review Opus: 1 bloqueante (cursor retrocede con repetidos en la misma tanda) y 7 menores (version_subida duplicado, tests débiles de demo y CA-T11/12/13/17, correos fuera de USUARIOS), arreglados con test. app 135/135.
- Próximo: etapa 5, tester; re-review del arreglo.
