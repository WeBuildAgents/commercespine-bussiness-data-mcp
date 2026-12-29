import {parseRunConflict} from './run-conflicts.js';
import {CapacityError, ServiceError} from './client.js';
import {capacityFailure} from './capacity.js';

// Only return locally authored messages. Upstream messages, validation text and
// arbitrary detail values can contain credentials, submitted inputs or provider data.
const reasonHints = new Map<string, string>([
  ['linked_impact_access_required','A reviewer with access to all affected analyses and proposals must review this change.'],
  ['linked_analysis_in_flight','A related change is queued or running. Wait for it to finish and run ppc_review_prepare again.'],
  ['linked_impact_review_required','Run ppc_review_prepare. Ask the reviewer to choose whether to update the linked analyses before approving.'],
  ['linked_impact_changed','The linked records changed. Run ppc_review_prepare again and obtain a new decision.'],
  ['association_requires_current_approved_revision','Refresh the linked records and prepare a revised analysis for review before approving.'],
  ['unknown_campaign_parameter', 'Unsupported campaign parameter. Check the product schema in ppc_amazon_catalog.'],
  ['invalid_campaign_parameter', 'Supply a valid value from the campaign creation schema.'],
  ['invalid_campaign_date', 'Use a valid calendar date in YYYY-MM-DD format.'],
  ['campaign_date_order', 'Use an end date on or after the start date.'],
  ['campaign_parameter_conflict', 'Remove conflicting aliases and specify each campaign setting once.'],
  ['report_only_run', 'Report Only blocks proposal creation. Include the recommendation in the report and do not submit it elsewhere.'],
  ['occurrence_execution_mode_changed', 'Recover the original run with its original executionMode. A retry cannot change modes.'],
  ['report_only_count_required', 'Provide recommendationCount as a whole number, including zero when no changes were identified.'],
  ['use_no_action_when_no_proposals', 'This server expects no_action for a successful analysis with no proposals. Keep the same claim and report.'],
  ['no_action_run_has_proposals', 'This occurrence has proposals. Read the run and use completed if all checks finished.'],
  ['completion_payload_changed', 'This run already has a final report. Read it with ppc_native_run. A different report cannot overwrite it.'],
  ['run_claim_changed', 'Use the original claim requestId returned when this run started.'],
  ['run_not_running', 'This attempt is no longer running. Read the saved outcome before taking another step.'],
  ['occurrence_already_claimed', 'Another claim is active for this occurrence. Recover the original claim instead of starting another.'],
  ['explicit_retry_required', 'Review the failed or interrupted attempt before explicitly retrying it.'],
  ['analysis_or_settings_changed_since_run_started', 'The analysis or settings changed. Stop preparing changes and report the gap.'],
  ['linked_context_missing_stale_unapproved_or_inaccessible', 'Check access, approval and revision dates for the linked records before starting.'],
  ['all_run_kpi_target_revisions_required', 'Include every targetId and revisionId pinned to this run.'],
  ['target_not_current_approved_effective', 'Check the current approval, revision and effective dates of the KPI targets.'],
  ['evidence_outside_run_account_or_period', 'Only link evidence matching this account and the exact reporting period.'],
  ['run_outcome_key_payload_changed', 'This outcome key already has a different proposal. Read it before continuing.'],
  ['proposal_request_payload_changed', 'The request ID is already linked to a different proposal. Recover the original result.'],
  ['invalid_automation_run_input', 'Check the run input. Successful reports need checks and sources. Unfinished runs need a recorded error or gap.'],
  ['run_payload_too_large', 'Reduce the report size. Reference supporting records by ID.'],
  ['negative_parent_required', 'Supply the missing campaign or ad group ID for the exclusion. Check the required parents in ppc_amazon_catalog.'],
  ['conflicting_target_parent', 'The parent IDs in target and parameters disagree. Verify the intended scope.'],
  ['negative_keyword_text_required', 'Supply the text of the keyword to exclude in parameters.keywordText.'],
  ['negative_match_type_required', 'Supply a supported negative keyword match type in parameters.matchType.'],
  ['unknown_budget_field', 'Unknown field budget. Use dailyBudget for the proposed and current amounts.'],
  ['batch_unsupported', 'This operation cannot use provider_batch. Submit one proposal per change.'],
  ['batch_shared_target', 'Omit the shared target and specify a distinct target for each batch item.'],
  ['batch_action_count', 'List one action once in actions and repeat it on each item.'],
  ['batch_size', 'Supply between 1 and 1000 items in a supported batch.'],
  ['batch_action_mismatch', 'Use the same action for every item. Separate different actions.'],
  ['batch_target_required', 'Supply each item target ID.'],
  ['batch_duplicate_target', 'Each item in a batch must have a different target.'],
  ['batch_negative_scope', 'Keep all negative removals at the same supported scope.'],
  ['item_action_count', 'Match actions to items one for one. Submit separate proposals for separate creations.'],
  ['item_action_mismatch', 'List actions in the same order as the items.'],
  ['rename_single_item', 'Use one item per rename.'],
  ['shared_target_mismatch', 'Use the same target for all items or a supported provider_batch.'],
  ['negative_expression_required', 'Use a nonempty parameters.expression array with a type and value per clause. An asin field alone is insufficient.'],
  ['budget_increase_exceeds_50_percent', 'The requested budget increase exceeds the permitted limit. Review the policy before proceeding.'],
  ['bid_increase_exceeds_100_percent', 'The requested bid increase exceeds the permitted limit. Review the policy before proceeding.'],
  ['target.campaignId required for campaign update actions', 'Provide target.campaignId for the campaign change.'],
  ['Unknown or unpublished catalog action', 'Check the entity, action and ad product in ppc_amazon_catalog.'],
]);

const fields = new Set(('proposal target items action actions entity adProduct executionMode actionSchemaVersion parameters ' +
  'startDate endDate name state targetingType budgetType portfolioId dynamicBidding dynamicBiddingStrategy strategy placementBidding placement percentage extras bidding tactic costType ' +
  'scope amazonAccountId advertisingProfileId marketplaceId campaignId adGroupId keywordId targetId negativeKeywordId negativeTargetId ' +
  'productAdId keywordText matchType expression type value budget dailyBudget bid defaultBid preconditions expected amount currency ' +
  'executionMode recommendationCount analysisId requestId runId scheduledAt periodStart periodEnd timezone retry rerunNumber key status summary checks sources ' +
  'errors report evidenceIds evidence rationale expectedEffect revisionId kpiTargets scopeId after from to tag q checkKey sourceKey').split(' '));
const record = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
function safePath(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 140 && value.split('.').every(k => fields.has(k) || /^\d{1,4}$/.test(k));
}

export function nativeError(status: number, body: unknown): ServiceError {
  const failure = capacityFailure(status, body);
  if (failure) return new CapacityError(failure);
  const root = record(body);
  const gql = Array.isArray(root.errors) ? record(root.errors[0]) : {};
  const error = record(root.error ?? gql.extensions ?? root);
  const details = record(error.details);
  const code = typeof error.code === 'string' && /^[A-Z0-9_]{1,80}$/.test(error.code) ? error.code : 'NATIVE_REQUEST_REJECTED';
  const reason = typeof details.reason === 'string' ? details.reason : '';
  const paths = [details.field, details.expectedField, ...(Array.isArray(details.fields) ? details.fields.map(issue => record(issue).path) : [])];
  const campaignPath = (path: unknown): path is string =>
    (reason==='unknown_campaign_parameter' || reason==='invalid_campaign_parameter' || reason==='campaign_parameter_conflict') &&
    typeof path==='string' && path.length<=140 &&
    /^(?:proposal\.)?items\.\d{1,4}\.parameters(?:\.(?:[a-zA-Z][a-zA-Z0-9_]{0,63}|\d{1,4})){1,7}$/.test(path);
  const affected = [...new Set(paths.filter(p=>safePath(p) || campaignPath(p)))].slice(0, 5);
  let hint = reasonHints.get(reason);
  if (reason === 'invalid_automation_run_input' && affected.some(path => path.startsWith('proposal.'))) {
    hint = 'Check the proposal against ppc_amazon_catalog. Use string IDs and the Action field adGroupId, even if the data query calls it adgroupId.';
  }
  if (reason === 'positive_money_and_current_amount_required') {
    const field = details.rule === 'budget_increase' ? 'dailyBudget' : details.rule === 'default_bid_increase' ? 'defaultBid' : 'bid';
    hint = `Supply positive amounts in parameters.${field} (proposed) and preconditions.expected.${field} (current), including for reductions.`;
  } else if (/^(keyword|product_target)\.(update_bid|update_status|create) for SPONSORED_BRANDS requires campaignId and adGroupId$/.test(reason)) {
    hint = 'Sponsored Brands requires both campaignId and adGroupId in the target or parameters.';
  } else if (code === 'INVALID_FILTER') {
    hint = 'Check the filters supported by this section. Run history uses execution statuses, not document approval states.';
  } else if (code === 'TARGET_BUSY') {
    const matched = Array.isArray(details.targetIds) ? details.targetIds.filter(
      (v:unknown) => typeof v==='string' && /^[0-9]{1,40}$/.test(v)) : [];
    hint = 'This target already has an active proposal. Review that proposal before submitting another. ' +
      'Refresh check_proposal_conflicts for the affected items. Do not retry blindly.' +
      (matched.length ? ' Busy target IDs (first 10): '+matched.slice(0,10).join(', ')+'.' : '');
  } else if (reason === 'invalid_proposal_cursor') {
    hint = 'Start list_amazon_proposals again without after. Use the next cursor for this account and filter only.';
  } else if (code === 'ACTION_ACCOUNT_NOT_READY') {
    hint = 'Check the Ads connection for this account. Availability is unknown.';
  } else if (Object.keys(gql).length && status === 400) {
    const location = Array.isArray(gql.locations) ? record(gql.locations[0]) : {};
    hint = 'Check the query fields and input arguments against ppc_catalog.';
    if (Number.isSafeInteger(location.line) && Number.isSafeInteger(location.column)) {
      hint += ` Query line ${location.line}, column ${location.column}.`;
    }
  }
  const id = root.requestId ?? error.requestId;
  const correlation = typeof id === 'string' && /^(?:req_[A-Za-z0-9_-]{1,80}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(id)
    ? `Request ID ${id}.` : undefined;
  if (status === 409 && code === 'CONFLICT') {
    const conflict = parseRunConflict(details, correlation ? String(id) : undefined);
    if (conflict) return conflict;
  }
  if (!hint && status === 400) hint = 'Check the required fields and types before resubmitting. Do not guess missing values.';
  if (!hint && status === 409) hint = 'Read the current state before retrying. Do not repeat a conflicting write.';
  return new ServiceError(status, code, [
    hint, affected.length ? `Check ${affected.join(', ')}.` : undefined, correlation,
  ].filter(Boolean).join(' '));
}
