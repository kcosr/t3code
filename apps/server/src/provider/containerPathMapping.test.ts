import * as NodeAssert from "node:assert/strict";

import { describe, it } from "vite-plus/test";

import { mapCwdForAppleContainer } from "./containerPathMapping.ts";

describe("mapCwdForAppleContainer", () => {
  const environment = {
    HOME: "/Users/alice",
    T3_APPLE_CONTAINER_HOST_ROOT: "/Users/alice/shared",
    T3_APPLE_CONTAINER_GUEST_ROOT: "/home/alice/shared",
  };

  it("maps the shared root and its descendants", () => {
    NodeAssert.equal(
      mapCwdForAppleContainer("/Users/alice/shared", environment),
      "/home/alice/shared",
    );
    NodeAssert.equal(
      mapCwdForAppleContainer("/Users/alice/shared/project/src", environment),
      "/home/alice/shared/project/src",
    );
  });

  it("maps an unmounted host cwd to the container home used by the wrapper", () => {
    NodeAssert.equal(mapCwdForAppleContainer("/Users/alice", environment), "/home/alice");
    NodeAssert.equal(mapCwdForAppleContainer("/tmp/t3-provider-probe", environment), "/home/alice");
  });

  it("does not alter cwd when container path mapping is not configured", () => {
    NodeAssert.equal(mapCwdForAppleContainer("/tmp/project", {}), "/tmp/project");
  });
});
