# Native context and authoring

The native runtime uses authenticated Commerce Spine APIs. Read the two operating skills and their typed contracts through MCP resources or `ppc_workflow_guide`; setup is documented in [setup.md](setup.md).

Native context discovery (`ppc_native_analyses`, `ppc_account_briefing`, `ppc_start_recurring_analysis`) returns explicit linked SOP, KPI and information IDs. `includeContext:true` returns complete pinned records, rich documents, tags, stable tag IDs, properties and references. GraphQL errors/partial bundles are failures, never complete context.

`ppc_start_recurring_analysis` only prepares a read-only brief. A real occurrence uses `ppc_native_run_start`, heartbeat/proposal tools, and immutable `ppc_native_run_complete` reporting against `/action/v1/automation`. Native history lives in Commerce Spine PostgreSQL. No native ID belongs in legacy local/Notion run tools.

Business proposals use `/action/v1/action-proposals` and current Business feature, role and account guards. Shared metadata uses the same existing Console metadata APIs as the deployed editor; these names save immediately and values remain per-document. Source hierarchy registration selects connected canonical identities, never provisions them.

For explicit changes, `ppc_capabilities` reports whether the API allows delegated approval for each domain. Use `ppc_review_prepare` to get the proposal's approval capability, version and payload hash, then send the same version and hash to `ppc_proposal_approve` if the API permits. Rejection and KPI-impact keep/cancel decisions use authenticated Console review. Effective Business data changes when the worker commits the approved version. Amazon proposals created by the analysis tools require applicable approved KPI versions, evidence, rationale, expected effect and a represented period. A direct Amazon Ads request uses `ppc_amazon_propose` with the catalog schema.

Version0.2's optional local service remains compatibility-only. Its legacy run/Notion tools are not advertised by a native connection. New native availability is discovered dynamically rather than hard-coding the original single-user rollout.

## Discover existing Amazon Ads proposals

Use `list_amazon_proposals` for the account queue. Supply `accountId` from `ppc_identity` and optionally `status`, `entity`, `action`, `targetId` or `limit` (1–50, default 10). Status defaults to `PENDING_APPROVAL`. Follow `pageInfo.next` as `after` until null with the same filters. Readers with `action:read` see all authors on their permitted accounts. Use `items` for the matching batch members. `itemCount` counts the full proposal. Use `ppc_review_prepare` to read the exact visible proposal. Do not use the Business list for Amazon Ads.

Before proposing changes to existing targets, call `check_proposal_conflicts` for each account. Include 1–1,000 pairs of `entity` and string `targetId` per request, keeping IDs intact. Check every result by index. A pending bid can block a pause of the same keyword. Other targets in that campaign may remain available. Report each busy target separately and show only returned references. Treat `busy: true` with empty conflicts as restricted. Never infer availability from a failed request, an incomplete list or a missing Ads connection. If submission returns `409 TARGET_BUSY`, refresh the relevant targets. Do not overwrite, cancel, approve, split or retry a proposal automatically. Discovery grants no new authority.

Example tool inputs for one account

```json
{"accountId":"account_1","entity":"keyword","action":"update_bid","limit":10}
```

```json
{"accountId":"account_1","targets":[{"entity":"keyword","targetId":"9007199254741111"},{"entity":"campaign","targetId":"42"}]}
```

For preflight use the target ID on an existing entity. A new keyword or negative creation has no existing target ID. Do not substitute its parent ID. Discovery is read-only and requires the corresponding Action API release.
