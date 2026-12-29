import test from 'node:test'
import assert from 'node:assert/strict'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js'
import {createServer} from '../dist/server.js'
import {NativeClient} from '../dist/native-client.js'

test('one MCP call prepares the whole plan and never approves it',async t=>{
  const calls=[]
  const native=new NativeClient({async load(){return {
    mode:'native',origin:'https://api.example',consoleOrigin:'https://console.example',
    token:'fixture',savedAt:new Date().toISOString(),credentials:{
      accessToken:'fixture',refreshToken:'fixture',expiresAt:Date.now()+3600000,
      agentToken:'fixture-agent',agentTokenId:'t',userId:'u',organizationId:'o',
    },
  }}},async (url,options)=>{
    calls.push([url,options.method,options.body ? JSON.parse(options.body) : undefined])
    if(options.method==='GET')return Response.json({data:{items:[{structure_jsonb:{}}]}})
    return Response.json({proposalId:'p',proposalStatus:'PENDING_APPROVAL'})
  })
  const server=createServer(native,{legacy:false})
  const client=new Client({name:'campaign-test',version:'1'})
  const [a,b]=InMemoryTransport.createLinkedPair()
  await server.connect(a)
  await client.connect(b)
  t.after(async()=>{await client.close();await server.close()})
  const args={requestId:'11111111-1111-4111-8111-111111111111',amazonAccountId:'one',
    adProduct:'SPONSORED_PRODUCTS',campaign:{name:'Demo',state:'PAUSED',targetingType:'MANUAL',
    dailyBudget:10,adGroups:['A','B'].map(name=>({name,defaultBid:1,
      keywords:Array.from({length:5},(_,n)=>({keywordText:name+n,matchType:'EXACT',bid:1}))}))}}
  const name='ppc_amazon_campaign_structure'
  const result=await client.callTool({name,arguments:args})
  assert.ok(!result.isError,JSON.stringify(result.content))
  const reviewUrl='https://console.example/execution/action-queue?range=7&compare=0#action-queue-p-title'
  assert.equal(result.structuredContent.result.reviewUrl,reviewUrl)
  assert.deepEqual(calls,[['https://api.example/action/v1/amazon/campaign-structures','POST',args]])
  args.campaign.adGroups[1].keywords[2].bid=-1
  assert.ok((await client.callTool({name,arguments:args})).isError)
  assert.equal(calls.length,1)
  const review=await client.callTool({name:'ppc_review_prepare',arguments:{proposalIds:['p','prop_2']}})
  assert.ok(!review.isError,JSON.stringify(review.content))
  assert.deepEqual(review.structuredContent.result.proposals.map(p=>p.reviewUrl),[
    reviewUrl, 'https://console.example/execution/action-queue?range=7&compare=0#action-queue-prop_2-title',
  ])
  assert.deepEqual(calls.slice(1),['p','prop_2'].map(id=>[
    'https://api.example/action/v1/action-proposals/'+id,'GET',undefined,
  ]))
})
