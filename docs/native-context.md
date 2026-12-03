# Native context and authoring

The native runtime uses authenticated Commerce Spine APIs. Read the two operating skills and their typed contracts through MCP resources or `ppc_workflow_guide`; setup is documented in [setup.md](setup.md).

Native context discovery (`ppc_native_analyses`, `ppc_account_briefing`, `ppc_start_recurring_analysis`) returns explicit linked SOP, KPI and information IDs. `includeContext:true` returns complete pinned records, rich documents, tags, stable tag IDs, properties and references. GraphQL errors/partial bundles are failures, never complete context.

`ppc_start_recurring_analysis` only prepares a read-only brief. A real occurrence uses `ppc_native_run_start`, heartbeat/proposal tools, and immutable `ppc_native_run_complete` reporting against `/action/v1/automation`. Native history lives in Commerce Spine PostgreSQL. No native ID belongs in legacy local/Notion run tools.

Business proposals use `/action/v1/action-proposals` and current Business feature, role and account guards. Shared metadata uses the same existing Console metadata APIs as the deployed editor; these names save immediately and values remain per-document. Source hierarchy registration selects connected canonical identities, never provisions them.

For explicit changes, `ppc_capabilities` reports whether the API allows delegated approval for each domain. Use `ppc_review_prepare` to get the proposal's approval capability, version and payload hash, then send the same version and hash to `ppc_proposal_approve` if the API permits. Rejection and KPI-impact keep/cancel decisions use authenticated Console review. Effective Business data changes when the worker commits the approved version. Amazon proposals created by the analysis tools require applicable approved KPI versions, evidence, rationale, expected effect and a represented period. A direct Amazon Ads request uses `ppc_amazon_propose` with the catalog schema.

Version0.2's optional local service remains compatibility-only. Its legacy run/Notion tools are not advertised by a native connection. New native availability is discovered dynamically rather than hard-coding the original single-user rollout.
