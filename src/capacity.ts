// Report business decisions without echoing provider text or following upstream links.
const billing = 'https://console.commercespine.com/settings/billing';
const reasons = new Map([
  ['ACCOUNT_CAPACITY_BLOCKED', 'The account exceeds its plan. Review usage or upgrade.'],
  ['ACCOUNT_CAPACITY_PENDING', 'Eligibility is pending. Check https://console.commercespine.com/accounts'],
  ['ACCOUNT_SLOT_LIMIT_REACHED', 'The plan has no available account slot.'],
  ['SELECTION_REQUIRED', 'Select which accounts to keep.'],
]);

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const timestamp = (value: unknown) => typeof value === 'string'
  && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/.test(value) && Number.isFinite(Date.parse(value));

function details(input: unknown, link: boolean) {
  const { accountId, measuredAt, graceUntil, exceeded } = record(input);
  const usage = (Array.isArray(exceeded) ? exceeded : []).flatMap(item => {
    const { dimension, used, limit, coverage } = record(item);
    if ((dimension !== 'ASINS' && dimension !== 'CAMPAIGNS')
      || !Number.isSafeInteger(used) || Number(used) < 0 || !Number.isSafeInteger(limit) || Number(limit) < 1) return [];
    return [{ dimension, used, limit, coverage: coverage === 'COMPLETE' || coverage === 'PARTIAL' ? coverage : 'UNAVAILABLE' }];
  }).slice(0, 2);
  return {
    ...(typeof accountId === 'string' && /^[\w-]{1,128}$/.test(accountId) && { accountId }),
    ...(timestamp(measuredAt) && { measuredAt }),
    ...(timestamp(graceUntil) && { graceUntil }),
    ...(usage.length > 0 && { exceeded: usage }),
    ...(link && { upgradeUrl: billing }),
  };
}

export function capacityFailure(status: number, body: unknown) {
  if (![200, 403, 409].includes(status)) return;
  const root = record(body);
  const errors = Array.isArray(root.errors) ? root.errors.map(e => record(record(e).extensions)) : [];
  if (status !== 200) errors.push(record(root.error), root);
  for (const error of errors) {
    const code = error.code;
    if (typeof code !== 'string' || !reasons.has(code)) continue;
    return {
      code, message: reasons.get(code)!, details: details(error.details, code !== 'ACCOUNT_CAPACITY_PENDING'),
    };
  }
}

export function capacityNotices(body: unknown) {
  const root = record(body);
  const result: Record<string, unknown[]> = {};
  for (const key of ['capacityWarnings', 'capacityFiltered']) {
    const rows = record(root.extensions)[key] ?? record(root.meta)[key];
    if (!Array.isArray(rows)) continue;
    const entries = [];
    for (const row of rows) {
      const { code } = record(row);
      const safe = details(row, key === 'capacityWarnings' || code === 'ACCOUNT_CAPACITY_BLOCKED');
      if (!safe.accountId && !safe.exceeded && !safe.graceUntil) continue;
      entries.push({ ...safe, ...(typeof code === 'string' && (reasons.has(code) || code === 'ACTION_ACCOUNT_NOT_READY') && { code }) });
    }
    if (entries.length) result[key] = entries;
  }
  return result;
}

// Keep the native response envelope for raw GraphQL and Action tools.
export function safeEnvelope(value: unknown) {
  const root = record(value);
  let result = value;
  for (const field of ['extensions', 'meta']) {
    const metadata = record(root[field]);
    if (!('capacityWarnings' in metadata || 'capacityFiltered' in metadata)) continue;
    const { capacityWarnings, capacityFiltered, ...rest } = metadata;
    result = { ...record(result), [field]: { ...rest, ...capacityNotices({ [field]: metadata }) } };
  }
  return result;
}

// Unwrapped GraphQL tools retain their usual shape. Arrays and colliding aliases
// require an envelope to keep all original fields intact.
export function withCapacity(data: unknown, body: unknown) {
  const notices = capacityNotices(body);
  const keys = Object.keys(notices);
  if (!keys.length) return data;
  const fields = record(data);
  return fields !== data || keys.some(key => Object.hasOwn(fields, key))
    ? { data, ...notices } : { ...fields, ...notices };
}
