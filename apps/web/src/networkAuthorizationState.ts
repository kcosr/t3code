import type { NetworkAuthorizationSnapshot } from "@t3tools/contracts";

import { networkAuthorizationEnvironment } from "./state/networkAuthorization";
import { usePrimaryEnvironmentId } from "./state/environments";
import { useEnvironmentQuery } from "./state/query";

export function useNetworkAuthorizationSnapshot(): {
  readonly snapshot: NetworkAuthorizationSnapshot | null;
  readonly error: string | null;
  readonly isPending: boolean;
} {
  const environmentId = usePrimaryEnvironmentId();
  const query = useEnvironmentQuery(
    environmentId === null
      ? null
      : networkAuthorizationEnvironment.events({ environmentId, input: {} }),
  );
  return {
    snapshot: query.data,
    error: query.error,
    isPending: query.isPending,
  };
}
