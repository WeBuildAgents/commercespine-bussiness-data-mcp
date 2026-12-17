# Commerce Spine MCP 0.3.8 preview

Use list_amazon_proposals to page through the Amazon Ads queue for one authorized account. Pass pageInfo.next as after to continue. The default status is PENDING_APPROVAL. Refresh the list without a cursor if the previous cursor is no longer valid.

Use check_proposal_conflicts to check up to 1,000 existing targets before preparing a change. A busy target can have no visible proposal details when a different account shares the advertising profile. An unavailable Ads connection leaves availability unknown. Neither method creates, approves or executes a proposal.

This preview uses the companion API update in WeBuildAgents/ecombrain-data-layer-AOS- PR #202. Keep the previous 0.3.7 preview available for rollback. No account credentials are bundled.

- Codex and Claude Code: extract the ZIP and run `node install.mjs codex` or `node install.mjs claude-code`.
- Claude Desktop: open the MCPB bundle and review the installation prompt.
- Verify the matching archive checksum in SHA256SUMS.txt first. ZIP and MCPB have identical contents.
- After restarting the client, use `ppc_connect`, complete browser sign-in, then check `ppc_identity` and `ppc_capabilities`.

**Backend prerequisites** are listed in `release.json`. Delegated approval requires the approval API and its database migration. For proposals that require human review, the MCP provides the authenticated Console link.

The package build runs source tests and packaged stdio discovery in an isolated directory with production dependencies only. See the README and setup guide for supported harnesses.

Production manual-run acceptance also passed using the downloaded 0.3.3 bundle: approved linked context and assignment, occurrence claim, heartbeat, daily KPI retrieval, durable `no_action` report, read-back and identical claim/completion replays. Missing dates remained explicit; no Amazon proposals or provider changes were made by the acceptance run. This establishes the manual native run path, not a hosted scheduler or every provider operation.
