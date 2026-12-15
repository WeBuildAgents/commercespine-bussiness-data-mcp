# Commerce Spine MCP 0.3.6 preview

Start a simulation with `executionMode: "report_only"`. The API blocks proposal creation for that run and records the recommendation count separately from the number of proposals. Existing runs keep their recorded history. A successful report-only run must include `recommendationCount`, even when zero.

Ordinary run reads now return the outcome, report and proposal links without repeating large documents. Use `includeContext: true` to inspect the original snapshot. A completed analysis with zero proposals is a successful `no_action` outcome on the updated API.

Run and evidence history no longer send document approval filters. Validation failures now identify supported fields and suggest a correction when possible. Share the request ID for support. Do not share raw credentials or client content.

Deploy the companion Automation API changes before distributing this build. The MCP can read older servers, but the previous API still requires explicit `no_action` when no proposals exist.

- Codex and Claude Code: extract the ZIP and run `node install.mjs codex` or `node install.mjs claude-code`.
- Claude Desktop: open the MCPB bundle and review the installation prompt.
- Verify the matching archive checksum in SHA256SUMS.txt first. ZIP and MCPB have identical contents.
- After restarting the client, use `ppc_connect`, complete browser sign-in, then check `ppc_identity` and `ppc_capabilities`.

**Backend prerequisites** are listed in `release.json`. Delegated approval requires the approval API and its database migration. For proposals that require human review, the MCP provides the authenticated Console link.

The package build runs source tests and packaged stdio discovery in an isolated directory with production dependencies only. See the README and setup guide for supported harnesses.

Production manual-run acceptance also passed using the downloaded 0.3.3 bundle: approved linked context and assignment, occurrence claim, heartbeat, daily KPI retrieval, durable `no_action` report, read-back and identical claim/completion replays. Missing dates remained explicit; no Amazon proposals or provider changes were made by the acceptance run. This establishes the manual native run path, not a hosted scheduler or every provider operation.
