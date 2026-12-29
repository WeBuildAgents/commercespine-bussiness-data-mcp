# Commerce Spine MCP 0.3.13 preview

Review the effect of a proposed Business Information, SOP or KPI revision on recurring analyses before approval. Reviewers can choose to update all displayed links or approve the document alone. Pending proposals still need a separate review. A changed dependency requires a fresh review.

Deploy the compatible Action API and worker with migration 1720000000092 first. This preview retains the catalog guides and run conflict diagnostics from 0.3.12. Keep that preview for rollback. Older clients cannot approve document revisions with linked impact. No account credentials are bundled.

- Codex and Claude Code: extract the ZIP and run `node install.mjs codex` or `node install.mjs claude-code`.
- Claude Desktop: open the MCPB bundle and review the installation prompt.
- Verify the matching archive checksum in SHA256SUMS.txt first. ZIP and MCPB have identical contents.
- After restarting the client, use `ppc_connect`, complete browser sign-in, then check `ppc_identity` and `ppc_capabilities`.

**Backend prerequisites** are listed in `release.json`. Delegated approval requires the approval API and its database migration. For proposals that require human review, the MCP provides the authenticated Console link.

The package build runs source tests and packaged stdio discovery in an isolated directory with production dependencies only. See the README and setup guide for supported harnesses.

Production manual-run acceptance also passed using the downloaded 0.3.3 bundle: approved linked context and assignment, occurrence claim, heartbeat, daily KPI retrieval, durable `no_action` report, read-back and identical claim/completion replays. Missing dates remained explicit; no Amazon proposals or provider changes were made by the acceptance run. This establishes the manual native run path, not a hosted scheduler or every provider operation.
