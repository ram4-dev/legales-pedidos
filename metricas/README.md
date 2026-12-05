# Cómo sabemos si funciona

## Capacidad (más pedidos con el mismo equipo)

- Pedidos completados por persona por semana.
- Tiempo de ciclo por ruta (mediana y percentil 90) y tiempo en cola.
- Porcentaje de pedidos resueltos por plantilla.
- Porcentaje de pedidos incompletos al ingresar (meta: que baje).
- Duplicados detectados frente a trabajo duplicado real.
- Consultas «¿en qué quedó?» que todavía llegan a Legales (meta: que baje).
- Pedidos que llegan por fuera del buzón `legales@`.

## Calidad (no bajar la revisión)

- Porcentaje de escalamientos de plantilla a revisión.
- Retrabajo: versiones devueltas por pedido.
- Revisión por muestreo de pedidos resueltos con plantilla.
- Desvíos de plantillas aprobadas sin revisión.
- Incidentes de acceso indebido (meta: cero).
- Porcentaje de accesos no autorizados denegados correctamente (tests).

## Pendiente

- Definir cómo se calcula cada indicador a partir de los eventos del Gestor y de la API.
- Tomar una línea de base con el circuito actual antes de cambiarlo.
