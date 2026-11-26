# Rule administration API

All routes are under /api and need a logged-in session. Actions always run as the logged-in user.

| Route | Permission | Purpose |
|---|---|---|
| GET /rules | rules.view | Every rule with its live version and any change waiting for a decision |
| GET /rule-changes | rules.view | Change requests. Filter: status (pending, decided, all), page, per_page |
| GET /rule-changes/{id} | rules.view | One request: reason, proposal, the live version, backtests, timeline, `can`, `blocked_reason` |
| POST /rule-changes | rules.propose | Propose a new rule or a new version: code, type, name, rationale, parameters, severity, reason |
| POST /rules/{code}/retire | rules.propose | Propose switching a rule off: reason |
| POST /rule-changes/{id}/withdraw | rules.propose | The proposer closes their own pending request |
| POST /rule-changes/{id}/approve | rules.decide | A different person approves; the version goes live in the same transaction. Optional note |
| POST /rule-changes/{id}/reject | rules.decide | A different person rejects. Note required |
| POST /rule-changes/{id}/backtest | rules.backtest | Replay the proposal over history (always rolled back). Optional from_id, to_id |

Every action returns the request as it now stands (201 for a new proposal).

## Errors
Every failure has a `reason` (stable, for code) and a `message` (for people).
404 REQUEST_NOT_FOUND, UNKNOWN_RULE. 403 SELF_APPROVAL, NOT_MAKER.
409 ALREADY_DECIDED, PENDING_EXISTS. 422 INVALID_INPUT, INVALID_RULE, TYPE_MISMATCH,
NOTHING_TO_RETIRE, or field-level validation errors.

## `can` and `blocked_reason`
`can.approve/reject/withdraw/backtest` say what this user may do right now. They are hints;
the server enforces everything again. When the proposer also holds rules.decide,
`blocked_reason` explains why they cannot decide their own change.

## Why the proposer is not hidden from the decision
The UI shows the reason instead of just removing the buttons, so four-eyes is visible, not implied.
The database still enforces it (`CHECK (checker <> maker)`).