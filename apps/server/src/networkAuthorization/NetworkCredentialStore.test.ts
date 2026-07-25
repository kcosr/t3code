import * as Effect from "effect/Effect";
import { describe, expect, it } from "vite-plus/test";

import {
  NetworkCredentialStoreError,
  NetworkCredentialStoreForTesting,
} from "./NetworkCredentialStore.ts";

describe("network credential store", () => {
  it("writes a GitHub token through stdin without placing it in process arguments", async () => {
    const calls: Array<{ args: ReadonlyArray<string>; stdin: Buffer | undefined }> = [];
    const store = NetworkCredentialStoreForTesting.make(async (args, stdin) => {
      calls.push({
        args,
        stdin: stdin === undefined ? undefined : Buffer.from(stdin),
      });
      return { exitCode: 0, stdout: Buffer.alloc(0) };
    }, "darwin");

    await Effect.runPromise(store.set("github", "github-test-token"));

    expect(calls).toHaveLength(1);
    expect(calls[0]?.args).toEqual([
      "add-generic-password",
      "-U",
      "-s",
      "com.t3code.network-authorization.credentials",
      "-a",
      "github-access-token",
      "-l",
      "T3 Code GitHub access token",
      "-w",
    ]);
    expect(calls[0]?.args).not.toContain("github-test-token");
    expect(calls[0]?.stdin?.toString("utf8")).toBe("github-test-token\ngithub-test-token\n");
  });

  it("reads Keychain state and strips only the security tool's trailing newline", async () => {
    const store = NetworkCredentialStoreForTesting.make(async (args) => {
      if (args.includes("-w")) {
        return { exitCode: 0, stdout: Buffer.from("github-test-token\n") };
      }
      return { exitCode: 0, stdout: Buffer.alloc(0) };
    }, "darwin");

    await expect(Effect.runPromise(store.contains("github"))).resolves.toBe(true);
    const secret = await Effect.runPromise(store.get("github"));
    expect(secret?.toString("utf8")).toBe("github-test-token");
    secret?.fill(0);
  });

  it("treats a missing item as unconfigured and rejects unsafe token text", async () => {
    const store = NetworkCredentialStoreForTesting.make(
      async () => ({ exitCode: 44, stdout: Buffer.alloc(0) }),
      "darwin",
    );

    await expect(Effect.runPromise(store.contains("github"))).resolves.toBe(false);
    await expect(Effect.runPromise(store.get("github"))).resolves.toBeNull();
    await expect(
      Effect.runPromise(store.set("github", "line-one\nline-two")),
    ).rejects.toBeInstanceOf(NetworkCredentialStoreError);
  });
});
