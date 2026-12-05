# Intake (pieza a construir)

Módulo de la aplicación de pedidos que convierte mensajes del buzón `legales@` y del canal de chat de Legales en pedidos.

## Qué hace

1. Normaliza cada mensaje (correo o chat) a un pedido estándar.
2. Identifica el tipo: NDA, contrato con proveedor o revisión de documento.
3. Valida los campos mínimos de ese tipo. Si faltan, el pedido queda «Incompleto» y se le piden los datos al solicitante con el mismo ID.
4. Detecta duplicados (el mismo pedido enviado por los dos canales) y los fusiona.
5. Asigna un ID único y pasa el pedido y su tipo al Triage.

## Por qué esta pieza

Ataca tres problemas del caso a la vez (canales dispersos, información faltante y pedidos duplicados) y se puede probar con mensajes ficticios y un resultado observable.

## Cómo se va a probar

Un set ficticio de unos 20 mensajes de correo y chat, con duplicados y faltantes conocidos. Resultado esperado: N pedidos únicos, los duplicados fusionados y los faltantes marcados. Se mide cuántos duplicados detecta y cuántos falsos positivos genera.

## Pendiente

- Elegir el stack.
- Definir los campos mínimos de cada tipo (supuesto a validar con Legales).
- La lectura real del buzón y del canal queda simulada con archivos.
