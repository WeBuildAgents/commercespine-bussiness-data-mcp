# Commerce Spine MCP 0.3.9 preview

Campaign creation now checks the product-specific parameter schema from ppc_amazon_catalog before direct and automation submissions. An unsupported field or invalid date is reported with the item path. Use YYYY-MM-DD for optional startDate and endDate values. The end date must be on or after the start date.

The updated Action Layer supplies the schema and validates the proposal again. Older catalogs retain generic checks. The separate Action Worker update formats the calendar dates for Amazon Ads. Keep the 0.3.8 preview available for rollback. No account credentials are bundled.

- Codex and Claude Code: extract the ZIP and run `node install.mjs codex` or `node install.mjs claude-code`.
- Claude Desktop: open the MCPB bundle and review the installation prompt.
- Verify the matching archive checksum in SHA256SUMS.txt first. ZIP and MCPB have identical contents.
- After restarting the client, use `ppc_connect`, complete browser sign-in, then check `ppc_identity` and `ppc_capabilities`.

**Backend prerequisites** are listed in `release.json`. Delegated approval requires the approval API and its database migration. For proposals that require human review, the MCP provides the authenticated Console link.

The package build runs source tests and packaged stdio discovery in an isolated directory with production dependencies only. See the README and setup guide for supported harnesses.

Production manual-run acceptance also passed using the downloaded 0.3.3 bundle: approved linked context and assignment, occurrence claim, heartbeat, daily KPI retrieval, durable `no_action` report, read-back and identical claim/completion replays. Missing dates remained explicit; no Amazon proposals or provider changes were made by the acceptance run. This establishes the manual native run path, not a hosted scheduler or every provider operation.
