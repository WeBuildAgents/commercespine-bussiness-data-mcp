import test from 'node:test';
import assert from 'node:assert/strict';
import {Server} from 'node:http';
import {Readable} from 'node:stream';
import {runInNewContext} from 'node:vm';
import {nativeLogin,defaultApi,defaultConsole} from '../dist/native-login.js';
import {NativeClient} from '../dist/native-client.js';

const token = 'cs_live_' + 'a'.repeat(43);
const identity = {id:'me',email:'test@example.com',connectionId:'conn',organization:{id:'org',status:'ACTIVE'},status:'ACTIVE',mustResetPassword:false};
const response = (data,status=200)=>Response.json({data},{status});
function memory(){return {async load(){return this.value},async save(v){this.value=v}}}

// Exercise the real listener with synthetic requests, including in sandboxes blocking loopback clients.
function listen(t) {
  let server;
  const start=Server.prototype.listen;
  t.mock.method(Server.prototype,'listen',function(...args){
    assert.equal(args[1],'127.0.0.1');
    server=this;
    return start.apply(this,args);
  });
  return async (url, body, overrides={})=>{
    const target=new URL(url);
    const headers={host:target.host,origin:target.origin,'content-type':'application/json',...overrides};
    const req=Object.assign(Readable.from(body?[JSON.stringify(body)]:[]),{headers,method:body?'POST':'GET',url:target.pathname+target.search});
    const result={};
    const res={writeHead(status,headers){Object.assign(result,{status,headers})},end(html){result.html=html}};
    await server.listeners('request')[0](req,res);
    return result;
  };
}

test('Console is the only sign-in page and the agent callback is local, single-use and origin-bound',async t=>{
  const send=listen(t),store=memory(),calls=[];
  await nativeLogin({api:defaultApi,console:defaultConsole,store,fetcher:async (url,opts)=>{
    calls.push(url);assert.equal(opts.headers.authorization,'Bearer '+token);assert.equal(opts.redirect,'error');
    return response(identity);
  },showUrl:async link=>{
    const url=new URL(link);
    assert.equal(url.origin+url.pathname,defaultConsole+'/connect');
    assert.equal(url.searchParams.get('client'),'commercespine-mcp');
    const callback=url.searchParams.get('callback_url'),state=url.searchParams.get('state');
    assert.match(callback,/^http:\/\/127\.0\.0\.1:\d+\/callback$/);
    assert.match(state,/^[\w-]{40,}$/);
    const page=await send(callback);
    assert.equal(page.status,200);
    assert.equal(page.headers['cache-control'],'no-store');
    assert.match(page.headers['content-security-policy'],/frame-ancestors 'none'/);
    assert.doesNotMatch(page.html,/password|<input|<form/i);
    assert.ok(page.html.indexOf('history.replaceState') < page.html.indexOf("fetch('/complete'"));
    assert.ok(!page.html.includes(state) && !page.html.includes(token));
    const post=new URL('/complete',callback);
    assert.equal((await send(callback+'?token=fake')).status,404);
    assert.equal((await send(post,{state,token},{host:'wrong.invalid'})).status,404);
    assert.equal((await send(post,{state,token},{origin:'https://wrong.invalid'})).status,403);
    assert.equal((await send(post,{state,token},{'content-type':'text/plain'})).status,403);
    assert.equal((await send(post,{state:'wrong',token})).status,403);
    assert.equal((await send(post,{state,token:'malformed'})).status,403);
    assert.equal((await send(post,{state,token:'x'.repeat(3000)})).status,413);
    assert.equal(calls.length,0);
    const script=page.html.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1];
    const title={},message={},location={pathname:'/callback',hash:'#'+new URLSearchParams({token,state})};
    await runInNewContext(script,{
      URLSearchParams,location,history:{replaceState(_data,_title,path){assert.equal(path,'/callback');location.hash=''}},
      document:{querySelector:selector=>selector==='h1'?title:message},
      fetch:async (url,init)=>{
        assert.equal(location.hash,'');
        assert.equal(url,'/complete');
        assert.equal(init.method,'POST');
        return send(new URL(url,callback),JSON.parse(init.body),init.headers);
      }
    });
    assert.equal(title.textContent,'MCP connected');
    assert.equal((await send(post,{state,token})).status,404);
  }});
  assert.deepEqual(calls,[defaultApi+'/api/v1/connect/me']);
  assert.deepEqual(store.value.credentials,{agentToken:token,agentTokenId:'conn',userId:'me',organizationId:'org'});
});

test('ineligible or revoked tokens cannot replace a connection, parallel login cannot overwrite it',async t=>{
  const send=listen(t),store=memory();
  store.value={savedAt:'original'};
  const queue=[response(null,401),response({...identity,status:'DISABLED'}),response({...identity,mustResetPassword:true}),response({...identity,organization:{id:'org',status:'INACTIVE'}}),response(identity),response(identity)];
  await nativeLogin({api:defaultApi,console:defaultConsole,store,fetcher:async()=>queue.shift(),showUrl:async link=>{
    const params=new URL(link).searchParams,post=new URL('/complete',params.get('callback_url')),state=params.get('state');
    for(let n=0;n<4;n++)assert.equal((await send(post,{state,token})).status,401);
    assert.equal(store.value.savedAt,'original');
    store.value={savedAt:'another'};
    assert.equal((await send(post,{state,token})).status,401);
    assert.equal(store.value.savedAt,'another');
    throw Error('cancelled');
  }}).then(()=>assert.fail(),e=>assert.match(e.message,/cancelled/));
});

test('rejects mismatched production origins and times out without a saved token',async()=>{
  const store=memory(),opts={api:defaultApi,console:defaultConsole,store,showUrl:async()=>{}};
  await assert.rejects(nativeLogin({...opts,api:'https://unrelated.example'}),/matching/);
  await assert.rejects(nativeLogin({...opts,console:'https://unrelated.example'}),/matching/);
  await assert.rejects(nativeLogin({...opts,timeoutMs:30}),/expired/);
  assert.equal(store.value,undefined);
});

test('agent session uses live grants, never submits an agent key to a Console session route',async()=>{
  const store=memory();store.value={mode:'native',origin:defaultApi,consoleOrigin:defaultConsole,credentials:{agentToken:token,agentTokenId:'conn',userId:'me',organizationId:'org'}};
  const calls=[];
  const client=new NativeClient(store,async(url,opts)=>{
    assert.equal(opts.headers.authorization,'Bearer '+token);
    calls.push(new URL(url).pathname);
    if(url.endsWith('/connect/me'))return response(identity);
    if(url.endsWith('/graphql'))return response({amazonAccounts:[{id:'a'}]});
    if(url.endsWith('/campaign-structures'))return response({proposalId:'p',proposalStatus:'PENDING_APPROVAL'});
    return response([]);
  });
  const me=await client.request('GET','/v1/me');
  assert.deepEqual(me.accounts,['a']);assert.ok(!JSON.stringify(me).includes(token));
  const caps=await client.request('GET','/v1/native/capabilities');
  assert.equal(caps.consoleSession,false);assert.equal(caps.metadata.available,false);
  assert.equal(caps.business.available,true);
  await assert.rejects(client.request('GET','/v1/native/kpi-catalog'),/CONSOLE_SESSION_REQUIRED/);
  const pending=await client.request('POST','/v1/native/campaign-structures',{});
  assert.match(pending.reviewUrl,/action-queue-p-title$/);
  assert.equal((await client.request('POST','/v1/logout')).agentTokenRetained,true);
  assert.deepEqual(calls.filter(x=>x.startsWith('/api/')),['/api/v1/connect/me']);
  assert.ok(!calls.some(x=>x.endsWith('/approve')));
});
