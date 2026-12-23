import test from 'node:test';
import assert from 'node:assert/strict';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {createServer} from '../dist/server.js';
import {nativeError} from '../dist/native-errors.js';

test('the reviewer receives linked impact and must supply an explicit paired decision',async t=>{
  const impactHash='b'.repeat(64), calls=[];
  const impact={impactHash,analyses:[{id:'analysis1',title:'Budget',pinnedRevision:4}],nextRevision:5,proposals:[]};
  const server=createServer({request:async(method,path,args)=>{
    if(method==='GET')return {data:{linkedImpact:impact}};
    calls.push({path,args});return {data:{status:'QUEUED'}};
  }},{legacy:false});
  const client=new Client({name:'review',version:'1'});
  const [a,b]=InMemoryTransport.createLinkedPair();
  await server.connect(a);await client.connect(b);
  t.after(async()=>{await client.close();await server.close()});
  const review=await client.callTool({name:'ppc_review_prepare',arguments:{proposalIds:['prop_1']}});
  assert.deepEqual(review.structuredContent.result.proposals[0].data.linkedImpact,impact);
  const decide=opts=>client.callTool({name:'ppc_proposal_approve',
    arguments:{proposalId:'prop_1',expectedVersion:2,payloadHash:'a'.repeat(64),...opts}});
  for(const bad of [{impactHash},{linkDecision:'update_links'},{impactHash,linkDecision:'always'},{impactHash:'x',linkDecision:'document_only'}]){
    assert.equal((await decide(bad)).isError,true);
  }
  assert.equal(calls.length,0);
  for(const linkDecision of ['update_links','document_only']){
    assert.ok(!(await decide({impactHash,linkDecision})).isError);
    assert.deepEqual(calls.at(-1).args,{expectedVersion:2,payloadHash:'a'.repeat(64),linkDecision,impactHash});
  }
  assert.ok(!(await decide({})).isError);
  assert.equal(calls.at(-1).args.linkDecision,undefined);
});
test('stale impact errors direct a new review without disclosing private records',()=>{
  for(const reason of ['linked_impact_changed','linked_analysis_in_flight','linked_impact_review_required']){
    const error=nativeError(409,{code:'CONFLICT',details:{reason,recordName:'secret'}});
    assert.match(error.message,/ppc_review_prepare/);assert.doesNotMatch(error.message,/secret/);
  }
});
