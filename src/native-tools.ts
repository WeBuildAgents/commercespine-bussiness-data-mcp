import {z} from 'zod';
import {ServiceError,type ApiClient} from './client.js';
export type Register=(name:string,description:string,shape:z.ZodRawShape,readOnly:boolean,handler:(args:any)=>Promise<unknown>)=>void;
const id=z.string().min(1).max(200).regex(/^[\w-]+$/),uuid=z.uuid(),instant=z.iso.datetime({offset:true}),json=z.record(z.string(),z.unknown());
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/),text=z.string().min(1).max(10000);
const query=(path:string,args:Record<string,unknown>)=>{const q=new URLSearchParams();for(const [k,v] of Object.entries(args))if(v!==undefined)q.set(k,String(v));return path+(q.size?'?'+q:'')};

export function registerNativeTools(tool:Register,client:ApiClient){
  tool('ppc_connect','Start protected native browser sign-in and return a local setup link. The human enters credentials and confirms connection directly in that browser. Never ask for passwords/API keys in chat. After connecting, call ppc_identity. Set reconnect=true only to renew a revoked/expired connection.',{reconnect:z.boolean().default(false)},false,args=>client.request('POST','/v1/native/connect',args));
  tool('ppc_capabilities','Discover current permissions, installed release and approval capabilities for Amazon Ads and Business Data from the API.',{},true,()=>client.request('GET','/v1/native/capabilities'));
  tool('ppc_business_scopes','List native Client → Brand → Account → Exception registrations. Follow pagination; do not infer canonical IDs from names.',{after:id.optional()},true,args=>client.request('GET',query('/v1/native/scopes',args)));
  const runStatuses = ['running','completed','no_action','failed','partial','interrupted'] as const;
  tool('ppc_business_library',
    'Read Business documents or operational history. Runs accept execution statuses. Evidence has no status. Neither history accepts tags. Documents default to approved. Use latest for authorized review of methods, analyses or evidence-checks. Information requires scopeId and supports cursor pagination only.',
    {section:z.enum(['information','methods','kpi-targets','analyses','runs','evidence','evidence-checks']),
      scopeId:id.optional(),q:z.string().max(200).optional(),tag:z.string().max(100).optional(),after:id.optional(),
      status:z.enum(['approved','latest',...runStatuses]).optional()},
    true,({section,scopeId,status,tag,q,after})=>{
      if(section==='information'){
        if(!scopeId)throw new ServiceError(400,'INFORMATION_SCOPE_REQUIRED','Supply the scopeId returned by ppc_business_scopes.');
        if(q||tag||(status&&status!=='approved'))throw new ServiceError(400,'SCOPED_INFORMATION_FILTER_UNSUPPORTED','Use only scopeId and an optional after cursor.');
        return client.request('GET',query(`/v1/native/scopes/${scopeId}/information`,{after}));
      }
      if(section==='runs'||section==='evidence'){
        if(tag!==undefined)throw new ServiceError(400,'HISTORY_TAG_UNSUPPORTED','Remove tag when reading run or evidence history.');
        if(status!==undefined&&(section==='evidence'||!runStatuses.includes(status))){
          throw new ServiceError(400,'HISTORY_STATUS_UNSUPPORTED',section==='runs'
            ? 'Omit status or choose '+runStatuses.join(', ')+'.' : 'Omit status for evidence history.');
        }
        return client.request('GET',query('/v1/native/library/'+section,{scopeId,q,after,status}));
      }
      if(status&&status!=='approved'&&status!=='latest')throw new ServiceError(400,'DOCUMENT_STATUS_UNSUPPORTED','Execution statuses apply only to runs.');
      if(status==='latest'&&section==='kpi-targets')throw new ServiceError(400,'KPI_REVIEW_UNSUPPORTED','Use approved for KPI targets.');
      const route=section==='methods'&&status==='latest'?'methods-for-review':section;
      return client.request('GET',query('/v1/native/library/'+route,{scopeId,q,tag,after,status:status==='latest'?undefined:'approved'}));
    });
  tool('ppc_native_business_candidates','Discover existing connected brands/accounts and eligible owner identities before registering hierarchy or assigning analyses. Never provision source connections.',{},true,()=>client.request('GET','/v1/native/business/candidates'));
  tool('ppc_native_business_preview','Validate one full typed Business command and canonical metadata names before submitting its pending proposal. Preview is read-only and does not approve or activate records.',{entity:z.enum(['business_scope','business_information','business_sop','business_kpi_target','recurring_analysis','analysis_settings','evidence_check']),action:z.enum(['create','revise','archive','set']),parameters:json},true,({entity,action,parameters})=>client.request('POST','/v1/native/business/preview',{entity,actions:[action],scope:{},items:[{action,actionSchemaVersion:'1.0',parameters}]}));
  tool('ppc_kpi_catalog','Read valid daily Data Layer source entities and metrics, including units. Choose identifiers from this catalog instead of free text.',{},true,()=>client.request('GET','/v1/native/kpi-catalog'));
  tool('ppc_kpi_results','Read actual daily KPI tracking, optionally previous-period comparison, with account/brand/client filters. Missing values stay missing; ratios use the metric unit.',{from:date,to:date,compare:z.boolean().default(false),targetId:uuid.optional(),accountId:id.optional(),brandId:id.optional(),clientId:id.optional()},true,args=>client.request('GET',query('/v1/native/kpi-results',args)));
  const kind=z.enum(['tags','properties']);
  tool('ppc_metadata_list','Search reusable organization-wide tags or property names. Follow pageInfo. Values of properties belong to individual documents.',{kind,q:z.string().max(200).optional(),after:uuid.optional()},true,({kind,...args})=>client.request('GET',query('/v1/native/metadata/'+kind,args)));
  tool('ppc_metadata_get','Read a shared definition including its current version and archive state.',{kind,id:uuid},true,args=>client.request('GET',`/v1/native/metadata/${args.kind}/${args.id}`));
  tool('ppc_metadata_create','Immediately create or reuse a shared organization tag/property name. No approval required. Case, accents and spacing deduplicate. Do not create a new name for each document value.',{kind,name:z.string().min(1).max(200)},false,({kind,...args})=>client.request('POST','/v1/native/metadata/'+kind,args));
  tool('ppc_metadata_rename','Immediately rename one shared definition using its latest version. Affects reusable vocabulary; prior document snapshots remain historical. Reread after conflicts.',{kind,id:uuid,name:z.string().min(1).max(200),version:z.number().int().positive()},false,({kind,id,...args})=>client.request('PATCH',`/v1/native/metadata/${kind}/${id}`,args));
  tool('ppc_metadata_archive','Archive a shared choice using its latest version. Removes it from active selection, preserving existing document values and history. No approval required.',{kind,id:uuid,version:z.number().int().positive()},false,args=>client.request('DELETE',`/v1/native/metadata/${args.kind}/${args.id}?version=${args.version}`));
  tool('ppc_native_assignments','List currently enabled approved recurring analyses assigned to you. The harness scheduler chooses occurrences using the approved cadence/timezone; discovery does not run them.',{accountId:id.optional()},true,args=>client.request('GET',query('/v1/native/automation/assignments',args)));
  tool('ppc_native_run_start','Use executionMode=report_only for simulations, with no proposal creation. Keep the same mode for the occurrence and all retries. Claim or recover an assigned native analysis occurrence and its complete pinned context. Reuse requestId and occurrence dates on ambiguity. A different claimant conflicts. retry=true is explicit recovery of a failed/partial/interrupted occurrence, never a new scheduled occurrence.',{executionMode:z.enum(['prepare_proposals','report_only']).default('prepare_proposals'),analysisId:uuid,requestId:uuid,scheduledAt:instant,periodStart:instant,periodEnd:instant,timezone:z.string().min(1).max(100),rerunNumber:z.number().int().nonnegative().default(0),retry:z.boolean().default(false)},false,args=>client.request('POST','/v1/native/automation/runs',args));
  tool('ppc_native_run','Read the run outcome, report, revision references and proposal IDs. Set includeContext=true for the full pinned input documents and proposal decision context. Never substitute current definitions.',
    {runId:uuid,includeContext:z.boolean().default(false)},true,({runId,includeContext})=>
      client.request('GET','/v1/native/automation/runs/'+runId+(includeContext?'':'?view=compact')));
  tool('ppc_native_run_heartbeat','Record activity for your active native run using its claim requestId. This cannot enable definitions, take over another claim or approve actions.',{runId:uuid,requestId:uuid},false,({runId,...args})=>client.request('POST',`/v1/native/automation/runs/${runId}/heartbeat`,args));
  tool('ppc_native_run_complete','Persist the factual outcome, checks, sources and errors in native history without approval. Record recommendationCount separately from actual proposals. Required on report-only success, including zero. In preparation mode a success without proposals is no_action. Report gaps explicitly as partial, failed or interrupted. Completion never approves proposals. Retry the identical payload on ambiguity; conflicting rewrites are rejected.',{runId:uuid,requestId:uuid,recommendationCount:z.number().int().min(0).max(2147483647).optional(),status:z.enum(['completed','no_action','failed','partial','interrupted']),summary:text,checks:z.array(json).max(200),sources:z.array(json).max(200),errors:z.array(json).max(100).default([]),evidenceIds:z.array(uuid).max(200).optional(),report:json.optional()},false,({runId,...args})=>client.request('POST',`/v1/native/automation/runs/${runId}/complete?view=compact`,args));
  const decision={evidence:z.array(json).min(1).max(200),rationale:text,expectedEffect:text,proposal:json};
  tool('ppc_native_proposal_prepare','Never use for report_only runs. Create or recover a pending Amazon proposal for an active native run. Supply applicable pinned kpiTargets and the exact account in the provider envelope, plus evidence/rationale/expectedEffect. Checks the action catalog locally before submission. Reuse the same key for one logical action across retries. Follows the run protocol and never approves or executes.',{runId:uuid,requestId:uuid,key:z.string().min(1).max(150),...decision},false,({runId,...args})=>client.request('POST',`/v1/native/automation/runs/${runId}/proposals`,args));
  tool('ppc_ad_hoc_proposal_prepare','Create or recover a pending Amazon proposal from an explicitly requested ad hoc analysis. Requires the represented period/timezone, nonempty approved applicable kpiTargets, exact account, evidence, rationale, expected effect and stable requestId. No recurring assignment or run is fabricated.',{requestId:uuid,periodStart:instant,periodEnd:instant,timezone:z.string().min(1).max(100),...decision},false,args=>client.request('POST','/v1/native/automation/proposals',args));
  tool('ppc_native_amazon_proposal','Read a proposal created by the native automation/ad hoc workflow, including its durable decision context and current human-review link.',{proposalId:id},true,args=>client.request('GET','/v1/native/automation/proposals/'+args.proposalId));
  const adEntity = z.enum(['campaign','ad_group','keyword','product_target','product_ad','negative_keyword','negative_product_target']);
  const proposalStatus = z.enum(['PENDING_APPROVAL','QUEUED','RUNNING','REJECTED','CANCELLED','EXPIRED','SUCCEEDED','FAILED','UNKNOWN']);
  tool('list_amazon_proposals',
    'Read Amazon Ads proposals from all authors on one authorized account. Defaults to PENDING_APPROVAL. Pass pageInfo.next as after until null. Item filters match the same batch item. For duplicate checks use check_proposal_conflicts instead.',
    {accountId:id, status:proposalStatus.optional(), entity:adEntity.optional(),
      action:z.string().regex(/^[a-z][a-z0-9_]{0,79}$/).optional(), targetId:id.optional(),
      limit:z.number().int().min(1).max(50).optional(), after:id.optional()},
    true, async args => {
      const response = await client.request('GET', query('/v1/native/amazon-proposals/list', args));
      const page = z.object({data:z.array(z.object({proposalId:id, proposalVersion:z.number().int().positive(),
        entity:adEntity, status:proposalStatus, createdAt:instant, executionMode:z.string(), itemCount:z.number().int().positive(),
        items:z.array(z.object({index:z.number().int(), action:z.string(), targetId:id.nullable(), adProduct:z.string()})).min(1)
      })), pageInfo:z.object({next:id.nullable()})}).safeParse(response);
      if (!page.success) throw new ServiceError(502,'INVALID_PROPOSAL_PAGE','Cannot confirm queue contents. Do not interpret a failed lookup as an empty queue.');
      return page.data;
    });
  tool('check_proposal_conflicts',
    'Read-only check for 1–1000 existing Amazon Ads targets on one account, including batches and other authors. Pass IDs as strings. Busy includes pending, queued and running actions. A check is not a reservation. Never resubmit on an incomplete check.',
    {accountId:id, targets:z.array(z.object({entity:adEntity,targetId:id}).strict()).min(1).max(1000)},
    true, async args => {
      const response = await client.request('POST','/v1/native/amazon-proposals/check-conflicts',args);
      const result = z.object({data:z.array(z.object({index:z.number().int(),entity:adEntity,targetId:id,busy:z.boolean(),
        conflicts:z.array(z.object({proposalId:id,status:z.enum(['PENDING_APPROVAL','QUEUED','RUNNING']),action:z.string()}))
      }))}).safeParse(response);
      if (!result.success || result.data.data.length!==args.targets.length ||
          result.data.data.some((r,i)=>r.index!==i || r.entity!==args.targets[i].entity ||
            r.targetId!==args.targets[i].targetId || (!r.busy && r.conflicts.length>0))) {
        throw new ServiceError(502,'INCOMPLETE_TARGET_CHECK','Unable to verify every target. Stop and check the account before submitting.');
      }
      return result.data;
    });
  tool('ppc_amazon_catalog',
    'Use no arguments to refresh the action index and batch rules. Specify entity, action and adProduct to read the parameterSchema, proposalExample and correction for one Ads operation. Replace sample IDs and current amounts before proposing.',
    {entity:z.enum(['campaign','ad_group','keyword','product_target','product_ad','negative_keyword','negative_product_target','portfolio']).optional(),
      action:z.string().regex(/^[a-z_]+$/).optional(),
      adProduct:z.enum(['SPONSORED_PRODUCTS','SPONSORED_BRANDS','SPONSORED_DISPLAY']).optional()},
    true,async ({entity,action,adProduct})=>{
      const path='/v1/native/amazon-catalog';
      if (!entity && !action && !adProduct) return client.request('GET',path);
      if (!entity) throw new ServiceError(400,'CATALOG_ENTITY_REQUIRED','Supply entity to look up an Ads proposal schema.');
      const response=await client.request('GET',path+'/'+entity) as {data?:unknown};
      if (!Array.isArray(response?.data)) throw new ServiceError(502,'INVALID_ACTION_CATALOG');
      return {...response,data:response.data.filter(row=>row?.entity===entity &&
        (!action || row.action===action) && (!adProduct || row.adProduct===adProduct))};
    });
  tool('ppc_amazon_campaign_structure',
    'Prepare ONE pending campaign for human review. This never publishes. Use a stable UUID requestId for the same plan only. Supply campaign creation fields from ppc_amazon_catalog and nested adGroups. Use no campaignId or adGroupId. The worker creates the campaign paused and enables only after all children succeed if the approved state is ENABLED. Review the complete tree with ppc_review_prepare.',
    { requestId:uuid,resumeFromAttempt:z.number().int().positive().optional().describe('Only on explicit retry of a known rejection. Repeat the original plan and requestId with the failed attempt number. Never retry UNKNOWN.'),amazonAccountId:id,adProduct:z.enum(['SPONSORED_PRODUCTS','SPONSORED_BRANDS','SPONSORED_DISPLAY']),
      campaign:z.object({ name:text,state:z.enum(['PAUSED','ENABLED']),targetingType:z.enum(['MANUAL','AUTO']),
        dailyBudget:z.union([z.number().positive(),z.object({amount:z.number().positive(),currency:z.string().optional()}).strict()]),
        adGroups:z.array(z.object({name:text,state:z.enum(['ENABLED','PAUSED']).optional(),defaultBid:z.number().positive().optional(),
          keywords:z.array(z.object({keywordText:text,matchType:z.enum(['EXACT','PHRASE','BROAD']),bid:z.number().positive().optional(),
            state:z.enum(['ENABLED','PAUSED']).optional()}).strict()).optional(),
          productAds:z.array(json).optional(),negativeKeywords:z.array(json).optional(),productTargets:z.array(json).optional(),
          negativeProductTargets:z.array(json).optional()}).strict()).min(1)
      }).passthrough(),kpiTargets:z.array(json).optional() },
    false,args=>client.request('POST','/v1/native/campaign-structures',args));
  tool('ppc_amazon_propose','Prepare a pending proposal for an explicitly requested Amazon Ads change. Look up the action in the catalog and supply the exact account, target and parameters. Reuse the same requestId for a retry.',{requestId:uuid,proposal:json},false,args=>client.request('POST','/v1/native/amazon-proposals',args));
  tool('ppc_review_prepare','Read exact versions, hashes and approval permissions. For linkedImpact, present affected analyses, pending proposals and both choices. If blocked, stop and refresh after the other work finishes. Never infer consent to update links.',{proposalIds:z.array(id).min(1).max(100)},true,async({proposalIds})=>{const proposals=[];for(const proposalId of proposalIds)proposals.push(await client.request('GET','/v1/native/review/'+proposalId));return {proposals}});
  tool('ppc_proposal_approve','Request approval of one exact Amazon Ads or Business Data proposal for an explicitly requested change. Use the version and payload hash from ppc_review_prepare. For linkedImpact, ask for explicit approval of update_links (new revisions for all listed analyses) or document_only (old links can block runs). Supply the matching impactHash. Never retry a changed review. Verify completion.',{proposalId:id,expectedVersion:z.number().int().positive(),payloadHash:z.string().regex(/^[a-f0-9]{64}$/),reason:z.string().max(2000).optional(),
    linkDecision:z.enum(['update_links','document_only']).optional(),
    impactHash:z.string().regex(/^[a-f0-9]{64}$/).optional(),
  },false,({proposalId,...decision})=>{
    if (Boolean(decision.linkDecision)!==Boolean(decision.impactHash))
      throw new ServiceError(400,'LINK_REVIEW_INCOMPLETE','Supply the explicit link decision and matching impact hash together.');
    return client.request('POST','/v1/native/proposals/'+proposalId+'/approve',decision);
  });
}
