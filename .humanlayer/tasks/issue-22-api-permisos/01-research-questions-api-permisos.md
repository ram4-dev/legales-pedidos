---
type: research-questions
task: issue-22-api-permisos
---

# Research questions

1. **Contrato de la app (`app/src/contrato/`).** ¿Qué tipos, constantes y funciones exporta el contrato sobre usuarios, fichas de estado, permisos (`QUE_VE`, `rolSobre`, `camposVisibles`), faltantes y documentos? ¿Qué usuarios y pedidos ficticios define `ficticios.ts` (ids, emails, roles, áreas, responsables, solicitantes) y qué relación hay entre ellos?
2. **Canal de hechos.** ¿Cómo está definido el canal de hechos en `app/src/contrato/hechos.ts` (tipos de hecho, campos, quién publica, cómo se lee, validaciones, append-only)? ¿Existe ya algún tipo de hecho para accesos o auditoría? ¿Cómo lo implementa o lo consume el Intake (`intake/src/hechos.ts`, `intake/src/store.ts`) y qué reglas de "sin contenido" aplican?
3. **Lectura de estado y Gestor.** ¿Qué expone `app/src/contrato/gestor.ts` y la interfaz `LecturaEstado`? ¿Hay alguna implementación (en memoria o real) en el repo, y qué hacen los tests de `app/test/` con ella?
4. **Estructura de paquetes.** ¿Cómo están armados `app/` e `intake/` (package.json, `engines`, tsconfig, versión de TypeScript, cómo corren los `.ts` sin build, cómo importan entre paquetes, convención de tests con `node --test`)? ¿Qué versión de Node hay en la máquina y cómo convive con `engines`?
5. **Servidores HTTP existentes.** ¿Hay algún servidor HTTP en el repo (p. ej., en el Intake para Pub/Sub o Gmail)? ¿Con qué librería, y cómo se testea (puertos, `fetch`, cierre)?
6. **`node:http` en Node 24/26.** ¿Qué headers agrega por defecto un `http.createServer` a una respuesta (`Date`, `Connection`, `Keep-Alive`, `Content-Length`, `Transfer-Encoding`)? ¿Cuáles varían entre respuestas aunque el cuerpo sea igual? ¿Cómo se arranca en un puerto efímero y se cierra en un test?
7. **Patrones de tests y estilo.** ¿Qué convenciones siguen los tests y el código (idioma de nombres, comentarios, tablas de casos, fixtures ficticias con `empresa.test`)?

## Key Context Pointers

- `app/src/contrato/` (index.ts, permisos.ts, usuarios.ts, ficticios.ts, hechos.ts, gestor.ts, vocabulario.ts, documentos.ts)
- `app/test/`, `app/package.json`, `app/tsconfig.json`, `app/README.md`
- `intake/src/hechos.ts`, `intake/src/store.ts`, `intake/src/recibir.ts`, `intake/src/fuentes/`, `intake/package.json`
- `api-permisos/README.md`, `docs/decisiones.md`, `docs/issue-workflow.md`, `README.md`
- `.humanlayer/tasks/issue-20-contrato-app-pedidos/` (specs del contrato)
- Node docs: https://nodejs.org/api/http.html, https://nodejs.org/api/test.html
