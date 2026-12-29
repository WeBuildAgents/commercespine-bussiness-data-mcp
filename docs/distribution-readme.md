# Commerce Spine MCP · 0.3.16

## Account capacity

A refusal with `ACCOUNT_CAPACITY_BLOCKED` identifies a plan limit. Show the affected account, the ASIN or campaign usage and limit when present, and the [Billing page](https://console.commercespine.com/settings/billing). Treat partial counts as lower bounds. Stop the operation and keep the session. Never retry a denied action, reconnect, or change the plan automatically.

Successful calls can include `capacityWarnings` with a grace deadline. Return the data and explain the warning. If `capacityFiltered` is present, tell the user which accounts were omitted so totals are understood in context.

This distribution includes a self-contained stdio MCP runtime and two operating skills:

- **sellerplex-automation**: assigned recurring analyses, approved linked SOP/Business/KPI context, evidence, KPI-linked pending proposals and native run reporting.
- **sellerplex-business**: ad hoc questions, native Business changes, rich documents, shared organization tags/properties and exact proposal approval.

For Codex, extract this archive and run `node install.mjs codex`. For Claude Code, run `node install.mjs claude-code`. Both support `--dry-run`, preserve unrelated configuration, and refuse existing server/skill collisions. Claude Desktop users open the `.mcpb` file instead. All modes use the same MCP tools, skills and contracts. See [setup](server/docs/setup.md) for manual configuration and updates.

After installation, restart the harness, call `ppc_connect`, complete the Commerce Spine Console sign-in yourself, then check `ppc_identity` and `ppc_capabilities`. Do not paste passwords or API keys into the assistant. Native mode needs no Notion, Docker, local service or local database. No schedules, approvals, provider changes or new user roles are activated by installation.

The server prerequisites are identified in `server/release.json`. Capability discovery reports approval separately for Amazon Ads and Business Data. For an explicit change, the MCP can submit the exact reviewed version for approval when its role and token delegation permit it. The authenticated Console handles human review and KPI impact decisions. The Action worker executes approved changes.

Verify the published SHA256SUMS.txt. This archive contains runtime code/dependencies and generic skills only; no saved sessions, credentials or real-client data. `server/docs/setup.md` distinguishes tested stdio/package behavior from installation or schedules that still need verification on the recipient's actual harness. Claude.ai web requires a separate authenticated remote connector; the local bundle is for desktop/CLI clients.
