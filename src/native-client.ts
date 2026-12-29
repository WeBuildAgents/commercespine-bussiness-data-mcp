import {agentIdentity, defaultApi, defaultConsole} from './native-login.js';
import {type ApiClient, CapacityError, checkCapacity, ServiceError, serviceOrigin} from './client.js';
import {type Session, SessionStore} from './store.js';
import {assertReadOnlyGraphql} from './server.js';
import {checkProposal} from './proposal-preflight.js';
import {nativeError} from './native-errors.js';

export interface NativeCredentials {
  accessToken?:string; refreshToken?:string; expiresAt?:number;
  agentToken:string; agentTokenId:string; userId:string; organizationId:string;
}
export type NativeSession=Session & {mode:'native';consoleOrigin:string;credentials:NativeCredentials};
export const isNativeSession=(s:Session|undefined):s is NativeSession=>s?.mode==='native';
type Method='GET'|'POST'|'PATCH'|'DELETE';
const identifier='[a-zA-Z0-9_-]+';
const object=(v:unknown):Record<string,any>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,any>:{};

/** Direct, fixed-route transport to the Commerce Spine API. */
export class NativeClient implements ApiClient {
  private catalog?: { key: string; expires: number; pending: Promise<unknown> };

  private async actionCatalog(session: NativeSession, refresh = false) {
    const {organizationId, userId, agentTokenId} = session.credentials;
    const key = JSON.stringify([session.origin, organizationId, userId, agentTokenId]);
    const cached = this.catalog;
    if (!refresh && cached?.key === key && cached.expires > Date.now()) return cached.pending;
    const pending = this.api(session, 'GET', '/action/v1/catalog', undefined, true);
    this.catalog = {key, expires: Date.now() + 60_000, pending};
    try {
      return await pending;
    } catch (error) {
      if (this.catalog?.pending === pending) this.catalog = undefined;
      throw error;
    }
  }

  private async prepareAmazon(session: NativeSession, path: string, body: unknown) {
    const response = await this.actionCatalog(session);
    checkProposal(object(body).proposal, object(response).data, path.startsWith('/action/v1/automation/'));
    return this.api(session, 'POST', path, body, true);
  }

  private serial:Promise<unknown>=Promise.resolve();
  private connecting?:{ready:Promise<string>;done:Promise<void>};
  constructor(private store:SessionStore,private fetcher:typeof fetch=fetch,private defaults={api:defaultApi,console:defaultConsole}){serviceOrigin(defaults.api);serviceOrigin(defaults.console)}
  private async connect(reconnect:boolean){
    if(isNativeSession(await this.store.load())&&!reconnect)return {status:'already_connected',next:'Call ppc_identity; use reconnect=true if the session was revoked.'};
    if(!this.connecting){
      const {nativeLogin}=await import('./native-login.js');
      let show!:(url:string)=>void,fail!:(error:Error)=>void;const ready=new Promise<string>((resolve,reject)=>{show=resolve;fail=reject});
      const state={ready,done:Promise.resolve()};this.connecting=state;
      state.done=nativeLogin({...this.defaults,store:this.store,fetcher:this.fetcher,showUrl:async url=>show(url)}).catch(()=>{fail(new Error('Native setup failed. Retry ppc_connect.'))}).finally(()=>{if(this.connecting===state)this.connecting=undefined});
    }
    return {status:'awaiting_human_sign_in',verificationUrl:await this.connecting.ready,expiresInSeconds:300,instructions:'Open the Commerce Spine Console link, confirm your account and choose Agent. Return here when MCP connected appears. Never paste a password or token into chat. After connecting, call ppc_identity.'};
  }
  private async api(session:NativeSession,method:Method,path:string,body?:unknown,agent=false):Promise<any>{
    if (!agent && !session.credentials.accessToken) {
      throw new ServiceError(403,'CONSOLE_SESSION_REQUIRED','This operation requires a Console session. Open the Commerce Spine Console.');
    }
    const origin=serviceOrigin(session.origin);
    const response=await this.fetcher(origin+path,{method,headers:{authorization:'Bearer '+(agent?session.credentials.agentToken:session.credentials.accessToken),'content-type':'application/json','x-ppc-adapter-version':'0.3.16'},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.timeout(65000)});
    if(!response.ok)throw nativeError(response.status,await response.json().catch(()=>null));
    if(response.status===204)return {ok:true};
    const value=await response.json();
    checkCapacity(response.status,value);
    return value;
  }
  private async session():Promise<NativeSession>{
    const refresh=async()=>{
      const current=await this.store.load();if(!isNativeSession(current))throw new ServiceError(401,'NATIVE_LOGIN_REQUIRED');
      if(current.credentials.refreshToken && current.credentials.expiresAt !== undefined && current.credentials.expiresAt<Date.now()+30000){
        const response=await this.fetcher(serviceOrigin(current.origin)+'/api/v1/auth/refresh',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({refreshToken:current.credentials.refreshToken}),redirect:'error',signal:AbortSignal.timeout(20000)});
        if(!response.ok)throw new ServiceError(401,'NATIVE_LOGIN_REQUIRED');
        const auth=object((await response.json()).data);
        if(typeof auth.accessToken!=='string'||typeof auth.refreshToken!=='string'||!Number.isFinite(auth.expiresIn))throw new ServiceError(502,'INVALID_AUTH_RESPONSE');
        Object.assign(current.credentials,{accessToken:auth.accessToken,refreshToken:auth.refreshToken,expiresAt:Date.now()+auth.expiresIn*1000});await this.store.save(current);
      }
      return current;
    };
    const work=this.serial.catch(()=>{}).then(()=>typeof this.store.withLock==='function'?this.store.withLock(refresh):refresh());this.serial=work;return work;
  }
  async request(method:Method,path:string,body?:unknown):Promise<unknown>{
    if(!path.startsWith('/v1/')||path.includes('..')||path.includes('\\')||path.includes('#'))throw new Error('Invalid native route.');
    if(method==='POST'&&path==='/v1/native/connect')return this.connect(object(body).reconnect===true);
    const s=await this.session();
    if(method==='GET'&&path==='/v1/me'){
      if (!s.credentials.accessToken) {
        const p = await agentIdentity(s.origin, s.credentials.agentToken, this.fetcher);
        if (p.id !== s.credentials.userId || p.organization.id !== s.credentials.organizationId ||
            p.connectionId !== s.credentials.agentTokenId) throw new ServiceError(403,'CURRENT_IDENTITY_REQUIRED');
        const user = {id:p.id,organizationId:p.organization.id,email:p.email,displayName:p.displayName,roleCodes:p.roleCodes};
        try {
          const result = await this.api(s,'POST','/graphql',{query:'query MCPAccounts { amazonAccounts { id } }'},true);
          if (!result.errors?.length && Array.isArray(result.data?.amazonAccounts)) {
            return {user,accounts:result.data.amazonAccounts.map((a:{id:string})=>a.id),transport:'native'};
          }
        } catch (error) {
          if (error instanceof CapacityError || !(error instanceof ServiceError) || error.status !== 403) throw error;
        }
        return {user,accounts:[],accountsUnavailable:true,transport:'native'};
      }
      const profile=object((await this.api(s,'GET','/api/v1/users/me')).data);
      if(profile.id!==s.credentials.userId||profile.organization?.id!==s.credentials.organizationId||profile.status!=='ACTIVE'||profile.mustResetPassword)throw new ServiceError(403,'CURRENT_IDENTITY_REQUIRED');
      let accounts=profile.effectiveAccountIds;
      if(!Array.isArray(accounts)){
        const available=object((await this.api(s,'GET','/api/v1/ecommerce-accounts?only_name=true')).data).items??[];
        accounts=available.map((a:any)=>a.id).filter((id:unknown)=>typeof id==='string'&&(profile.roleCodes?.includes('ORG_ADMIN')||(profile.amazonAccountIds??[]).includes(id)));
      }
      return {user:{id:profile.id,organizationId:profile.organization.id,displayName:profile.displayName,email:profile.email,roleCodes:profile.roleCodes,role:profile.roleCodes?.includes('ORG_ADMIN')?'Admin':'Member'},accounts,transport:'native'};
    }
    if(method==='GET'&&path==='/v1/native/capabilities'){
      const capabilities:Record<string,unknown>={transport:'native',adapterVersion:'0.3.16',apiOrigin:s.origin,consoleOrigin:s.consoleOrigin,skills:['sellerplex-automation','sellerplex-business'],nativeHistory:true,consoleSession:!!s.credentials.accessToken};
      for(const [key,endpoint,agent] of [['business','/action/v1/business/catalog',true],['assignments','/action/v1/automation/assignments',true],['metadata','/api/v1/automation/metadata/tags',false],['approval','/action/v1/action-proposals/approval-capabilities',true]] as const){
        try{const value=await this.api(s,'GET',endpoint,undefined,agent);capabilities[key]={available:true,...(key==='business'?{catalog:value.data}:{}),...(key==='assignments'?{assignedAnalysisCount:value.data?.length}:{}),...(key==='approval'?object(value.data):{})}}
        catch(error){if(error instanceof CapacityError || !(error instanceof ServiceError))throw error;capabilities[key]={available:false,status:error.status,reason:error.status===404?'backend_upgrade_required':error.status===403?'not_currently_authorized':'unavailable'}}
      }
      return capabilities;
    }
    if(method==='POST'&&path==='/v1/data/query'){assertReadOnlyGraphql(String(object(body).query??''));return this.api(s,method,'/graphql',body,true)}
    if(method==='GET'&&path==='/v1/catalog')return this.api(s,'POST','/graphql',{query:'query PPCDataCatalog { dataCatalog { id entity layer queryable description accountField dateField fields { name type filterable sortable groupable aggregatable } } }'},true);
    if(method==='GET' && path.startsWith('/v1/native/amazon-proposals/list?')) {
      const search = new URLSearchParams(path.slice(path.indexOf('?')+1));
      return this.api(s,'GET','/action/v1/action-proposals/amazon?'+search,undefined,true);
    }
    if(method==='POST' && path==='/v1/native/amazon-proposals/check-conflicts')
      return this.api(s,'POST','/action/v1/action-proposals/check-conflicts',body,true);
    if(method==='GET'&&path==='/v1/native/amazon-catalog')return this.actionCatalog(s, true);
    // Never replace the full preflight cache with a single entity's detail.
    const detail=/^\/v1\/native\/amazon-catalog\/([a-z_]+)$/.exec(path);
    if(method==='GET'&&detail)return this.api(s,'GET','/action/v1/catalog/'+detail[1],undefined,true);
    if(method==='GET'&&path==='/v1/native/business/catalog')return this.api(s,'GET','/action/v1/business/catalog',undefined,true);
    if(method==='GET'&&path==='/v1/native/business/candidates')return this.api(s,'GET','/action/v1/business/candidates',undefined,true);
    if(method==='POST'&&path==='/v1/native/business/preview')return this.api(s,'POST','/api/v1/automation/business-preview',body);
    if(method==='GET'&&/^\/v1\/native\/business\/targets\/[\w-]+\/impacts$/.test(path))return this.api(s,'GET',path.replace('/v1/native/business','/action/v1/business'),undefined,true);
    if(method==='GET'&&/^\/v1\/native\/business\/proposals(?:\?status=[A-Z_]+)?$/.test(path)){
      const value=await this.api(s,'GET',path.replace('/v1/native/business/proposals','/action/v1/action-proposals'),undefined,true);return {...value,data:(value.data??[]).filter((p:any)=>p.domain==='BUSINESS')};
    }
    if(method==='POST'&&path==='/v1/native/business/proposals')return this.api(s,'POST','/action/v1/action-proposals',body,true);
    // Older Consoles drop the proposal anchor when inserting the default range and comparison.
    const campaignLink=(id:string)=>s.consoleOrigin+'/execution/action-queue?range=7&compare=0#action-queue-'+encodeURIComponent(id)+'-title';
    if(method==='POST'&&path==='/v1/native/campaign-structures'){
      const created=await this.api(s,'POST','/action/v1/amazon/campaign-structures',body,true);
      const id=created?.proposalId??created?.data?.proposalId;
      return typeof id==='string'?{...created,reviewUrl:campaignLink(id)}:created;
    }
    if(method==='POST'&&path==='/v1/native/amazon-proposals')return this.prepareAmazon(s,'/action/v1/action-proposals/direct-amazon',body);
    const approval = new RegExp('^/v1/native/proposals/('+identifier+')/approve$').exec(path);
    if(method==='POST'&&approval)return this.api(s,'POST','/action/v1/action-proposals/'+approval[1]+'/approve',{...object(body),delegated:true},true);
    const review=new RegExp('^/v1/native/review/('+identifier+')$').exec(path);
    if(method==='GET'&&review){let detail=await this.api(s,'GET','/action/v1/action-proposals/'+review[1],undefined,true);if(detail.data?.domain==='AMAZON'){try{const linked=await this.api(s,'GET','/action/v1/automation/proposals/'+review[1],undefined,true);detail={...detail,...linked,data:{...detail.data,...linked.data}}}catch(error){if(error instanceof CapacityError || !(error instanceof ServiceError&&[403,404].includes(error.status)))throw error}}return {...detail,reviewUrl:detail.data?.items?.[0]?.structure_jsonb?campaignLink(review[1]!):s.consoleOrigin+'/execution/action-queue?proposal='+encodeURIComponent(review[1]!)}}
    const proposal=new RegExp('^/v1/native/business/proposals/('+identifier+')(\\/cancel)?$').exec(path);
    if(proposal){
      const upstream='/action/v1/action-proposals/'+proposal[1];const detail=await this.api(s,'GET',upstream,undefined,true);
      if(detail.data?.domain!=='BUSINESS')throw new ServiceError(404,'NATIVE_BUSINESS_PROPOSAL_NOT_FOUND');
      if(method==='GET'&&!proposal[2])return {...detail,reviewUrl:s.consoleOrigin+'/execution/action-queue?proposal='+encodeURIComponent(proposal[1]!)};
      if(method==='PATCH'&&!proposal[2]){const {entity,scope,...patch}=object(body);if(entity!==detail.data.entity)throw new ServiceError(409,'NATIVE_ENTITY_CHANGED');return this.api(s,'PATCH',upstream,patch,true)}
      if(method==='POST'&&proposal[2])return this.api(s,'POST',upstream+'/cancel',body,true);
    }
    const parsed=new URL(path,'https://local.invalid');
    const readOnly=new Set(['/v1/native/scopes','/v1/native/overview','/v1/native/kpi-catalog','/v1/native/kpi-results']);
    if(method==='GET'&&(readOnly.has(parsed.pathname)||/^\/v1\/native\/library\/(information|methods|methods-for-review|kpi-targets|analyses|runs|evidence|evidence-checks)$/.test(parsed.pathname))){
      // Information is scope-specific; callers use the explicit scope route below.
      return this.api(s,'GET',path.replace('/v1/native','/api/v1/automation'));
    }
    if(method==='GET'&&/^\/v1\/native\/scopes\/[\w-]+\/(information|kpi-targets|analyses)$/.test(parsed.pathname))return this.api(s,'GET',path.replace('/v1/native','/api/v1/automation'));
    if(/^\/v1\/native\/metadata\/(tags|properties)(\/[\w-]+)?$/.test(parsed.pathname)&&['GET','POST','PATCH','DELETE'].includes(method))return this.api(s,method,path.replace('/v1/native','/api/v1/automation'),body);
    if (method === 'POST' && (path === '/v1/native/automation/proposals' ||
      new RegExp('^/v1/native/automation/runs/'+identifier+'/proposals$').test(path))) {
      return this.prepareAmazon(s,path.replace('/v1/native/automation','/action/v1/automation'),body);
    }
    const compact = (method==='GET'&&new RegExp('^/v1/native/automation/runs/'+identifier+'[?]view=compact$').test(path))
      || (method==='POST'&&new RegExp('^/v1/native/automation/runs/'+identifier+'/complete[?]view=compact$').test(path));
    if(compact){
      const value=await this.api(s,method,path.replace('/v1/native/automation','/action/v1/automation'),body,true);
      // Older servers ignore the projection. Keep those readbacks small too.
      if(value?.data?.inputSnapshot?.linkedContext){
        const {requestId,timezone,contextHash,kpiTargets}=value.data.inputSnapshot;
        value.data.inputSnapshot={requestId,timezone,contextHash,kpiTargets,analysisTitle:value.data.inputSnapshot.analysis?.title};
        value.data.proposals=value.data.proposals?.map(({key,proposalId,attemptNumber,status}:Record<string,unknown>)=>({key,proposalId,attemptNumber,status}));
      }
      return value;
    }
    if((method==='GET'&&/^\/v1\/native\/automation\/assignments$/.test(parsed.pathname))||(method==='POST'&&path==='/v1/native/automation/runs')||(method==='GET'&&new RegExp('^/v1/native/automation/runs/'+identifier+'$').test(path))||(method==='POST'&&new RegExp('^/v1/native/automation/runs/'+identifier+'/(heartbeat|complete)$').test(path))||(method==='GET'&&new RegExp('^/v1/native/automation/proposals/'+identifier+'$').test(path)))return this.api(s,method,path.replace('/v1/native/automation','/action/v1/automation'),body,true);
    if(path==='/v1/settings'&&method==='GET')return {timezone:s.preferences?.timezone,accountIds:s.preferences?.accountIds??[],schedule:s.preferences?.schedule,installedScheduler:false};
    if(path==='/v1/settings'&&method==='PATCH'){s.preferences=object(body);await this.store.save(s);return {saved:true,installedScheduler:false}}
    if(path==='/v1/logout'&&method==='POST'){
      if (!s.credentials.refreshToken) return {ok:true,localSessionRevoked:true,agentTokenRetained:true};
      await this.api(s,'POST','/api/v1/auth/logout',{refreshToken:s.credentials.refreshToken});return {ok:true,localSessionRevoked:true,agentTokenRetained:true}}
    throw new ServiceError(400,'UNSUPPORTED_NATIVE_ROUTE');
  }
}
