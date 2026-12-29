# Campaign structures

Use `ppc_amazon_campaign_structure` or `POST /action/v1/amazon/campaign-structures` with a fresh UUID v4 per plan. The following example uses a synthetic account. Replace the account and request ID before use.

```json
{
  "requestId": "11111111-1111-4111-8111-111111111111",
  "amazonAccountId": "one",
  "adProduct": "SPONSORED_PRODUCTS",
  "campaign": {
    "name": "Demo", "state": "PAUSED", "dailyBudget": 20, "targetingType": "MANUAL",
    "adGroups": [
      {"name":"A","defaultBid":1,"keywords":[{"keywordText":"red bag","matchType":"EXACT","bid":1}]},
      {"name":"B","defaultBid":1,"keywords":[{"keywordText":"blue bag","matchType":"PHRASE","bid":1}]}
    ]
  }
}
```

The call creates one proposal. Review the whole tree in the Action Queue. Individual approval binds the version and payload hash. Changing the plan requires a new proposal. Cancel the pending original first. The tool never approves a proposal.

The campaign starts paused. After approval the worker saves each provider ID and resolves the parent of each subsequent operation. It enables the campaign only after all steps succeed and only when the approved campaign state was ENABLED. A partially created tree may remain paused. Inspect the proposal before taking any corrective action.

Repeat the same request ID and body for a lost submission response. To resume a confirmed rejection after fixing an external issue, use the original identity and payload with `resumeFromAttempt` set to the failed attempt number. The original approval must still be valid. Reconcile ambiguous provider responses manually before any further creation. Never submit a second request ID to retry an uncertain dispatch.
