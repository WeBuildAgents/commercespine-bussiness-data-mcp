import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {serviceOrigin, ServiceError} from './client.js';
import type {NativeSession} from './native-client.js';
import type {SessionStore} from './store.js';

const production = new Set(['https://console.commercespine.com', 'https://ecombrain.sellerplex.com']);
const productionApis = new Set(['https://api.commercespine.com', 'https://eb-api.sellerplex.com']);
export const defaultConsole = 'https://console.commercespine.com';
export const defaultApi = 'https://api.commercespine.com';

export async function agentIdentity(api: string, token: string, fetcher: typeof fetch, signal?: AbortSignal) {
  const result = await fetcher(serviceOrigin(api) + '/api/v1/connect/me', {
    method: 'GET', redirect: 'error', cache: 'no-store', signal: signal ?? AbortSignal.timeout(20000),
    headers: {authorization: 'Bearer ' + token},
  });
  if (!result.ok) throw new ServiceError(result.status, 'AGENT_CONNECTION_REQUIRED');
  const profile = (await result.json()).data;
  if (!profile || profile.status !== 'ACTIVE' || profile.organization?.status !== 'ACTIVE' ||
      profile.mustResetPassword !== false || ![profile.id, profile.organization.id, profile.connectionId, profile.email]
        .every(v => typeof v === 'string' && v.trim())) throw new ServiceError(403, 'CURRENT_IDENTITY_REQUIRED');
  return profile;
}

// The Console puts the secret in the fragment. Clear it before any further navigation.
// Only the local listener receives the body. Nothing is logged or sent back to the model.
function receipt(nonce: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Commerce Spine · MCP</title>
<style nonce="${nonce}">
*{box-sizing:border-box}body{margin:0;background:radial-gradient(ellipse at top left,#193c6b,transparent 65%),#091a32;color:#132843;min-height:100vh;display:grid;place-items:center;padding:22px;font:16px/1.55 system-ui,sans-serif}
main{background:white;width:min(100%,440px);border-radius:18px;padding:36px;box-shadow:0 24px 80px #0003}
strong{color:#175ec1}h1{font-size:25px;line-height:1.2;margin:28px 0 12px}p{margin:0;color:#53647a}
</style></head><body><main><strong>Commerce Spine</strong><div role="status" aria-live="polite">
<h1>Connecting your MCP…</h1><p>Verifying your connection. Keep this tab open.</p></div></main>
<script nonce="${nonce}">
(async () => {
  const fragment = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, '', location.pathname);
  let ok = false;
  try {
    if (fragment.getAll('token').length === 1 && fragment.getAll('state').length === 1) {
      const response = await fetch('/complete', {method:'POST', redirect:'error', credentials:'omit',
        headers:{'content-type':'application/json'}, body:JSON.stringify({token:fragment.get('token'),state:fragment.get('state')})});
      ok = response.status === 204;
    }
  } catch {}
  document.querySelector('h1').textContent = ok ? 'MCP connected' : 'Connection not completed';
  document.querySelector('p').textContent = ok ? 'Return to your AI app. You can close this tab.' :
    'Start a new connection from your AI app. Choose Agent in the Commerce Spine Console.';
})();
</script></body></html>`;
}

type Options = {api:string; console:string; store:SessionStore; showUrl:(url:string)=>Promise<void>; fetcher?:typeof fetch; timeoutMs?:number};

export async function nativeLogin(options: Options): Promise<void> {
  const api = serviceOrigin(options.api), consoleOrigin = serviceOrigin(options.console);
  if (production.has(new URL(consoleOrigin).origin) || productionApis.has(new URL(api).origin)) {
    if (!production.has(consoleOrigin) || !productionApis.has(api)) throw Error('Use a matching Commerce Spine Console and API.');
  } else if (new URL(api).origin !== new URL(consoleOrigin).origin) {
    throw Error('Use the same origin for a custom Console and API.');
  }
  const previous = await options.store.load();
  const state = randomBytes(32).toString('base64url');
  const deadline = AbortSignal.timeout(options.timeoutMs ?? 300000);
  let origin = '', busy = false, finished = false;
  let complete!: () => void, fail!: (error: Error) => void;
  const done = new Promise<void>((resolve, reject) => { complete = resolve; fail = reject; });
  const server = createServer(async (req, res) => {
    const nonce = randomBytes(18).toString('base64');
    const respond = (status: number, body = '') => {
      res.writeHead(status, {
        'content-type':'text/html; charset=utf-8', 'cache-control':'no-store', 'referrer-policy':'no-referrer',
        'x-content-type-options':'nosniff', 'connection':'close',
        'content-security-policy':`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
      });
      res.end(body);
    };
    if (!origin || req.headers.host !== new URL(origin).host || finished || deadline.aborted) return respond(404);
    if (req.method === 'GET' && req.url === '/callback') return respond(200, receipt(nonce));
    if (req.method !== 'POST' || req.url !== '/complete') return respond(404);
    if (req.headers.origin !== origin || req.headers['content-type'] !== 'application/json') return respond(403);
    if (busy) return respond(409);
    busy = true;
    try {
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 2048) return respond(413);
      }
      let data;
      try { data = JSON.parse(body); } catch { return respond(400); }
      if (data?.state !== state || typeof data.token !== 'string' ||
          !/^(?:cs|eb)_live_[a-zA-Z0-9_-]{24,128}$/.test(data.token)) return respond(403);
      const profile = await agentIdentity(api, data.token, options.fetcher ?? fetch,
        AbortSignal.any([deadline, AbortSignal.timeout(20000)]));
      const save = async () => {
        const active = await options.store.load();
        if (active?.savedAt !== previous?.savedAt || deadline.aborted) throw Error('Connection changed');
        const same = active?.mode === 'native' && active.origin === api && active.credentials &&
          active.credentials.userId === profile.id &&
          active.credentials.organizationId === profile.organization.id;
        const session: NativeSession = {
          mode:'native', origin:api, consoleOrigin, token:'native-protected-session', savedAt:new Date().toISOString(),
          ...(same ? {preferences:active.preferences} : {}),
          credentials: {agentToken:data.token, agentTokenId:profile.connectionId, userId:profile.id, organizationId:profile.organization.id},
        };
        await options.store.save(session);
      };
      if (typeof options.store.withLock === 'function') await options.store.withLock(save);
      else await save();
      finished = true;
      respond(204);
      complete();
    } catch {
      respond(401);
    } finally { busy = false; }
  });
  server.requestTimeout = 15000;
  await new Promise<void>((resolve,reject) => { server.once('error', reject); server.listen(0,'127.0.0.1',resolve); });
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw Error('Local connection unavailable');
    origin = 'http://127.0.0.1:' + address.port;
    const url = new URL(consoleOrigin + '/connect');
    url.searchParams.set('client','commercespine-mcp');
    url.searchParams.set('callback_url',origin + '/callback');
    url.searchParams.set('state',state);
    deadline.addEventListener('abort', () => fail(Error('Connection expired. Start a new connection.')), {once:true});
    await Promise.all([done,options.showUrl(url.href)]);
  } finally {
    server.close();
    if (!finished) server.closeAllConnections();
  }
}
