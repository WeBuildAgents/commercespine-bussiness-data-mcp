# Native operational contracts

These tools require the companion Automation run API and migration43. `ppc_capabilities` distinguishes an unavailable API from a legitimately empty assignment list. UUIDs below are placeholders; use returned IDs and fresh persisted request UUIDs.

`ppc_native_run_start`:
```json
{"analysisId":"<analysis UUID>","requestId":"<claim UUID>","scheduledAt":"2026-11-19T12:00:00Z","periodStart":"2026-11-12T00:00:00Z","periodEnd":"2026-11-19T00:00:00Z","timezone":"America/Sao_Paulo","rerunNumber":0,"retry":false}
```
Reporting windows are start-inclusive/end-exclusive instants. A KPI tracking `from`/`to` pair is instead the inclusive date range described by that daily API; do not confuse the two. The scheduler must supply the correct timezone boundaries; this example uses UTC instants illustratively, not São Paulo midnight.

The response contains `data` with `runId`, `occurrenceId`, status, attempt, settings and analysis revisions and `inputSnapshot`. Its snapshot carries `analysis`, `settings`, complete `linkedContext:{sops,information,kpiTargets}`, exact `kpiTargets:[{targetId,revisionId}]`, reporting dates, timezone and claim `requestId`. The run is durable before AI analysis begins.

`ppc_native_proposal_prepare`:
```json
{"runId":"<run UUID>","requestId":"<same claim UUID>","key":"campaign-123-budget","evidence":[{"source":"Commerce Spine","queryId":"<request ID>","periodStart":"...","periodEnd":"...","coverage":"7 of 7 dates","calculationVersion":"budget-protocol-v1"}],"rationale":"Explain the protocol rule and measured gap.","expectedEffect":"Explain the KPI contribution and uncertainty.","proposal":{"entity":"<catalog entity>","actions":["<catalog action>"],"scope":{"amazonAccountId":"<same account>"},"target":{"campaignId":"<returned campaign>"},"items":[{"action":"<catalog action>","actionSchemaVersion":"<catalog version>","parameters":{}}],"kpiTargets":[{"targetId":"<pinned target>","revisionId":"<pinned revision>","contribution":"Why the change should improve this target"}]}}
```
Get the provider entity/action/parameters from the live catalog. The run endpoint checks snapshot targets and current validity before creating a pending proposal and its native link in one transaction. Same occurrence/outcome key + identical request recovers the same proposal; changed payload conflicts. `ppc_ad_hoc_proposal_prepare` uses the same decision fields and provider envelope but omits `runId`/`key` and requires explicit `periodStart`, `periodEnd` and IANA `timezone`, using a stable UUID request ID for an explicitly requested on-demand action.

`ppc_native_run_complete`:
```json
{"runId":"<run UUID>","requestId":"<same claim UUID>","status":"no_action","summary":"No justified change under the approved protocol.","checks":[{"key":"acos","status":"inconclusive","reason":"Zero attributed sales; ratio undefined"}],"sources":[{"entity":"<catalog entity>","queryId":"<request ID>","coverage":"5/7 days","unit":"ratio"}],"errors":[],"report":{"limitations":["Two reporting dates unavailable"],"proposalIds":[]}}
```
Use `partial` instead when missing evidence prevents completion of the prescribed analysis, with a nonempty `errors` entry. `evidenceIds` refers only to existing same-account evidence matching the represented window; direct Data Layer calculations go in checks/sources/report, not fabricated evidence IDs. Read back the report and linked proposal IDs using `ppc_native_run`.

Completion is immutable: identical payload replays succeed; a changed report requires a new explicit attempt/occurrence, not an overwrite. There is no automatic stale lease takeover. Scheduled work may not proceed against an updated context without a new reviewed decision. No run ingestion operation approves business or Amazon changes.

## Handling run conflicts

On `isError: true`, check `structuredContent.code` for `CONFLICT` and inspect every entry in `structuredContent.details.conflicts`. Use `details.analysisId`, the optional `details.runId` and the request ID for follow-up. Older services may only return a text hint. Report the blocker and stop before preparing additional proposals.

- For `LINKED_REVISION_OUTDATED`, compare the pinned and current revisions for the supplied record ID. Ask for review and resubmission of the analysis. Never rebind it automatically.
- For approval, expiration, future effective dates, archived records or incomplete KPIs, follow the supplied `suggestedAction` through the normal review process. `LINKED_RECORD_UNAVAILABLE` can mean missing or inaccessible. Do not guess identifiers.
- For disabled, unassigned or invalid analyses, ask the owner to review the assignment and instructions. For `RUN_ALREADY_IN_PROGRESS`, read the existing run. For `ANALYSIS_CHANGED_DURING_RUN`, review the current context and report the interruption.

The adapter generates guidance locally and omits titles, document bodies and provider text. A suggested action never grants permission to execute a change.

## Review before changing a linked document

Use `ppc_review_prepare` for the exact proposal version. If `linkedImpact` is present, show the current and proposed document revisions, each affected analysis and its pinned revision, and pending proposals. Explain that pending proposals retain their own links and require separate review.

- If access is restricted, stop and ask an authorized reviewer. If a related change is queued or running, wait and refresh.
- When `canUpdateLinks` is true, ask whether to update every listed analysis in the same approval. Send `linkDecision=update_links` only with explicit authorization.
- For `linkDecision=document_only`, first warn that old links may block future runs. Obtain explicit confirmation. The reviewer can also leave the proposal pending.
- On `ppc_proposal_approve`, send the selected decision with `impactHash`, `expectedVersion` and `payloadHash` from that review. Omit both link fields when no impact is returned. Do not retry a conflict or transfer consent across versions. A queued approval is not evidence of completion.

## Reading and closing runs

Choose the mode on `ppc_native_run_start`. The field `executionMode` belongs to the run, separately from an individual proposal's batch settings. Use `report_only` for a simulation. Verify the API echoes that mode before proceeding. Never prepare or approve proposals in a simulation. Record proposed changes and evidence in the report. On success send `status: "completed"` and an explicit integer `recommendationCount` (zero is valid). If unfinished, include the gap and use the appropriate incomplete status. The server counts proposals from actual links for this attempt. Do not send a proposal count. Run modes cannot change across claims or retries.

Call `ppc_business_library` with `{"section":"runs"}` for all visible runs. Optional execution filters are `running`, `completed`, `no_action`, `failed`, `partial` and `interrupted`. Evidence history accepts neither status nor tag. Routine reads and completion preserve the factual report and proposal links. Use `ppc_native_run` with `includeContext: true` for the original snapshot. Start always returns the full input.

In `prepare_proposals` mode, if all checks finished and no change is justified, record success as `no_action`. The updated API also accepts `completed` and stores it as `no_action` when no proposals exist in this mode. Never downgrade a successful check to partial just because it produced no proposal. If the protocol requires seven days, verify seven actual report dates. A download date is insufficient.

## Preparing items safely

Copy IDs as strings. The keyword performance field `adgroupId` maps to the Action Layer field `adGroupId`. Preserve both parent IDs and the keyword ID in Sponsored Brands requests.

Check the action's `inputRequirements` where available. See [Amazon proposal checks](#amazon-proposal-checks). Use `target` for the entity ID and put the proposed and current amounts under each item. Budget changes, including cuts, require positive `parameters.dailyBudget` and `preconditions.expected.dailyBudget`. For keyword bids use `target.keywordId`, `parameters.bid` and `preconditions.expected.bid`. Sponsored Brands also needs `campaignId` and `adGroupId`.

For Sponsored Products exclusions supply the campaign ID and the ad group ID when applicable. A keyword needs `parameters.keywordText` and `parameters.matchType`. For an ASIN, use a nonempty `parameters.expression` array such as `[{"type":"ASIN_SAME_AS","value":"B000000001"}]`. Never guess a missing parent, identifier, amount or expression. Record the safe validation hint and request ID for unresolved failures.

For inventory, check the live catalog. The inventory snapshot input accepts `accountIds`, `where`, `orderBy` and `pagination`. Do not send the campaign `dateRange` argument. Read `fbaInventory.fulfillableQuantity`, `fbaDateControls.reportDate`, `merchantFulfilledInventory.listingExists`, `merchantFulfilledInventory.fulfillableQuantity` and the inventory report date as applicable. A null listing quantity does not establish zero stock. When the approved protocol does not define which fulfillment channel or freshness to use, report the uncertainty before recommending an increase.

## Amazon proposal checks

Use `ppc_amazon_catalog` without arguments to refresh the index. For a specific
Ads proposal pass, for example, `{"entity":"keyword","action":"update_status","adProduct":"SPONSORED_BRANDS"}`.
Match the exact product and action. Read `inputRequirements.parameterSchema`
for canonical parameters after parent IDs are resolved, `proposalExample` for
the proposal inside the tool request, and `correction` for common mistakes.
Replace every sample ID and amount with verified values. Never send the
example unchanged. If details are missing, verify required fields before proposing.

For `campaign.create`, read the matching ad product's
`inputRequirements.parameterSchema` in `ppc_amazon_catalog`. Provide
`name`, `state`, `targetingType` and a positive `dailyBudget`. Omit unset
dates and use `YYYY-MM-DD` for `startDate` and `endDate` across all products.
Keep the end date on or after the start date. Check nested fields including
`extras` against the selected schema. Both direct and automation proposals
check for unsupported fields and invalid dates before sending. If the API
provides an older catalog without this schema, the existing generic checks
still apply. The API also validates conflicts and product-specific rules.

`ppc_native_proposal_prepare`, `ppc_ad_hoc_proposal_prepare` and
`ppc_amazon_propose` check the Action catalog before a proposal POST. The
native client caches a catalog read for up to 60 seconds per API origin,
organization, user and token ID. Call `ppc_amazon_catalog` to refresh it.
The catalog requires Action read access. Preparation still requires proposal
access. These checks do not change approval permissions or report-only rules.

- Match the exact entity, action and ad product. Apply the published
  `inputRequirements`, including positive amounts, parent IDs and grouping.
  Older servers may omit some requirements. The Action API always has the
  final decision.
- A local `PROPOSAL_PREFLIGHT_FAILED` means no proposal was sent. Correct
  only the indicated input using verified data. Keep the run claim and the
  key for the same intended change. Never invent a current amount or parent
  ID, drop a precondition or resubmit an ambiguous write as a new proposal.
- When several negative creations are justified, submit one per term or
  expression, with separate stable outcome keys. When grouping supported
  updates, use one action name, no proposal-level target, and a distinct
  target on each item. Keep the same account and ad product. Do not mix a
  pause and a budget change in a provider batch.
- A catalog read failure or an invalid catalog response stops submission.
  A server rejection can supply a safe field path and request ID. Record
  those in the run report without including tokens or full request bodies.

Example item for a daily budget reduction from USD 12 to USD 6:

```json
{"action":"update_budget","actionSchemaVersion":"1.0","parameters":{"dailyBudget":{"amount":6,"currency":"USD"}},"preconditions":{"expected":{"dailyBudget":{"amount":12,"currency":"USD"}}}}
```

For a Sponsored Brands keyword pause, preserve the verified current state and
the full target. Example proposal fragment with synthetic IDs:

```json
{"entity":"keyword","adProduct":"SPONSORED_BRANDS","actions":["update_status"],"target":{"campaignId":"101","adGroupId":"202","keywordId":"303"},"items":[{"action":"update_status","actionSchemaVersion":"1.0","parameters":{"state":"PAUSED"},"preconditions":{"expected":{"state":"ENABLED"}}}]}
```

Use the live schema version, authorized account, applicable KPI links and the
required decision fields from the original tool contract.
