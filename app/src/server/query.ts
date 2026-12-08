import type {
  VisibleAttachment, ContentField, VisibleField, RequestContent, PermissionsDecider, RequestDetail, RequestSummary, ContentRead, StatusRead, UserId,
} from '../contract/index.ts';

// GET /requests/{id}/status and GET /requests/{id}: app reads the summary from the Manager and asks the permissions API which
// fields this user sees. Permissions decides and records the access event; app builds the response with only those fields.
export type VisibleStatus = { readonly id: string } & Partial<Pick<RequestSummary, 'status' | 'assignee' | 'missing'>>;
export type VisibleRequest = VisibleStatus & { readonly content?: RequestContent; readonly attachments?: readonly VisibleAttachment[] };
export interface QueryDeps {
  readonly read: StatusRead;
  readonly content: ContentRead;
  readonly decider: Pick<PermissionsDecider, 'fields'>;
}

const CONTENT_FIELDS: readonly ContentField[] = ['counterparty', 'purpose', 'service_scope', 'term'];
const EMPTY: RequestDetail = { content: { fields: {}, versions: [] }, attachments: [] };

// Always asks permissions, even if the request does not exist: the event is recorded and the response takes the same time.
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

// undefined = the single 404: it does not exist, the user cannot see it, or permissions did not answer.
export async function queryStatus(id: string, user: UserId | null, d: QueryDeps): Promise<VisibleStatus | undefined> {
  const a = await authorize(id, user, d);
  return a === undefined ? undefined : base(a.summary, a.fields);
}

// Content and attachments are read only if permissions allowed them (today, only for the assignee).
export async function queryRequest(id: string, user: UserId | null, d: QueryDeps): Promise<VisibleRequest | undefined> {
  const a = await authorize(id, user, d);
  if (a === undefined) return undefined;
  const withContent = a.fields.includes('content');
  const withAttachments = a.fields.includes('attachments');
  if (!withContent && !withAttachments) return base(a.summary, a.fields);
  const detail = (await d.content.detail(id)) ?? EMPTY;
  // Key by key: nothing outside these keys goes out, even if the source has more.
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
