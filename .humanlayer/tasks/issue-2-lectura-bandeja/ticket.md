# Intake · lectura de la bandeja: correo .eml, chat y directorio

Autor: ram4-dev

## Problema
Los pedidos llegan al buzón `legales@` y al canal de chat de Legales en formatos distintos (correo MIME y mensajes de chat con IDs de usuario de la plataforma). El resto del Intake necesita un único formato de entrada, y que un archivo roto no frene la lectura de los demás.

## Resultado esperado
Leer una carpeta de bandeja (`correo/*.eml`, `chat/*.json`, `directorio.json` y opcionalmente `esperado.json`) y devolver `MensajeEntrante[]`, los errores de lectura por archivo y el esperado. Los adjuntos quedan como nombre saneado, tipo, tamaño y SHA-256; su contenido se descarta.

## Criterios de aceptación
- [ ] CA-1 a CA-5 de la [spec funcional](https://github.com/ram4-dev/legales-pedidos/blob/main/.humanlayer/tasks/intake-recepcion/04-spec-funcional-intake.md), y la parte de lectura de CA-6.
- [ ] `leerCorreo` usa `postal-mime` y cumple §5.1 de la [spec técnica](https://github.com/ram4-dev/legales-pedidos/blob/main/.humanlayer/tasks/intake-recepcion/05-spec-tecnica-intake.md): remitente en minúsculas, `recibidoEn` ISO, `idOrigen` sin `<>` (o `eml:<archivo>`), `hiloOrigen` sin repetidos.
- [ ] `leerChat` cumple el formato de §3.1 y traduce el autor con el directorio (§3.2).
- [ ] `sanearNombre` descarta rutas y caracteres de control (`'../../x/evil\\^@.pdf'` → `evil.pdf`).
- [ ] `leerBandeja` convierte cada `ErrorDeLectura` en un `ErrorLectura` con archivo relativo y sigue con el resto; una ruta inexistente o un directorio inválido lanzan `BandejaInvalida`.
- [ ] Tests de T5, T6 y T7 de [tareas](https://github.com/ram4-dev/legales-pedidos/blob/main/.humanlayer/tasks/intake-recepcion/06-tareas-intake.md) en verde, más `npm run typecheck`.

## Módulos y estado
- Le pertenecen: `intake/src/lectores/adjunto.ts`, `intake/src/lectores/correo.ts`, `intake/src/lectores/chat.ts`, `intake/src/bandeja.ts` y sus tests en `intake/test/lectores/` y `intake/test/bandeja.test.ts`.
- Estado: ninguno; funciones de lectura.
- No toca `src/tipos.ts` (contrato de #1). Si necesita cambiarlo, se para y lo plantea en #1.

## Contexto
- Tareas T5, T6 y T7 (grupo acoplado G1) de [06-tareas-intake.md](https://github.com/ram4-dev/legales-pedidos/blob/main/.humanlayer/tasks/intake-recepcion/06-tareas-intake.md).
- El formato de chat es propio y neutro porque el caso no dice qué plataforma usa la empresa (ver [discusión de diseño](https://github.com/ram4-dev/legales-pedidos/blob/main/.humanlayer/tasks/intake-recepcion/03-design-discussion-intake.md)).
- La lectura real del buzón queda fuera: se simula con carpetas.

Depende de: #1

