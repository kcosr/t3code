import { WS_METHODS } from "@t3tools/contracts";
import { Atom } from "effect/unstable/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import {
  createAtomCommandScheduler,
  createEnvironmentRpcCommand,
  createEnvironmentRpcQueryAtomFamily,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "./runtime.ts";

export function createNetworkAuthorizationEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  const scheduler = createAtomCommandScheduler();
  return {
    snapshot: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:network-authorization:snapshot",
      tag: WS_METHODS.networkAuthorizationGet,
      staleTimeMs: 1_000,
    }),
    events: createEnvironmentRpcSubscriptionAtomFamily(runtime, {
      label: "environment-data:network-authorization:events",
      tag: WS_METHODS.subscribeNetworkAuthorization,
      idleTtlMs: 0,
    }),
    respond: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:network-authorization:respond",
      tag: WS_METHODS.networkAuthorizationRespond,
      scheduler,
      concurrency: {
        mode: "singleFlight",
        key: ({ environmentId, input }) => JSON.stringify([environmentId, input.decisionKey]),
      },
    }),
    reset: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:network-authorization:reset",
      tag: WS_METHODS.networkAuthorizationReset,
      scheduler,
      concurrency: {
        mode: "serial",
        key: ({ environmentId }) => environmentId,
      },
    }),
    removeSavedApproval: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:network-authorization:remove-saved-approval",
      tag: WS_METHODS.networkAuthorizationRemoveSavedApproval,
      scheduler,
      concurrency: {
        mode: "serial",
        key: ({ environmentId, input }) => JSON.stringify([environmentId, input.decisionKey]),
      },
    }),
    setCredential: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:network-authorization:set-credential",
      tag: WS_METHODS.networkAuthorizationSetCredential,
      scheduler,
      concurrency: {
        mode: "serial",
        key: ({ environmentId, input }) => JSON.stringify([environmentId, input.credentialId]),
      },
    }),
    removeCredential: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:network-authorization:remove-credential",
      tag: WS_METHODS.networkAuthorizationRemoveCredential,
      scheduler,
      concurrency: {
        mode: "serial",
        key: ({ environmentId, input }) => JSON.stringify([environmentId, input.credentialId]),
      },
    }),
  };
}
