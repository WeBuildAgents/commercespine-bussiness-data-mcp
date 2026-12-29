# Commerce Spine MCP 0.3.15 preview

Use `ppc_amazon_campaign_structure` to submit a complete Amazon campaign for review in one proposal. Follow the returned link to review the groups, ads, targets and keywords. The worker creates the campaign paused and only enables it after all steps succeed if requested. See [Campaign structures](campaign-structures.md) for request and recovery examples.

Requires migration 0098 and the matching Action API, worker and Console. Keep 0.3.14 for client rollback. Retain stored plans and receipts during any rollback.

- Codex and Claude Code: extract the ZIP and run `node install.mjs codex` or `node install.mjs claude-code`.
- Claude Desktop: open the MCPB bundle and review the installation prompt.
- Verify the matching archive checksum in SHA256SUMS.txt first. ZIP and MCPB have identical contents.
- After restarting the client, use `ppc_connect`, complete browser sign-in, then check `ppc_identity` and `ppc_capabilities`.

**Backend prerequisites** are listed in `release.json`. Delegated approval requires the approval API and its database migration. For proposals that require human review, the MCP provides the authenticated Console link.

The package build runs source tests and packaged stdio discovery in an isolated directory with production dependencies only. See the README and setup guide for supported harnesses.

Production manual-run acceptance also passed using the downloaded 0.3.3 bundle: approved linked context and assignment, occurrence claim, heartbeat, daily KPI retrieval, durable `no_action` report, read-back and identical claim/completion replays. Missing dates remained explicit; no Amazon proposals or provider changes were made by the acceptance run. This establishes the manual native run path, not a hosted scheduler or every provider operation.
