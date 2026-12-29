import assert from 'node:assert/strict';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../dist/server.js';
import { NativeClient } from '../dist/native-client.js';
import { ServiceClient } from '../dist/client.js';
import { nativeError } from '../dist/native-errors.js';

const origin = 'https://synthetic.invalid';
async function invoke(t, response, status, tool = { name: 'ppc_account_briefing', arguments: { accountId: 'synthetic' } }) {
  let calls = 0;
  const store = { load: async () => ({ mode: 'native', origin, consoleOrigin: origin,
    credentials: { expiresAt: Date.now() + 600000, agentToken: 'synthetic' } }) };
  const server = createServer(new NativeClient(store, async () => {
    calls++;
    return Response.json(response, { status });
  }), { legacy: false });
  const [left, right] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'capacity-test', version: '1' });
  await server.connect(left);
  await client.connect(right);
  t.after(async () => { await client.close(); await server.close(); });
  const result = await client.callTool(tool);
  assert.equal(calls, 1);
  return result;
}

const code = 'ACCOUNT_CAPACITY_BLOCKED';
const usage = { dimension: 'CAMPAIGNS', used: 520, limit: 500, coverage: 'PARTIAL' };
const details = { accountId: 'synthetic', exceeded: [{ ...usage, secret: 'UNTRUSTED' }],
  upgradeUrl: 'https://UNTRUSTED.invalid', provider: 'UNTRUSTED' };
const denial = { code, details, message: 'UNTRUSTED forbidden' };
const graceUntil = '2026-01-12T00:00:00.000Z';

for (const [status, response] of [
  [200, { data: { partial: 'UNTRUSTED' }, errors: [{ extensions: { code: 'OTHER' } }, { extensions: denial }] }],
  [403, denial], [403, { error: denial }],
]) {
  test('MCP ' + status + ' ' + (response.error ? 'nested' : 'direct') + ' reports a safe business refusal once', async t => {
    const result = await invoke(t, response, status);
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /ACCOUNT_CAPACITY_BLOCKED/);
    assert.match(result.content[0].text, /https:\/\/console\.commercespine\.com\/settings\/billing/);
    assert.doesNotMatch(JSON.stringify(result), /UNTRUSTED|Correct the query|login|connect an account/i);
    assert.deepEqual(result.structuredContent.error.details.exceeded, [usage]);
  });
}

test('MCP keeps useful data, the grace deadline and filtered scope without raw links', async t => {
  const result = await invoke(t, { data: { accountBriefing: { accountId: 'synthetic' } }, extensions: {
    capacityWarnings: [{ ...details, graceUntil }], capacityFiltered: [{ ...denial.details, code }],
  } }, 200);
  assert.ok(!result.isError);
  const data = result.structuredContent.result;
  assert.equal(data.capacityWarnings[0].graceUntil, graceUntil);
  assert.equal(data.capacityFiltered[0].code, code);
  assert.equal((data.accountBriefing ?? data).accountId, 'synthetic');
  assert.doesNotMatch(JSON.stringify(result), /UNTRUSTED/);
});

test('raw data query refuses partial results, legacy HTTP and native auth are distinct', async t => {
  const result = await invoke(t, { errors: [{ extensions: denial }] }, 200,
    { name: 'ppc_data_query', arguments: { query: '{amazonAccounts{id}}' } });
  assert.equal(result.isError, true);
  assert.equal(result.structuredContent.error.code, code);
  const legacy = new ServiceClient(origin, async () => 'synthetic', async () => Response.json(denial, { status: 403 }));
  await assert.rejects(legacy.request('GET', '/v1/catalog'), e => e.code === code && e.status === 403);
  assert.equal(nativeError(401, denial).status, 401);
});
