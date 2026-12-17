# Commerce Spine MCP 0.3.7 preview

This release checks Amazon Ads proposals against the current Action catalog before sending them. Use dailyBudget for both the proposed amount and its current value. Give each supported batch one action and distinct targets. Include the campaign and ad group IDs for Sponsored Brands keyword status changes.

When the client blocks a request, correct the field it identifies and retry. Refresh the catalog with ppc_amazon_catalog when the contract is unavailable or stale. Approval, permissions and execution still belong to the service. Report-only runs still cannot create proposals.

Install this preview after the companion API update in WeBuildAgents/ecombrain-data-layer-AOS- PR #198. Keep the previous bundle available for rollback. No account credentials are bundled.

- Codex and Claude Code: extract the ZIP and run `node install.mjs codex` or `node install.mjs claude-code`.
- Claude Desktop: open the MCPB bundle and review the installation prompt.
- Verify the matching archive checksum in SHA256SUMS.txt first. ZIP and MCPB have identical contents.
- After restarting the client, use `ppc_connect`, complete browser sign-in, then check `ppc_identity` and `ppc_capabilities`.

**Backend prerequisites** are listed in `release.json`. Delegated approval requires the approval API and its database migration. For proposals that require human review, the MCP provides the authenticated Console link.

The package build runs source tests and packaged stdio discovery in an isolated directory with production dependencies only. See the README and setup guide for supported harnesses.

Production manual-run acceptance also passed using the downloaded 0.3.3 bundle: approved linked context and assignment, occurrence claim, heartbeat, daily KPI retrieval, durable `no_action` report, read-back and identical claim/completion replays. Missing dates remained explicit; no Amazon proposals or provider changes were made by the acceptance run. This establishes the manual native run path, not a hosted scheduler or every provider operation.
