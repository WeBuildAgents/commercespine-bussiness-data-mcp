# Commerce Spine Business Data MCP

## Account capacity

A refusal with `ACCOUNT_CAPACITY_BLOCKED` identifies a plan limit. Show the affected account, the ASIN or campaign usage and limit when present, and the [Billing page](https://console.commercespine.com/settings/billing). Treat partial counts as lower bounds. Stop the operation and keep the session. Never retry a denied action, reconnect, or change the plan automatically.

Successful calls can include `capacityWarnings` with a grace deadline. Return the data and explain the warning. If `capacityFiltered` is present, tell the user which accounts were omitted so totals are understood in context.

The native briefing, analyses and start tools expose notices alongside their data. Raw queries keep GraphQL `extensions` and Action responses keep `meta`. Both text and `structuredContent.error` carry the reason on refusal. An HTTP 401 still requires authentication.

Connect Codex, Claude Code or Claude Desktop to Commerce Spine through a local MCP server and two operating skills. Sign in in your browser; credentials stay outside the conversation.

**Preview release:** the package is independently tested. Native recurring-run reporting and proposal workflows require the matching server rollout and migrations 45 and 46. Use `ppc_capabilities` after login to discover what your organization can use. Installing this package does not grant accounts, roles or organization features.

Production acceptance on 20 November 2026 verified real browser sign-in, an approved manual analysis with linked SOP/Business/KPI revisions, assigned-work discovery, daily KPI reads, heartbeat, saved `no_action` reporting and identical claim/completion replays using the downloaded 0.3.3 bundle. The report kept missing data explicit. No Amazon proposals or provider changes were made by that acceptance run.

## Ask your agent to set it up

Give a local Codex or Claude Code agent this repository URL and this instruction:

> Set up the Commerce Spine MCP from https://github.com/WeBuildAgents/commercespine-bussiness-data-mcp. Read README.md and docs/setup.md, use the reviewed release, verify its checksums, install for my client, and guide me through browser login. Then show my identity, available accounts and capabilities. Do not request passwords or tokens in chat.

The agent can prepare the local configuration. You complete sign-in and any client installation confirmations yourself. Claude Desktop users install the bundle through the app as described below. A GitHub URL alone is not a running MCP endpoint.

## Install

Download assets from [Releases](https://github.com/WeBuildAgents/commercespine-bussiness-data-mcp/releases), including preview releases. Use `SHA256SUMS.txt` to verify the downloaded archive before opening it. On macOS/Linux use `shasum -a 256 FILE`; on PowerShell use `Get-FileHash FILE -Algorithm SHA256` and compare the result with the matching checksum entry.

| Client | Installation |
| --- | --- |
| Codex | Install Node.js 22+ and the official Codex CLI. Extract the ZIP to a permanent directory, open a terminal there, and run `node install.mjs codex`. |
| Claude Code | Install Node.js 22+ and the official native Claude Code CLI. Extract the ZIP to a permanent directory and run `node install.mjs claude-code`. |
| Claude Desktop | Download and open the `.mcpb` bundle, review its details and confirm installation. Requires a Desktop version supporting local MCP bundles and Node 22+. |

The ZIP includes production dependencies; no npm install is needed for a release. CLI installation registers the MCP and copies both skills. Add `--dry-run` to inspect the plan. Existing server entries or skills are preserved; follow [updates and manual configuration](docs/setup.md) for an existing installation. Keep the extracted directory at its registered path.

Restart your client. Ask it to call `ppc_connect`, open the returned Commerce Spine Console link, sign in to Commerce Spine and confirm your connection. Then ask for `ppc_identity` and `ppc_capabilities`. If login is pending, finish the browser flow before asking again. Do not paste credentials into the agent.

## What the agent learns

- **Automation:** discover assigned recurring analyses; read the linked approved SOPs, Business Data and KPI targets; claim the intended occurrence; collect evidence; prepare KPI-linked proposals following its protocol; save the run outcome and read back its history.
- **Business and ad hoc analysis:** discover accessible accounts and the data catalog; analyze a defined reporting period; read and propose revisions to Business items and rich documents; reuse organization-wide tags and property names; provide exact review links.

Skills are available as `sellerplex-automation` and `sellerplex-business` in CLI clients. All clients can use MCP resources, prompts and `ppc_workflow_guide`. The API reports approval capability separately for Amazon Ads and Business Data. Role permissions and the token’s delegation in the Console control which proposals the MCP can approve. The worker applies the exact approved version. `ppc_review_prepare` returns the Console review link when the API requires a human decision.

Installation creates no schedule. Choose accounts, timezone and cadence before setting up a runner. The machine, client and connection must remain available for scheduled work. Local stdio bundles do not create a Claude web connector.

## Develop and verify

```sh
npm ci --ignore-scripts
npm test
node scripts/build-release.mjs
```

Then, in `artifacts/commercespine-mcp-0.3.16`, run `npm ci --omit=dev --ignore-scripts`. Return to the repository root and run `node test/distribution-smoke.mjs artifacts/commercespine-mcp-0.3.16`. The release workflow validates the manifest with the official MCPB packager, packages the runtime and publishes checksummed assets only after tests pass.

Tests cover stdio discovery, workflow resources, Console authorization and loopback callback validation, credential redaction/storage, refresh locking and restricted API routing using fixtures. Distribution checks run the packaged server from an isolated directory. These checks do not constitute a recipient's real-account login, production backend rollout or cross-platform client UI certification.

See [setup and operations](docs/setup.md), [native context](docs/native-context.md) and [release compatibility](release.json). This repository contains generic runtime code and instructions, without customer records or saved sessions. The source is public; no open-source license is granted by this repository. Contact SellerPlex for redistribution terms.

See [Campaign structures](docs/campaign-structures.md) for single-proposal campaign creation and recovery.
