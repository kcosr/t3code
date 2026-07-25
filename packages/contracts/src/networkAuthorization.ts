import * as Schema from "effect/Schema";

import { TrimmedNonEmptyString } from "./baseSchemas.ts";

export const NetworkAuthorizationDecision = Schema.Literals(["allow_once", "always_allow", "deny"]);
export type NetworkAuthorizationDecision = typeof NetworkAuthorizationDecision.Type;

export const NetworkAuthorizationPendingRequest = Schema.Struct({
  decisionKey: TrimmedNonEmptyString,
  ruleId: TrimmedNonEmptyString,
  origin: TrimmedNonEmptyString,
  url: TrimmedNonEmptyString,
  method: TrimmedNonEmptyString,
  invocation: Schema.Literals(["decision_only", "effects_allowed"]),
  requestCount: Schema.Int,
  firstSeenAt: TrimmedNonEmptyString,
});
export type NetworkAuthorizationPendingRequest = typeof NetworkAuthorizationPendingRequest.Type;

export const NetworkAuthorizationSavedApproval = Schema.Struct({
  decisionKey: TrimmedNonEmptyString,
  ruleId: TrimmedNonEmptyString,
  origin: TrimmedNonEmptyString,
  createdAt: TrimmedNonEmptyString,
});
export type NetworkAuthorizationSavedApproval = typeof NetworkAuthorizationSavedApproval.Type;

export const NetworkAuthorizationHistoryEntry = Schema.Struct({
  id: TrimmedNonEmptyString,
  ruleId: TrimmedNonEmptyString,
  origin: TrimmedNonEmptyString,
  url: TrimmedNonEmptyString,
  method: TrimmedNonEmptyString,
  decision: Schema.Literals(["allow", "deny"]),
  scope: Schema.Literals(["once", "saved", "automatic"]),
  decidedAt: TrimmedNonEmptyString,
});
export type NetworkAuthorizationHistoryEntry = typeof NetworkAuthorizationHistoryEntry.Type;

export const NetworkAuthorizationSnapshot = Schema.Struct({
  version: Schema.Literal(1),
  listening: Schema.Boolean,
  socketPath: TrimmedNonEmptyString,
  pending: Schema.Array(NetworkAuthorizationPendingRequest),
  saved: Schema.Array(NetworkAuthorizationSavedApproval),
  history: Schema.Array(NetworkAuthorizationHistoryEntry),
});
export type NetworkAuthorizationSnapshot = typeof NetworkAuthorizationSnapshot.Type;

export const NetworkAuthorizationRespondInput = Schema.Struct({
  decisionKey: TrimmedNonEmptyString,
  decision: NetworkAuthorizationDecision,
});
export type NetworkAuthorizationRespondInput = typeof NetworkAuthorizationRespondInput.Type;

export const NetworkAuthorizationResetInput = Schema.Struct({
  scope: Schema.Literals(["saved", "history", "all"]),
});
export type NetworkAuthorizationResetInput = typeof NetworkAuthorizationResetInput.Type;

export class NetworkAuthorizationError extends Schema.TaggedErrorClass<NetworkAuthorizationError>()(
  "NetworkAuthorizationError",
  {
    message: TrimmedNonEmptyString,
  },
) {}
