import test from 'node:test';
import assert from 'node:assert/strict';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {createServer} from '../dist/server.js';
import {NativeClient} from '../dist/native-client.js';
import {nativeError} from '../dist/native-errors.js';

async function harness(t, reply) {
  const session={mode:'native',origin:'https://api.example',consoleOrigin:'https://console.example',
    credentials:{agentToken:'test-agent',accessToken:'test-browser',expiresAt:Date.now()+600000}};
  const calls=[];
  const native=new NativeClient({load:async()=>session},async (url,options)=>{
    assert.equal(options.headers.authorization,'Bearer test-agent');
    calls.push([url,options.method,options.body && JSON.parse(options.body)]);
    return Response.json(reply);
  });
  const server=createServer(native,{legacy:false});
  const client=new Client({name:'read-test',version:'1'});
  const [a,b]=InMemoryTransport.createLinkedPair();
  await server.connect(a);await client.connect(b);
  t.after(async()=>{await client.close();await server.close()});
  return {client,calls};
}
const target={entity:'keyword',targetId:'9007199254741111'};
const args={accountId:'acct',targets:[target]};
test('both tools are read-only and listing forwards all account filters without converting an ID', async t=>{
  const row={proposalId:'prop_1',proposalVersion:1,createdAt:'2026-12-17T00:00:00.000Z',entity:'keyword',
    status:'QUEUED',executionMode:'provider_batch',itemCount:27,
    items:[{index:24,action:'update_bid',targetId:target.targetId,adProduct:'SPONSORED_PRODUCTS'}]};
  const {client,calls}=await harness(t,{data:[row],pageInfo:{next:'prop_1'}});
  const tools=(await client.listTools()).tools;
  for(const name of ['list_amazon_proposals','check_proposal_conflicts'])assert.equal(tools.find(t=>t.name===name).annotations.readOnlyHint,true);
  const filters={accountId:'acct',status:'QUEUED',...target,action:'update_bid',limit:2,after:'prop_4'};
  const res=await client.callTool({name:'list_amazon_proposals',arguments:filters});
  assert.deepEqual(res.structuredContent.result,{data:[row],pageInfo:{next:'prop_1'}});
  assert.equal(calls[0][1],'GET');
  const u=new URL(calls[0][0]);assert.equal(u.pathname,'/action/v1/action-proposals/amazon');
  assert.deepEqual(Object.fromEntries(u.searchParams),{...filters,limit:'2'});
});
test('preflight sends one bounded read and accepts a redacted busy match',async t=>{
  const reply={data:[{index:0,...target,busy:true,conflicts:[]}]};
  const {client,calls}=await harness(t,reply);
  const res=await client.callTool({name:'check_proposal_conflicts',arguments:args});
  assert.deepEqual(res.structuredContent.result,reply);
  assert.deepEqual(calls,[['https://api.example/action/v1/action-proposals/check-conflicts','POST',args]]);
  for(const bad of [[],[{...target,targetId:123}],[{...target,entity:'business_sop'}],[{...target,profileId:'other'}],Array(1001).fill(target)]){
    assert.equal((await client.callTool({name:'check_proposal_conflicts',arguments:{...args,targets:bad}})).isError,true);
  }
  assert.equal(calls.length,1);
});
test('a partial or mismatched result cannot become a clear check',async t=>{
  const {client}=await harness(t,{data:[]});
  for(const [name,input] of [['list_amazon_proposals',{accountId:'acct'}],['check_proposal_conflicts',args]]){
    const r=await client.callTool({name,arguments:input});
    assert.equal(r.isError,true);
  }
  const err=nativeError(409,{code:'TARGET_BUSY',details:{targetIds:['123','secret-value']}});
  assert.match(err.message,/check_proposal_conflicts.*123/);assert.doesNotMatch(err.message,/secret-value/);
});
