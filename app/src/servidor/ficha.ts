// Nombres de los adjuntos de un mensaje, para el buzón simulado de quien lo mandó.
// Los datos de un pedido (ficha, contenido y adjuntos) no se leen acá: se le piden al Gestor (src/gestor/consulta.ts).
export const nombresDeAdjuntos = (m: { readonly adjuntos: readonly { readonly nombre: string }[] }): readonly string[] => m.adjuntos.map((a) => a.nombre);
