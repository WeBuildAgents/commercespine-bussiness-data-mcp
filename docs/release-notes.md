# Commerce Spine MCP 0.3.12 preview

Use `ppc_amazon_catalog` with `entity`, `action` and `adProduct` to retrieve a proposal example, parameter schema and correction for one Ads action. For example, use `{"entity":"keyword","action":"update_status","adProduct":"SPONSORED_BRANDS"}`. Verify the parent IDs and replace every sample value before proposing. Calling the tool without arguments still refreshes the compact index. Proposal approval rules are unchanged.

Update the Action Layer first to enable detailed guides. Older APIs still return their original input hints. Keep the 0.3.10 preview available for rollback. No account credentials are bundled.

- Codex and Claude Code: extract the ZIP and run `node install.mjs codex` or `node install.mjs claude-code`.
- Claude Desktop: open the MCPB bundle and review the installation prompt.
- Verify the matching archive checksum in SHA256SUMS.txt first. ZIP and MCPB have identical contents.
- After restarting the client, use `ppc_connect`, complete browser sign-in, then check `ppc_identity` and `ppc_capabilities`.

**Backend prerequisites** are listed in `release.json`. Delegated approval requires the approval API and its database migration. For proposals that require human review, the MCP provides the authenticated Console link.

The package build runs source tests and packaged stdio discovery in an isolated directory with production dependencies only. See the README and setup guide for supported harnesses.

Production manual-run acceptance also passed using the downloaded 0.3.3 bundle: approved linked context and assignment, occurrence claim, heartbeat, daily KPI retrieval, durable `no_action` report, read-back and identical claim/completion replays. Missing dates remained explicit; no Amazon proposals or provider changes were made by the acceptance run. This establishes the manual native run path, not a hosted scheduler or every provider operation.
