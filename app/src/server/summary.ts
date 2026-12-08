// Nombres de los adjuntos de un mensaje, para el buzón simulado de quien lo mandó.
// Los datos de un pedido (ficha, contenido y adjuntos) no se leen acá: se le piden al Gestor (src/gestor/consulta.ts).
export const attachmentNames = (m: { readonly attachments: readonly { readonly name: string }[] }): readonly string[] => m.attachments.map((a) => a.name);
