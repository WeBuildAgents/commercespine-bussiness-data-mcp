import test from 'node:test'
import assert from 'node:assert/strict'

// Staging only. No credentials, account, valid payload or external provider call.
// Run with CS_STAGING_SMOKE=1 node --test test/staging-campaign-structure.test.mjs
const stagingCheck=process.env.CS_STAGING_SMOKE==='1'?test:test.skip
const origin='https://staging-console.commercespine.com'
const request=(path,options={})=>fetch(origin+path,{
  ...options,redirect:'error',signal:AbortSignal.timeout(20000),
})
stagingCheck('staging rejects unauthenticated campaign structure submissions',async()=>{
  const res=await request('/action/v1/amazon/campaign-structures',{
    method:'POST',headers:{'content-type':'application/json'},body:'{}',
  })
  console.log('campaign route HTTP',res.status)
  if(![401,403].includes(res.status)){
    const catalog=await request('/action/v1/catalog')
    console.log('staging catalog HTTP',catalog.status,'route content type',res.headers.get('content-type'))
  }
  assert.ok([401,403].includes(res.status))
  assert.match(res.headers.get('content-type')??'',/json/i)
})
stagingCheck('staging serves the new Action Queue review from the Console entrypoint',async()=>{
  const index=await request('/')
  assert.equal(index.status,200)
  const html=await index.text()
  const main=html.match(/<script[^>]*src="(\/assets\/[\w.-]+\.js)"/)?.[1]
  assert.ok(main,'expected staging entry script')
  const bundle=await request(main)
  assert.equal(bundle.status,200)
  let code=await bundle.text()
  const lazy=code.match(/(?:assets\/|\.\/)(ActionQueuePage-[\w-]+\.js)/)?.[1]
  if(lazy){
    const page=await request('/assets/'+lazy)
    assert.equal(page.status,200)
    code+=await page.text()
  }
  console.log('Console staging bundle',main,lazy)
  assert.ok(code.includes('Approve full campaign'),'expected campaign review control')
  assert.ok(code.includes('structure_jsonb'),'expected structure field')
})
