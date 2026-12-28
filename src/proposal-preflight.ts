import {checkCampaignParameters} from './campaign-parameters.js';
import {z} from 'zod';
import {ServiceError} from './client.js';

// Only interpret the published data contract. Never evaluate rules, run snippets
// from the catalog or interpolate untrusted values from a proposed change.
const field = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/);
const path = z.string().regex(/^(parameters|preconditions\.expected)\.[a-zA-Z][a-zA-Z0-9_]{0,63}$/);
const requirements = z.object({
  parameterSchema: z.record(z.string(), z.unknown()).optional(),
  targetIds: z.array(field).optional(),
  parentIds: z.array(field).optional(),
  parameters: z.array(field).optional(),
  positiveAmounts: z.array(path).optional(),
  invalidAliases: z.record(path, path).optional(),
  grouping: z.object({
    targetField: field,
    perItemMax: z.number().int().positive(),
    automationActionMax: z.number().int().positive().optional(),
    providerBatchMax: z.number().int().nonnegative(),
    negativeScope: z.enum(['sameLevel','adGroupOnly']).optional(),
  }).optional(),
});
const catalog = z.array(z.object({
  entity: field, action: field, adProduct: field,
  inputRequirements: requirements.nullish(),
}));
type Rules = z.infer<typeof requirements>;
type Data = Record<string, unknown>;
const record = (value: unknown): Data =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Data : {};
const valueAt = (obj: Data, key: string): unknown =>
  key.split('.').reduce<unknown>((v,k) => Object.hasOwn(record(v),k) ? record(v)[k] : undefined, obj);
const id = (v: unknown) => typeof v === 'string' && v.trim() !== '' && v.trim() === v;

function invalid(field: string, hint: string): never {
  throw new ServiceError(400, 'PROPOSAL_PREFLIGHT_FAILED', field + ': ' + hint + ' No proposal was sent.');
}

function validateFields(item: Data, index: number, shared: Data, rules: Rules, batch: boolean, campaignCreate: boolean) {
  const prefix = 'items.' + index + '.';
  const params = record(item.parameters), target = record(item.target);
  for (const [wrong, right] of Object.entries(rules.invalidAliases ?? {})) {
    if (valueAt(item, wrong) !== undefined)
      invalid(prefix + wrong, 'Unknown field. Use ' + prefix + right + ' instead.');
  }
  if (campaignCreate && rules.parameterSchema) checkCampaignParameters(params,rules.parameterSchema,prefix+'parameters');
  for (const key of rules.positiveAmounts ?? []) {
    const raw = valueAt(item, key);
    const amount = record(raw).amount ?? raw;
    if ((typeof amount !== 'string' && typeof amount !== 'number') || !Number.isFinite(Number(amount)) || Number(amount) <= 0)
      invalid(prefix + key, rules.positiveAmounts!.length===1 ? 'Supply a positive amount.' : 'Provide positive proposed and current amounts, including for reductions. Check ' + rules.positiveAmounts!.join(' and ') + '.');
  }
  for (const key of rules.targetIds ?? []) {
    if (!id((batch ? target : shared)[key]))
      invalid((batch ? prefix : '') + 'target.' + key, 'Supply the exact target ID as a string.');
  }
  for (const key of rules.parentIds ?? []) {
    const parents = [params[key], target[key], shared[key]].filter(value => value != null);
    if (!parents.length || parents.some(v => !id(v) && !(typeof v === 'number' && Number.isSafeInteger(v) && v > 0)))
      invalid(prefix + 'parameters.' + key, 'Supply ' + rules.parentIds!.join(' and ') + ' in target or parameters. Copy the IDs as strings.');
    if (new Set(parents.map(String)).size > 1)
      invalid(prefix + 'parameters.' + key, 'Use the same parent ID in the target and parameters.');
  }
  for (const key of rules.parameters ?? []) {
    const v = params[key];
    if (v == null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length))
      invalid(prefix + 'parameters.' + key, 'Supply the required parameter from the action catalog.');
  }
}

// Preflight has no side effects. The service remains authoritative for access,
// live limits, duplicate targets, approval and execution.
export function checkProposal(input: unknown, entries: unknown, automation: boolean): void {
  const parsed = catalog.safeParse(entries);
  if (!parsed.success || !parsed.data.length)
    throw new ServiceError(502, 'INVALID_ACTION_CATALOG', 'Refresh ppc_amazon_catalog before retrying. No proposal was sent.');
  const proposal = record(input);
  const items = Array.isArray(proposal.items) ? proposal.items.map(record) : [];
  const actions = Array.isArray(proposal.actions) ? proposal.actions : [];
  if (!items.length) invalid('items', 'Supply at least one change.');
  if (!actions.length) invalid('actions', 'Supply the action names.');
  const product = proposal.adProduct ?? 'SPONSORED_PRODUCTS';
  const rules = items.map((item, index) => {
    const entry = parsed.data.find(e => e.entity === proposal.entity && e.action === item.action && e.adProduct === product);
    if (!entry) invalid('items.' + index + '.action', 'Check the published entity, ad product and action in ppc_amazon_catalog.');
    return entry.inputRequirements ?? {};
  });
  const shared = record(proposal.target);
  const group = rules[0]?.grouping;
  if (automation && group?.automationActionMax && actions.length > group.automationActionMax)
    invalid('actions', 'An analysis proposal allows at most ' + group.automationActionMax + ' action names.');
  const field = group?.targetField ?? rules[0]?.targetIds?.[0];
  const ids = items.map(item => field ? record(item.target)[field] : undefined);
  const batch = proposal.executionMode === 'provider_batch' ||
    (proposal.executionMode == null && !!field && !shared[field] && ids.every(id) && new Set(ids).size === ids.length);
  if (proposal.executionMode != null && !['provider_batch', 'per_item'].includes(String(proposal.executionMode)))
    invalid('executionMode', 'Use per_item or provider_batch.');
  if (batch) {
    if (group?.providerBatchMax === 0)
      invalid('executionMode', 'This operation cannot use provider_batch. Submit separate proposals, one per change.');
    if (proposal.target != null) invalid('target', 'Omit the proposal target and put a distinct target on each item.');
    if (actions.length !== 1) invalid('actions', 'Declare a single action once for the entire batch.');
    if (group && items.length > group.providerBatchMax) invalid('items', 'Reduce the batch to at most ' + group.providerBatchMax + ' items.');
  } else if (actions.length !== items.length) {
    invalid('actions', 'In per_item mode match actions to items one for one, in order. For separate creations submit one proposal per change.');
  }
  const seen = new Set<unknown>();
  items.forEach((item, i) => {
    const prefix = 'items.' + i + '.';
    if (actions[batch ? 0 : i] !== item.action)
      invalid(prefix + 'action', batch ? 'All items must have the same action. Separate different actions.' : 'Match actions and items in the same order.');
    const grouping = rules[i]!.grouping;
    if (batch && field) {
      if (!id(ids[i])) invalid(prefix + 'target.' + field, 'Provide a target ID on each item.');
      if (seen.has(ids[i])) invalid(prefix + 'target.' + field, 'Each batch target must be distinct.');
      seen.add(ids[i]);
      if (grouping?.negativeScope) {
        const {campaignId, adGroupId} = record(item.parameters);
        if ((!campaignId && !adGroupId) || Boolean(adGroupId) !== Boolean(record(items[0]?.parameters).adGroupId)
          || (grouping.negativeScope === 'adGroupOnly' && !adGroupId))
          invalid(prefix + 'parameters', 'Keep all removals at one supported scope. Check the required parent IDs.');
      }
    }
    if (!batch && grouping && items.length > grouping.perItemMax)
      invalid('items', 'This change allows at most ' + grouping.perItemMax + ' item(s) per proposal.');
    if (!batch && field && ids[i] != null && shared[field] != null && ids[i] !== shared[field])
      invalid(prefix + 'target.' + field, 'Use one shared target or a supported provider_batch.');
    validateFields(item, i, shared, rules[i]!, batch, proposal.entity === 'campaign' && item.action === 'create');
  });
}
