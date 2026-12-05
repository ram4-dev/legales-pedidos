# Issue 1 · Contrato: proyecto TypeScript y tipos compartidos

Fuentes: `ticket.md`; `intake-recepcion/05-spec-tecnica-intake.md` §2 y §4; T1 de `06-tareas-intake.md`. Solo tipos: sin comportamiento de negocio ni estado.

## Criterios de aceptación

- **CA-1** Dado `intake/`, cuando se leen `package.json` y `tsconfig.json`, entonces coinciden con §2.2 y §2.3; existe `package-lock.json` y `node_modules/` está ignorado.
- **CA-2** Dado `intake/src/tipos.ts`, entonces exporta todo lo de §4 (nada más, nada menos).
- **CA-3** Dado un conjunto cerrado (`Canal`, `TipoPedido`, `EstadoIntake`, `MotivoFusion`, `AccionAuditoria`, `MotivoErrorLectura`, `Asociacion`), entonces es una unión de strings (o unión discriminada); no hay `string` suelto ni booleanos combinados.
- **CA-4** Dado un `DetalleEvento`, cuando se intenta una clave fuera de la lista cerrada (cuerpo, asunto, adjuntos), entonces `tsc` falla.
- **CA-5** Dado un fallo de lectura, entonces se representa como valor `ErrorLectura` con `archivo` y `motivo: MotivoErrorLectura`, no como excepción de tipo.
- **CA-6** Dado `tipos.ts`, entonces no contiene `any` ni `TODO`.
- **CA-7** Dado `mensaje({})`, entonces devuelve canal `correo`, `idOrigen` único por llamada, remitente `laura.gomez@empresa.test`, `recibidoEn` `2026-11-16T13:00:00.000Z`, `cuerpo` vacío, `hiloOrigen` y `adjuntos` vacíos, `asunto` indefinido.
- **CA-8** Dado `mensaje({ ... })`, cuando el parcial trae campos, entonces pisan los valores por defecto y el resto se conserva.
- **CA-9** Dado `intake/`, cuando se corre `npm run typecheck && npm test`, entonces termina en verde con Node 26 sin compilar (sin `enum`, sin parameter properties, imports con `.ts` e `import type`).

Errores y estados vacíos: no aplican (no hay ejecución ni UI). Afuera: `requestId` (`idOrigen` es la clave de idempotencia), lógica de módulos, otros archivos de `intake/src/`, cambios posteriores a los tipos.

## Archivos

`intake/package.json`, `intake/package-lock.json`, `intake/tsconfig.json`, `intake/.gitignore`, `intake/src/tipos.ts`, `intake/test/ayudas.ts`, `intake/test/tipos.test.ts`. Estado que escribe: ninguno. Sin migraciones ni superficie de seguridad.

## CA → test

| CA | Cobertura |
|---|---|
| CA-1 | Chequeo: `git ls-files intake/package-lock.json intake/.gitignore`; diff manual contra §2.2/§2.3; `npm ci` funciona |
| CA-2 | Chequeo: `npm run typecheck` (los módulos futuros importan los nombres de §4); revisión contra §4 |
| CA-3 | Chequeo: `npm run typecheck` + revisión de tipos contra §4 |
| CA-4 | Chequeo: `npm run typecheck` (revisión: `DetalleEvento` sin firma de índice ni `string` abierto) |
| CA-5 | Chequeo: `npm run typecheck` (`ErrorLectura` con `archivo` y `motivo`) |
| CA-6 | Chequeo: `! grep -nE '\bany\b\|TODO' intake/src/tipos.ts` |
| CA-7 | `test/tipos.test.ts`: «mensaje({}) devuelve los valores por defecto» y «idOrigen por defecto es único entre llamadas» |
| CA-8 | `test/tipos.test.ts`: «el parcial pisa los valores por defecto» |
| CA-9 | Chequeo: `cd intake && npm run typecheck && npm test` |

## Tareas

1. **T1 (única, sin dependencias, sin acoplamiento):** crear el proyecto y `tipos.ts` según §2 y §4; `test/ayudas.ts` y `test/tipos.test.ts` según T1. Cubre CA-1 a CA-9. Verificación: `cd intake && npm run typecheck && npm test`, más el grep de CA-6.
