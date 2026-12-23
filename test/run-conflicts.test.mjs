import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../dist/server.js';
import { nativeError } from '../dist/native-errors.js';
import { NativeClient } from '../dist/native-client.js';

const analysisId = randomUUID(), runId = randomUUID(), recordId = randomUUID();
const root = conflicts => ({requestId:'req_run_test', error:{code:'CONFLICT', message:'private',
  details:{analysisId, reason:'linked_context_missing_stale_unapproved_or_inaccessible', conflicts}}});
const pin = {recordType:'business_sop',recordId,pinnedRevision:1,currentRevision:3};

test('native run start returns safe readable and structured conflicts through the SDK', async t => {
  const hiddenId = randomUUID();
  const body = root([
    {...pin,reason:'LINKED_REVISION_OUTDATED',recordName:'private',suggestedAction:'private',body:'private'},
    {...pin,recordId:hiddenId,reason:'LINKED_RECORD_UNAVAILABLE',title:'private'},
  ]);
  const native = new NativeClient({load:async()=>({mode:'native',origin:'https://api.example',
    consoleOrigin:'https://console.example',credentials:{accessToken:'private',agentToken:'private',
      refreshToken:'private',expiresAt:Date.now()+3600000,agentTokenId:'token_1',userId:'user_1',organizationId:'org_1'}})},
    async()=>Response.json(body,{status:409}));
  const server=createServer(native,{legacy:false}), client=new Client({name:'conflicts-test',version:'1'});
  const [a,b]=InMemoryTransport.createLinkedPair();
  await server.connect(a);
  await client.connect(b);
  t.after(async()=>{await client.close();await server.close()});
  const result=await client.callTool({name:'ppc_native_run_start',arguments:{analysisId,requestId:randomUUID(),
    scheduledAt:'2026-12-15T12:00:00Z',periodStart:'2026-12-01T00:00:00Z',periodEnd:'2026-12-08T00:00:00Z',timezone:'UTC'}});
  assert.equal(result.isError,true);
  assert.match(result.content[0].text,/pinned revision 1, current revision 3/);
  assert.match(result.content[0].text,/LINKED_RECORD_UNAVAILABLE/);
  assert.deepEqual(result.structuredContent,{code:'CONFLICT',requestId:'req_run_test',details:{analysisId,conflicts:[
    {...pin,reason:'LINKED_REVISION_OUTDATED',suggestedAction:'RESUBMIT_ANALYSIS'},
    {reason:'LINKED_RECORD_UNAVAILABLE',suggestedAction:'CHECK_LINK_AND_ACCESS'},
  ]}});
  assert.doesNotMatch(JSON.stringify(result),/private/);
  assert.ok(!JSON.stringify(result).includes(hiddenId));
});

test('all known reasons have local guidance, validated dates and scoped run IDs',()=>{
  for(const [reason,action] of Object.entries({
    LINKED_REVISION_OUTDATED:'RESUBMIT_ANALYSIS',
    LINKED_RECORD_NOT_APPROVED:'REQUEST_APPROVAL',
    LINKED_RECORD_EXPIRED:'REQUEST_VALID_REVISION',
    LINKED_RECORD_NOT_YET_EFFECTIVE:'WAIT_UNTIL_EFFECTIVE',
    LINKED_RECORD_ARCHIVED:'REPLACE_LINK',
    LINKED_RECORD_UNAVAILABLE:'CHECK_LINK_AND_ACCESS',
    LINKED_KPI_INCOMPLETE:'COMPLETE_KPI',
    ANALYSIS_DISABLED:'REQUEST_ACTIVATION',
    ANALYSIS_NOT_ASSIGNED:'CHECK_ASSIGNMENT',
    ANALYSIS_INSTRUCTIONS_INVALID:'REVIEW_INSTRUCTIONS',
    RUN_ALREADY_IN_PROGRESS:'READ_EXISTING_RUN',
    ANALYSIS_CHANGED_DURING_RUN:'REVIEW_RUN_CONTEXT',
  })){
    const date='2026-12-23T23:00:00.000Z';
    const body=root([{...pin,reason,effectiveFrom:date}]);
    body.error.details.runId=runId;
    const error=nativeError(409,body);
    assert.ok(error.message.includes(reason));
    assert.equal(error.diagnostic.details.conflicts[0].suggestedAction,action);
    if(['LINKED_RECORD_UNAVAILABLE','LINKED_RECORD_NOT_APPROVED','LINKED_KPI_INCOMPLETE'].includes(reason)){
      assert.ok(!JSON.stringify(error.diagnostic).includes(recordId));
      assert.ok(!error.message.includes(recordId));
    }
    if(reason==='LINKED_RECORD_NOT_YET_EFFECTIVE') assert.ok(error.message.includes(date));
    assert.equal(error.diagnostic.details.runId,['RUN_ALREADY_IN_PROGRESS','ANALYSIS_CHANGED_DURING_RUN'].includes(reason)?runId:undefined);
  }
});

test('legacy, malformed or unrelated errors retain generic handling',()=>{
  for(const conflicts of [undefined,[],[{reason:'private'}],[{reason:'constructor'}],
    [{...pin,recordId:'private',reason:'LINKED_RECORD_EXPIRED'}],
    [{...pin,effectiveTo:'private',reason:'LINKED_RECORD_EXPIRED'}]]){
    const error=nativeError(409,root(conflicts));
    assert.equal(error.diagnostic,undefined);
    assert.doesNotMatch(error.message,/private/);
    assert.match(error.message,/Check access, approval and revision dates/);
  }
  assert.equal(nativeError(400,root([{reason:'ANALYSIS_DISABLED'}])).diagnostic,undefined);
});
