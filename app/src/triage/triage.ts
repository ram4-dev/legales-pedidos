import type { ManagerCommand, IntakeEvent, Track, KnownType } from '../contract/index.ts';

export type YesNo = 'yes' | 'no';
export interface Criteria {
  readonly approvedTemplate: YesNo; readonly counterpartyChanges: YesNo; readonly specializedReview: YesNo;
}

// Assumption still to validate with Legal (docs/decisions.md, open questions section): changing it here changes the track.
export const CRITERIA_BY_TYPE: Readonly<Record<KnownType, Criteria>> = {
  nda:                { approvedTemplate: 'yes', counterpartyChanges: 'no', specializedReview: 'no' },
  supplier:          { approvedTemplate: 'no', counterpartyChanges: 'no', specializedReview: 'no' },
  document_review: { approvedTemplate: 'no', counterpartyChanges: 'yes', specializedReview: 'yes' },
};

export function trackFor(c: Criteria): Track {
  if (c.specializedReview === 'yes') return 'specialized_review';
  if (c.approvedTemplate === 'yes' && c.counterpartyChanges === 'no') return 'template';
  return 'drafting';
}

export function triageCommands(h: IntakeEvent): readonly ManagerCommand[] {
  if (h.action !== 'referred_to_triage') return [];
  return [
    { type: 'enter', commandId: h.id, requestId: h.requestId, requestType: h.type },
    { type: 'assign_track', commandId: `triage:${h.id}`, requestId: h.requestId, track: trackFor(CRITERIA_BY_TYPE[h.type]) },
  ];
}
