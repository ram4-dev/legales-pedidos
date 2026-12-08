// Attachment names of a message, for the simulated mailbox of whoever sent it.
// A request's data (summary, content and attachments) is not read here: it is asked from the Manager (src/manager/query.ts).
export const attachmentNames = (m: { readonly attachments: readonly { readonly name: string }[] }): readonly string[] => m.attachments.map((a) => a.name);
