import * as Schema from "effect/Schema";

import { TrimmedNonEmptyString } from "./baseSchemas.ts";

export const NetworkAuthorizationDecision = Schema.Literals(["allow_once", "always_allow", "deny"]);
export type NetworkAuthorizationDecision = typeof NetworkAuthorizationDecision.Type;

export const NetworkAuthorizationCredentialId = Schema.Literal("github");
export type NetworkAuthorizationCredentialId = typeof NetworkAuthorizationCredentialId.Type;

export const NetworkAuthorizationCredential = Schema.Struct({
  id: NetworkAuthorizationCredentialId,
  displayName: TrimmedNonEmptyString,
  detail: TrimmedNonEmptyString,
  configured: Schema.Boolean,
});
export type NetworkAuthorizationCredential = typeof NetworkAuthorizationCredential.Type;

export const NetworkAuthorizationPendingRequest = Schema.Struct({
  decisionKey: TrimmedNonEmptyString,
  ruleId: TrimmedNonEmptyString,
  origin: TrimmedNonEmptyString,
  url: TrimmedNonEmptyString,
  method: TrimmedNonEmptyString,
  invocation: Schema.Literals(["decision_only", "effects_allowed"]),
  credentialId: Schema.NullOr(NetworkAuthorizationCredentialId),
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
  version: Schema.Literal(2),
  listening: Schema.Boolean,
  socketPath: TrimmedNonEmptyString,
  credentials: Schema.Array(NetworkAuthorizationCredential),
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

export const NetworkAuthorizationRemoveSavedApprovalInput = Schema.Struct({
  decisionKey: TrimmedNonEmptyString,
});
export type NetworkAuthorizationRemoveSavedApprovalInput =
  typeof NetworkAuthorizationRemoveSavedApprovalInput.Type;

export const NetworkAuthorizationSetCredentialInput = Schema.Struct({
  credentialId: NetworkAuthorizationCredentialId,
  secret: Schema.String,
});
export type NetworkAuthorizationSetCredentialInput =
  typeof NetworkAuthorizationSetCredentialInput.Type;

export const NetworkAuthorizationRemoveCredentialInput = Schema.Struct({
  credentialId: NetworkAuthorizationCredentialId,
});
export type NetworkAuthorizationRemoveCredentialInput =
  typeof NetworkAuthorizationRemoveCredentialInput.Type;

export class NetworkAuthorizationError extends Schema.TaggedErrorClass<NetworkAuthorizationError>()(
  "NetworkAuthorizationError",
  {
    message: TrimmedNonEmptyString,
  },
) {}
