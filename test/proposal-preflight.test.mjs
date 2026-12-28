import test from 'node:test';
import assert from 'node:assert/strict';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {createServer} from '../dist/server.js';
import {NativeClient} from '../dist/native-client.js';
import {nativeError} from '../dist/native-errors.js';

const requestId='11111111-1111-4111-8111-111111111111';
const runId='22222222-2222-4222-8222-222222222222';
const base={scope:{amazonAccountId:'test-account'},adProduct:'SPONSORED_PRODUCTS'};
const decision={requestId,evidence:[{source:'fixture'}],rationale:'Test',expectedEffect:'Test'};
const budgetItem={action:'update_budget',actionSchemaVersion:'1.0',parameters:{dailyBudget:{amount:6}},
  preconditions:{expected:{dailyBudget:{amount:12}}}};
const budget={...base,entity:'campaign',actions:['update_budget'],target:{campaignId:'11'},items:[budgetItem]};
const grouping=(targetField,max=1000)=>({targetField,providerBatchMax:max,perItemMax:1000});
const rules=[
  {entity:'campaign',action:'update_budget',adProduct:base.adProduct,inputRequirements:{
    targetIds:['campaignId'],positiveAmounts:['parameters.dailyBudget','preconditions.expected.dailyBudget'],
    invalidAliases:{'parameters.budget':'parameters.dailyBudget','preconditions.expected.budget':'preconditions.expected.dailyBudget'},
    grouping:grouping('campaignId')}},
  {entity:'negative_keyword',action:'create',adProduct:base.adProduct,inputRequirements:{
    parentIds:['campaignId'],parameters:['keywordText','matchType'],grouping:grouping('negativeKeywordId',0)}},
  {entity:'keyword',action:'update_status',adProduct:'SPONSORED_BRANDS',inputRequirements:{
    targetIds:['keywordId'],parentIds:['campaignId','adGroupId'],parameters:['state'],grouping:grouping('keywordId')}},
];

async function fixture(t){
  const state={catalog:structuredClone(rules), reads:0, writes:[]};
  const session={mode:'native',origin:'https://api.example',consoleOrigin:'https://console.example',
    token:'local',savedAt:new Date().toISOString(),credentials:{accessToken:'fake',refreshToken:'fake',expiresAt:Date.now()+360000,
      userId:'user',organizationId:'org',agentTokenId:'test',agentToken:'private-agent'}};
  const native=new NativeClient({load:async()=>session},async(url,options)=>{
    if(options.method==='GET'){
      if (new URL(url).pathname === '/action/v1/catalog/keyword') {
        return Response.json({data:state.catalog.filter(row=>row.entity==='keyword')});
      }
      assert.equal(new URL(url).pathname,'/action/v1/catalog');
      state.reads++;
      return Response.json({data:state.catalog});
    }
    assert.equal(options.method,'POST');
    state.writes.push({url,body:JSON.parse(options.body)});
    return Response.json({data:{proposalId:'prop_test',proposalStatus:'PENDING_APPROVAL'}});
  });
  const server=createServer(native,{legacy:false});
  const client=new Client({name:'validation-test',version:'1'});
  const [a,b]=InMemoryTransport.createLinkedPair();
  await server.connect(a);
  await client.connect(b);
  t.after(async()=>{await client.close();await server.close()});
  state.call=(name,args)=>client.callTool({name,arguments:args});
  return state;
}
test('catalog detail selects the requested proposal guide without replacing the preflight index', async t=>{
  const f=await fixture(t);
  const guide={proposalExample:{entity:'keyword'},parameterSchema:{type:'object'},correction:'Supply both IDs.'};
  Object.assign(f.catalog[2].inputRequirements,guide);
  f.catalog.push({...f.catalog[2],action:'update_bid'}, {...f.catalog[2],adProduct:base.adProduct});
  const result=await f.call('ppc_amazon_catalog',{entity:'keyword',action:'update_status',adProduct:'SPONSORED_BRANDS'});
  assert.deepEqual(result.structuredContent.result.data,[f.catalog[2]]);
  assert.equal(f.reads,0);
  const all=await f.call('ppc_amazon_catalog',{});
  assert.equal(all.structuredContent.result.data.length,f.catalog.length);
  assert.equal(f.reads,1);
  assert.equal((await f.call('ppc_amazon_catalog',{entity:'../content'})).isError,true);
  assert.equal(f.writes.length,0);
});

test('an expanded budget schema does not trigger the campaign creation validator',async t=>{
  const f=await fixture(t);
  f.catalog[0].inputRequirements.parameterSchema={type:'object',properties:{dailyBudget:{anyOf:[{type:'object'}]}}};
  const response=await f.call('ppc_amazon_propose',{requestId,proposal:budget});
  assert.ok(!response.isError,response.content[0].text);
  assert.equal(f.writes.length,1);
  await blocked(f,'ppc_amazon_propose',{requestId,proposal:{...budget,items:[{...budgetItem,parameters:{budget:6}}]}},/dailyBudget/);
});

async function blocked(f,name,args,pattern){
  const n=f.writes.length, result=await f.call(name,args);
  assert.equal(result.isError,true);
  assert.match(result.content[0].text,pattern);
  assert.doesNotMatch(result.content[0].text,/private-agent|sensitive-input/);
  assert.equal(f.writes.length,n);
}
async function accepted(f,name,args,endpoint){
  const n=f.writes.length, result=await f.call(name,args);
  assert.ok(!result.isError,result.content[0].text);
  assert.equal(f.writes.length,n+1);
  const post=f.writes.at(-1);
  assert.equal(new URL(post.url).pathname,endpoint);
  assert.deepEqual(post.body.proposal,args.proposal);
  assert.equal(post.body.requestId,args.requestId);
}

test('campaign schemas identify nested fields and bad dates before direct or run submission',async t=>{
  const f=await fixture(t);
  const day={type:'string',format:'date'};
  const parameters={name:'Local',state:'PAUSED',targetingType:'MANUAL',dailyBudget:{amount:'10.00'}};
  const schema={type:'object',additionalProperties:false,required:Object.keys(parameters),properties:{
    name:{type:'string'},state:{type:'string',enum:['ENABLED','PAUSED']},targetingType:{type:'string'},
    dailyBudget:{anyOf:[{type:'object',additionalProperties:false,properties:{amount:{type:'string'}}},{type:'number'}]},
    startDate:day,endDate:day,
  }};
  f.catalog.push({entity:'campaign',action:'create',adProduct:base.adProduct,
    inputRequirements:{parameterSchema:schema,positiveAmounts:['parameters.dailyBudget'],grouping:grouping('campaignId',0)}});
  const proposal=change=>({...base,entity:'campaign',actions:['create'],
    items:[{action:'create',actionSchemaVersion:'1.0',parameters:{...parameters,...change}}]});
  const direct='ppc_amazon_propose', run='ppc_native_proposal_prepare';
  for(const [change,expected] of [
    [{startDtae:'sensitive-input'},/items\.0\.parameters\.startDtae/],
    [{dailyBudget:{amount:'5',typo:true}},/dailyBudget\.typo/],
    [{state:'INVALID'},/parameters\.state/],
    [{startDate:'2026-02-29'},/parameters\.startDate.*YYYY-MM-DD/],
    [{startDate:'2026-12-18',endDate:'2026-12-17'},/parameters\.endDate/],
  ])await blocked(f,direct,{requestId,proposal:proposal(change)},expected);
  await blocked(f,run,{...decision,runId,key:'retry',proposal:proposal({startDtae:1})},/parameters\.startDtae/);
  await accepted(f,direct,{requestId,proposal:proposal({startDate:'2028-02-29'})},'/action/v1/action-proposals/direct-amazon');
  await accepted(f,run,{...decision,runId,key:'retry',proposal:proposal({})},'/action/v1/automation/runs/'+runId+'/proposals');
});

test('campaign error guidance keeps only bounded paths and no provider values',async()=>{
  const {nativeError}=await import('../dist/native-errors.js');
  const response=field=>nativeError(400,{code:'VALIDATION_ERROR',message:'sensitive-input',
    details:{field,reason:'unknown_campaign_parameter',correction:'sensitive-input'}}).message;
  assert.match(response('items.0.parameters.startDtae'),/items\.0\.parameters\.startDtae/);
  assert.doesNotMatch(response('items.0.parameters.bad\nsensitive-input'),/sensitive-input/);
  assert.doesNotMatch(response('items.0.parameters.startDtae'),/sensitive-input/);
  assert.doesNotMatch(response('other.secret.value'),/other.secret.value/);
});

test('run budget errors identify the path before POST, then preserve the valid claim and key',async t=>{
  const f=await fixture(t), name='ppc_native_proposal_prepare';
  const args={...decision,runId,key:'same-key',proposal:budget};
  for(const [change,error] of [
    [{parameters:{budget:'sensitive-input'}},/items\.0\.parameters\.budget.*parameters\.dailyBudget/],
    [{preconditions:{expected:{budget:12}}},/preconditions\.expected\.budget.*preconditions\.expected\.dailyBudget/],
    [{preconditions:{}},/items\.0\.preconditions\.expected\.dailyBudget/],
    [{parameters:{dailyBudget:{amount:0}}},/positive proposed/],
  ])await blocked(f,name,{...args,proposal:{...budget,items:[{...budgetItem,...change}]}},error);
  await accepted(f,name,args,'/action/v1/automation/runs/'+runId+'/proposals');
  assert.equal(f.writes[0].body.key,args.key);
  assert.equal(f.reads,1);
});

test('two negative creations require separate proposals, while a three-target budget batch is allowed',async t=>{
  const f=await fixture(t), name='ppc_amazon_propose';
  const negatives={...base,entity:'negative_keyword',actions:['create'],executionMode:'provider_batch',
    items:['first','second'].map(keywordText=>({action:'create',actionSchemaVersion:'1.0',parameters:{campaignId:'101',keywordText,matchType:'EXACT'}}))};
  await blocked(f,name,{requestId,proposal:negatives},/provider_batch.*one per change/);
  await blocked(f,name,{requestId,proposal:{...negatives,executionMode:'per_item'}},/one for one/);
  for(const [index,item] of negatives.items.entries()) {
    const args={requestId:index?runId:requestId,proposal:{...negatives,items:[item],executionMode:'per_item'}};
    await accepted(f,name,args,'/action/v1/action-proposals/direct-amazon');
  }
  const batch={...base,entity:'campaign',actions:['update_budget'],executionMode:'provider_batch',
    items:['11','12','13'].map(campaignId=>({...budgetItem,target:{campaignId}}))};
  await blocked(f,name,{requestId,proposal:{...batch,items:[batch.items[0],batch.items[0]]}},/items\.1\.target\.campaignId.*distinct/);
  await blocked(f,name,{requestId,proposal:{...batch,actions:['update_budget','update_budget']}},/single action/);
  await accepted(f,name,{requestId:'33333333-3333-4333-8333-333333333333',proposal:batch},'/action/v1/action-proposals/direct-amazon');
});

test('SB pause requires both parents, refuses conflicting IDs and preserves the state precondition',async t=>{
  const f=await fixture(t), name='ppc_ad_hoc_proposal_prepare';
  const args={...decision,periodStart:'2026-11-01T00:00:00Z',periodEnd:'2026-12-01T00:00:00Z',timezone:'UTC'};
  const pause={...base,entity:'keyword',adProduct:'SPONSORED_BRANDS',actions:['update_status'],
    target:{keywordId:'123'},items:[{action:'update_status',actionSchemaVersion:'1.0',parameters:{state:'PAUSED'},preconditions:{expected:{state:'ENABLED'}}}]};
  await blocked(f,name,{...args,proposal:pause},/campaignId and adGroupId/);
  pause.target.campaignId='100';
  await blocked(f,name,{...args,proposal:pause},/items\.0\.parameters\.adGroupId/);
  pause.target.adGroupId='200';
  const conflict=structuredClone(pause);
  conflict.items[0].parameters.adGroupId='300';
  await blocked(f,name,{...args,proposal:conflict},/same parent/);
  await accepted(f,name,{...args,proposal:pause},'/action/v1/automation/proposals');
});

test('catalog refresh changes validation without a release and invalid responses never trigger a write',async t=>{
  const f=await fixture(t);
  await f.call('ppc_amazon_catalog',{});
  f.catalog[0].inputRequirements.parameters=['testField'];
  await f.call('ppc_amazon_catalog',{});
  await blocked(f,'ppc_amazon_propose',{requestId,proposal:budget},/parameters.testField/);
  f.catalog=null;
  await f.call('ppc_amazon_catalog',{});
  await blocked(f,'ppc_amazon_propose',{requestId,proposal:budget},/INVALID_ACTION_CATALOG/);
});

test('the catalog action limit applies to run envelopes separately from provider batch size',async t=>{
  const f=await fixture(t);
  f.catalog[0].inputRequirements.grouping.automationActionMax=1;
  const proposal={...budget,actions:['update_budget','update_budget'],items:[budgetItem,budgetItem]};
  await blocked(f,'ppc_native_proposal_prepare',{...decision,runId,key:'budget',proposal},/at most 1 action/);
  await accepted(f,'ppc_amazon_propose',{requestId,proposal},'/action/v1/action-proposals/direct-amazon');
});

test('server validation hints preserve safe fields without echoing arbitrary server details',()=>{
  const error=nativeError(400,{code:'VALIDATION_ERROR',requestId:'req_test',details:{reason:'unknown_budget_field',
    field:'items.2.parameters.budget',expectedField:'items.2.parameters.dailyBudget',correction:'sensitive-input'}});
  assert.match(error.message,/items.2.parameters.budget.*items.2.parameters.dailyBudget.*req_test/);
  assert.doesNotMatch(error.message,/sensitive-input/);
  assert.match(nativeError(400,{error:{code:'VALIDATION_ERROR',details:{reason:'batch_unsupported'}}}).message,/one proposal per change/);
});
