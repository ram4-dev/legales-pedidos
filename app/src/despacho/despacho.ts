import { RUTA_DE, USUARIOS, esDeLegales, esEstadoEnRuta } from '../contrato/index.ts';
import type { ComandoGestor, PedidoGestor, PersonaLegales, Ruta, Usuario } from '../contrato/index.ts';

// Despacho mínimo, sin estado: cada pedido que está en una ruta sin responsable se asigna a la persona de Legales
// de esa tarea con menos pedidos activos (en ruta o listos para entregar); si empatan, a la primera de `usuarios`.
// Es un punto de partida: el dispatcher real (disponibilidad, especialidad, prioridad) lo reemplaza.
// Usa el comando `tomar` del Gestor en nombre de la persona elegida, así la asignación pasa por las mismas reglas.
export function comandosDeDespacho(pedidos: readonly PedidoGestor[], usuarios: readonly Usuario[] = USUARIOS): readonly ComandoGestor[] {
  const personas = usuarios.filter((u): u is PersonaLegales => esDeLegales(u));
  const carga = new Map<string, number>(personas.map((p) => [p.id, 0]));
  for (const p of pedidos) {
    if ('responsable' in p && p.responsable !== null && p.estado !== 'completado') carga.set(p.responsable, (carga.get(p.responsable) ?? 0) + 1);
  }
  const comandos: ComandoGestor[] = [];
  for (const p of pedidos) {
    if (!esEstadoEnRuta(p.estado) || !('responsable' in p) || p.responsable !== null) continue;
    const ruta: Ruta = RUTA_DE[p.estado];
    let elegida: PersonaLegales | undefined;
    for (const persona of personas) {
      if (persona.tarea !== ruta) continue;
      if (elegida === undefined || (carga.get(persona.id) ?? 0) < (carga.get(elegida.id) ?? 0)) elegida = persona;
    }
    if (elegida === undefined) continue;   // nadie con esa tarea: queda sin responsable
    carga.set(elegida.id, (carga.get(elegida.id) ?? 0) + 1);
    // Un requestId por entrada a la ruta: repetir el despacho no asigna dos veces.
    comandos.push({ tipo: 'tomar', requestId: `despacho:${p.id}:${p.estado}`, pedidoId: p.id, por: elegida.id });
  }
  return comandos;
}
