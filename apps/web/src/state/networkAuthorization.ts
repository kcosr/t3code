import { createNetworkAuthorizationEnvironmentAtoms } from "@t3tools/client-runtime/state/networkAuthorization";

import { connectionAtomRuntime } from "../connection/runtime";

export const networkAuthorizationEnvironment =
  createNetworkAuthorizationEnvironmentAtoms(connectionAtomRuntime);
