# Commerce Spine MCP 0.3.16 preview

- Connect the native MCP through the Commerce Spine Console. Sign in there, review the local callback and confirm the Agent token. The local MCP checks the identity and organization before saving the connection.
- Open the individual campaign proposal from both submission and review links. The links also work with the previous Console when already signed in.
- Existing connections remain usable. Approval rules are unchanged.

Deploy the matching Console update for sign-in redirects and older links. No new migrations are required. Keep v0.3.15-rc.1 for rollback.
