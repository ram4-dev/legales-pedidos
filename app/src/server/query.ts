import type {
  VisibleAttachment, ContentField, VisibleField, RequestContent, PermissionsDecider, RequestDetail, RequestSummary, ContentRead, StatusRead, UserId,
} from '../contract/index.ts';

// GET /pedidos/{id}/estado y GET /pedidos/{id}: app lee la ficha del Gestor y le pregunta a la API de permisos qué
// campos ve este usuario. Permisos decide y deja el hecho de acceso; app arma la respuesta solo con esos campos.
export type VisibleStatus = { readonly id: string } & Partial<Pick<RequestSummary, 'status' | 'assignee' | 'missing'>>;
export type VisibleRequest = VisibleStatus & { readonly content?: RequestContent; readonly attachments?: readonly VisibleAttachment[] };
export interface QueryDeps {
  readonly read: StatusRead;
  readonly content: ContentRead;
  readonly decider: Pick<PermissionsDecider, 'fields'>;
}

const CONTENT_FIELDS: readonly ContentField[] = ['counterparty', 'purpose', 'service_scope', 'term'];
const EMPTY: RequestDetail = { content: { fields: {}, versions: [] }, attachments: [] };

// Siempre le pregunta a permisos, también si el pedido no existe: así queda el hecho y la respuesta tarda lo mismo.
async function authorize(id: string, user: UserId | null, d: QueryDeps): Promise<{ summary: RequestSummary; fields: readonly VisibleField[] } | undefined> {
  const summary = await d.read.summary(id);
  const fields = await d.decider.fields(user, id, summary);
  return summary === undefined || fields.length === 0 ? undefined : { summary, fields };
}

function base(f: RequestSummary, fields: readonly VisibleField[]): VisibleStatus {
  return {
    id: f.id,
    ...(fields.includes('status') ? { status: f.status } : {}),
    ...(fields.includes('assignee') ? { assignee: f.assignee } : {}),
    ...(fields.includes('missing') ? { missing: f.missing } : {}),
  };
}

// undefined = el 404 único: no existe, no lo puede ver o permisos no contestó.
export async function queryStatus(id: string, user: UserId | null, d: QueryDeps): Promise<VisibleStatus | undefined> {
  const a = await authorize(id, user, d);
  return a === undefined ? undefined : base(a.summary, a.fields);
}

// El contenido y los adjuntos se leen solo si permisos los dejó ver (hoy, solo al responsable).
export async function queryRequest(id: string, user: UserId | null, d: QueryDeps): Promise<VisibleRequest | undefined> {
  const a = await authorize(id, user, d);
  if (a === undefined) return undefined;
  const withContent = a.fields.includes('content');
  const withAttachments = a.fields.includes('attachments');
  if (!withContent && !withAttachments) return base(a.summary, a.fields);
  const detail = (await d.content.detail(id)) ?? EMPTY;
  // Clave por clave: nada fuera de estas claves sale, aunque la fuente traiga más.
  const fields: Partial<Record<ContentField, string>> = {};
  for (const k of CONTENT_FIELDS) {
    const v = detail.content.fields[k];
    if (typeof v === 'string') fields[k] = v;
  }
  return {
    ...base(a.summary, a.fields),
    ...(withContent ? {
      content: {
        fields,
        versions: detail.content.versions.map((v) => ({
          requestId: v.requestId, version: v.version, sha256: v.sha256, bytes: v.bytes, uploadedBy: v.uploadedBy, at: v.at, link: v.link,
        })),
      },
    } : {}),
    ...(withAttachments ? { attachments: detail.attachments.map((x) => ({ name: x.name, mimeType: x.mimeType, bytes: x.bytes })) } : {}),
  };
}
