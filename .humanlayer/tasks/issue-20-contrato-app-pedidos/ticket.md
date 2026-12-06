# App de pedidos · contrato: estructura, tipos del dominio y canal de hechos entre módulos

## Problema
Del circuito de Legales hoy solo existe el Intake (`intake/`): lee correo y chat, asocia mensajes y guarda los pedidos en SQLite (`intake/src/store.ts`). Triage, Gestor de pedidos, API de permisos, notificaciones, auditoría, métricas y un front siguen sin código. Estos módulos van a trabajar en paralelo sobre el mismo pedido. Si no hay un contrato común, cada uno inventa sus propios tipos, estados y formas de enterarse de lo que pasa en otro módulo, y se pisan.

## Resultado esperado
Un contrato en **código** para la aplicación de pedidos, que los demás issues importan:

1. **Estructura del repo:** dónde vive cada módulo (por ejemplo `app/gestor`, `app/notificaciones`, `api-permisos/`, `front/`), cómo se preparan y cómo se verifican. Se actualizan `preparar`, `verificar` y `probar la PR` del perfil en `docs/issue-workflow.md`.
2. **Tipos del dominio, después del Intake:**
   - el estado del pedido en el Gestor y la ruta (plantilla, redacción, revisión especializada), como uniones de tipos;
   - los usuarios y roles ficticios: solicitantes de Compras y Comercial, las 4 personas de Legales con su tarea, y otro empleado;
   - los comandos del Gestor (tomar, escalar, pedir datos, completar…), con resultados que incluyen los errores y los casos sin cambio como valores, y un `requestId` en cada operación que se pueda reintentar;
   - la interfaz de lectura de estado que va a consumir la API de permisos;
   - la interfaz del repositorio de documentos ficticio: una versión vigente por pedido y sin enlaces públicos.
3. **Canal de hechos entre módulos:** cada módulo publica sus hechos en orden, y los otros los leen con su propio cursor (`leer desde <cursor>`), sin escribir en el estado ajeno. Este issue agrega al Intake el método que expone sus eventos y derivaciones así, porque el Intake es el dueño de su base. Los hechos nunca llevan contenido de mensajes ni de contratos.
4. **Datos ficticios compartidos:** usuarios y pedidos de ejemplo con el dominio `empresa.test`, reutilizables en los tests de todos los módulos.

## Criterios de aceptación
- [ ] Estados, rutas, roles y resultados son uniones de tipos: nada de `string` suelto ni booleanos combinados.
- [ ] Los errores y los casos en que una operación no hace nada son parte del valor de retorno, no excepciones.
- [ ] Toda operación que se pueda reintentar lleva `requestId`, y repetirla no cambia nada (con un test).
- [ ] Ningún `any` ni `TODO` en la interfaz.
- [ ] El Intake expone sus hechos con cursor. Un test muestra que leer desde el último cursor devuelve solo lo nuevo, y que los hechos no tienen asunto, cuerpo ni valores de campos.
- [ ] Tests que fijan las reglas del contrato: transiciones válidas e inválidas del estado del Gestor y la tabla «Qué ve cada uno» de `docs/decisiones.md`, expresada como tipos o como función pura.
- [ ] El perfil de `docs/issue-workflow.md` dice cómo preparar y verificar cada módulo nuevo.
- [ ] `cd intake && npm run typecheck && npm test` sigue pasando.

## Módulos y estado
- Es dueño del contrato (tipos e interfaces), de los datos ficticios compartidos y del método nuevo del Intake que expone sus hechos.
- No implementa el Gestor, la API, las notificaciones ni el front: solo sus interfaces.

## Contexto
- Decisiones de arquitectura: `docs/decisiones.md`. Una aplicación con módulos, la API de permisos como servicio aparte, el tipo lo define el Intake y la ruta el Triage, sin asignación central (colas por ruta), y ver el estado no da acceso al contenido.
- Eventos actuales del Intake: `intake/src/tipos.ts` (`EventoAuditoria`, `Derivacion`, `Aviso`) y las tablas de `intake/src/base.ts`.
- Todo es ficticio y corre en local: sin login real, sin servicios externos, sin despliegue.

Depende de: ninguno

