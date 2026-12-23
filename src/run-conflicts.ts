import { z } from 'zod';
import { ServiceError } from './client.js';

const guidance = {
  LINKED_REVISION_OUTDATED: ['RESUBMIT_ANALYSIS', 'Review the current revision and resubmit the analysis for approval with the intended link.'],
  LINKED_RECORD_NOT_APPROVED: ['REQUEST_APPROVAL', 'Request approval of the linked revision before starting.'],
  LINKED_RECORD_EXPIRED: ['REQUEST_VALID_REVISION', 'Request a valid revision and review the link.'],
  LINKED_RECORD_NOT_YET_EFFECTIVE: ['WAIT_UNTIL_EFFECTIVE', 'Wait for the effective date and recheck the link.'],
  LINKED_RECORD_ARCHIVED: ['REPLACE_LINK', 'Replace the archived link through the approval process.'],
  LINKED_RECORD_UNAVAILABLE: ['CHECK_LINK_AND_ACCESS', 'Check the link and your access with the owner.'],
  LINKED_KPI_INCOMPLETE: ['COMPLETE_KPI', 'Ask the owner to complete the KPI target and submit it for approval.'],
  ANALYSIS_DISABLED: ['REQUEST_ACTIVATION', 'Ask the owner to enable the analysis.'],
  ANALYSIS_NOT_ASSIGNED: ['CHECK_ASSIGNMENT', 'Check the assignment with the owner.'],
  ANALYSIS_INSTRUCTIONS_INVALID: ['REVIEW_INSTRUCTIONS', 'Check that the analysis has approved, effective and nonempty instructions.'],
  RUN_ALREADY_IN_PROGRESS: ['READ_EXISTING_RUN', 'Read the existing run instead of claiming it again.'],
  ANALYSIS_CHANGED_DURING_RUN: ['REVIEW_RUN_CONTEXT', 'Recheck the approved analysis and settings before preparing any new proposal.'],
} as const;

const reason = z.enum(Object.keys(guidance) as (keyof typeof guidance)[]);
const linkSchema = z.object({
  recordId: z.guid(),
  recordType: z.enum(['business_sop', 'business_information', 'business_kpi_target']),
  pinnedRevision: z.number().int().positive(),
  currentRevision: z.number().int().positive().nullable(),
  effectiveFrom: z.iso.datetime().optional(),
  effectiveTo: z.iso.datetime().optional(),
});
const envelope = z.object({
  analysisId: z.guid(), runId: z.guid().optional(),
  conflicts: z.array(z.object({ reason }).passthrough()).min(1),
});

export class RunConflictError extends ServiceError {
  constructor(message: string, readonly diagnostic: Record<string, unknown>) {
    super(409, 'CONFLICT', message);
  }
}

// Error bodies may contain user-authored content. Project only typed identifiers,
// revisions and dates. Reconstruct the action and prose from our local catalog.
export function parseRunConflict(details: unknown, requestId?: string) {
  const parsed = envelope.safeParse(details);
  if (!parsed.success) return;
  const { analysisId, runId } = parsed.data;
  const lines = [`Analysis ${analysisId}.`];
  const conflicts = [];
  for (const item of parsed.data.conflicts) {
    const { reason } = item;
    const [suggestedAction, hint] = guidance[reason];
    const entry = { reason, suggestedAction };
    if (reason === 'LINKED_REVISION_OUTDATED' || reason === 'LINKED_RECORD_ARCHIVED' ||
        reason === 'LINKED_RECORD_EXPIRED' || reason === 'LINKED_RECORD_NOT_YET_EFFECTIVE') {
      const link = linkSchema.safeParse(item);
      if (!link.success) return;
      const { recordType, recordId, pinnedRevision, currentRevision, effectiveFrom, effectiveTo } = link.data;
      conflicts.push({ ...entry, ...link.data });
      lines.push(`${reason} (${recordType} ${recordId}, pinned revision ${pinnedRevision}, current revision ${currentRevision ?? 'none'}${effectiveFrom ? ', effective from ' + effectiveFrom : ''}${effectiveTo ? ', effective to ' + effectiveTo : ''}). ${hint}`);
    } else {
      conflicts.push(entry);
      lines.push(`${reason}. ${hint}`);
    }
  }
  const includeRun = runId && conflicts.some(c => c.reason === 'RUN_ALREADY_IN_PROGRESS' || c.reason === 'ANALYSIS_CHANGED_DURING_RUN');
  if (includeRun) lines.push(`Run ID ${runId}.`);
  if (requestId) lines.push(`Request ID ${requestId}.`);
  return new RunConflictError(lines.join('\n'), {
    code: 'CONFLICT', details: { analysisId, ...(includeRun && { runId }), conflicts },
    ...(requestId && { requestId }),
  });
}
