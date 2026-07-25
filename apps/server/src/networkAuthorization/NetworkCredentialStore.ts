// @effect-diagnostics nodeBuiltinImport:off processPlatform:off - macOS Keychain access is intentionally implemented through the platform security tool.
import { spawn } from "node:child_process";

import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

export const GITHUB_CREDENTIAL_ID = "github";
export type NetworkCredentialId = typeof GITHUB_CREDENTIAL_ID;

const KEYCHAIN_SERVICE = "com.t3code.network-authorization.credentials";
const KEYCHAIN_ACCOUNTS: Record<NetworkCredentialId, string> = {
  github: "github-access-token",
};
const SECURITY_PATH = "/usr/bin/security";
const MAX_SECRET_BYTES = 65_536;
const ITEM_NOT_FOUND_EXIT_CODE = 44;

export class NetworkCredentialStoreError extends Error {
  readonly _tag = "NetworkCredentialStoreError";
}

export interface NetworkCredentialStoreShape {
  readonly contains: (
    credentialId: NetworkCredentialId,
  ) => Effect.Effect<boolean, NetworkCredentialStoreError>;
  readonly get: (
    credentialId: NetworkCredentialId,
  ) => Effect.Effect<Buffer | null, NetworkCredentialStoreError>;
  readonly set: (
    credentialId: NetworkCredentialId,
    secret: string,
  ) => Effect.Effect<void, NetworkCredentialStoreError>;
  readonly remove: (
    credentialId: NetworkCredentialId,
  ) => Effect.Effect<void, NetworkCredentialStoreError>;
}

export class NetworkCredentialStore extends Context.Service<
  NetworkCredentialStore,
  NetworkCredentialStoreShape
>()("t3/networkAuthorization/NetworkCredentialStore") {}

interface SecurityResult {
  readonly exitCode: number;
  readonly stdout: Buffer;
}

type SecurityRunner = (args: ReadonlyArray<string>, stdin?: Buffer) => Promise<SecurityResult>;

function storeError(message: string): NetworkCredentialStoreError {
  return new NetworkCredentialStoreError(message);
}

function validateSecret(secret: string): Buffer {
  const bytes = Buffer.from(secret, "utf8");
  if (
    bytes.length === 0 ||
    bytes.length > MAX_SECRET_BYTES ||
    secret.includes("\0") ||
    secret.includes("\r") ||
    secret.includes("\n")
  ) {
    bytes.fill(0);
    throw storeError("The credential must be nonempty, single-line text no larger than 64 KiB.");
  }
  return bytes;
}

function runSecurity(args: ReadonlyArray<string>, stdin?: Buffer): Promise<SecurityResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(SECURITY_PATH, [...args], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    const stdoutChunks: Array<Buffer> = [];
    let stdoutBytes = 0;
    let settled = false;

    const fail = (cause: unknown) => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(cause);
    };

    child.once("error", (cause) => {
      fail(storeError(`Could not start macOS Keychain access: ${cause.message}`));
    });
    child.stdout.on("data", (chunk: Buffer) => {
      stdoutBytes += chunk.length;
      if (stdoutBytes > MAX_SECRET_BYTES + 1) {
        fail(storeError("The macOS Keychain returned an oversized credential."));
        return;
      }
      stdoutChunks.push(chunk);
    });
    // Drain diagnostics without retaining them. Prompt text and platform errors
    // are intentionally excluded from application logs.
    child.stderr.resume();
    child.stdin.on("error", () => undefined);
    child.once("close", (exitCode) => {
      if (settled) return;
      settled = true;
      resolve({
        exitCode: exitCode ?? 1,
        stdout: Buffer.concat(stdoutChunks),
      });
    });

    if (stdin === undefined) {
      child.stdin.end();
    } else {
      child.stdin.end(stdin);
    }
  });
}

function requireMacOS(platform: NodeJS.Platform): void {
  if (platform !== "darwin") {
    throw storeError("Network credentials require the macOS Keychain.");
  }
}

function accountArgs(credentialId: NetworkCredentialId): Array<string> {
  return ["-s", KEYCHAIN_SERVICE, "-a", KEYCHAIN_ACCOUNTS[credentialId]];
}

function makeWithSecurityRunner(
  runner: SecurityRunner,
  platform: NodeJS.Platform,
): NetworkCredentialStoreShape {
  return {
    contains: (credentialId) =>
      Effect.tryPromise({
        try: async () => {
          if (platform !== "darwin") return false;
          const result = await runner(["find-generic-password", ...accountArgs(credentialId)]);
          result.stdout.fill(0);
          if (result.exitCode === 0) return true;
          if (result.exitCode === ITEM_NOT_FOUND_EXIT_CODE) return false;
          throw storeError(`macOS Keychain lookup failed with status ${result.exitCode}.`);
        },
        catch: (cause) =>
          cause instanceof NetworkCredentialStoreError
            ? cause
            : storeError("Could not query the macOS Keychain."),
      }),
    get: (credentialId) =>
      Effect.tryPromise({
        try: async () => {
          if (platform !== "darwin") return null;
          const result = await runner([
            "find-generic-password",
            ...accountArgs(credentialId),
            "-w",
          ]);
          if (result.exitCode === ITEM_NOT_FOUND_EXIT_CODE) {
            result.stdout.fill(0);
            return null;
          }
          if (result.exitCode !== 0) {
            result.stdout.fill(0);
            throw storeError(`macOS Keychain read failed with status ${result.exitCode}.`);
          }
          if (result.stdout.at(-1) === 0x0a) {
            return result.stdout.subarray(0, -1);
          }
          return result.stdout;
        },
        catch: (cause) =>
          cause instanceof NetworkCredentialStoreError
            ? cause
            : storeError("Could not read the macOS Keychain."),
      }),
    set: (credentialId, secret) =>
      Effect.tryPromise({
        try: async () => {
          requireMacOS(platform);
          const secretBytes = validateSecret(secret);
          const promptInput = Buffer.concat([
            secretBytes,
            Buffer.from("\n"),
            secretBytes,
            Buffer.from("\n"),
          ]);
          secretBytes.fill(0);
          try {
            const result = await runner(
              [
                "add-generic-password",
                "-U",
                ...accountArgs(credentialId),
                "-l",
                "T3 Code GitHub access token",
                "-w",
              ],
              promptInput,
            );
            result.stdout.fill(0);
            if (result.exitCode !== 0) {
              throw storeError(`macOS Keychain write failed with status ${result.exitCode}.`);
            }
          } finally {
            promptInput.fill(0);
          }
        },
        catch: (cause) =>
          cause instanceof NetworkCredentialStoreError
            ? cause
            : storeError("Could not write the macOS Keychain."),
      }),
    remove: (credentialId) =>
      Effect.tryPromise({
        try: async () => {
          requireMacOS(platform);
          const result = await runner(["delete-generic-password", ...accountArgs(credentialId)]);
          result.stdout.fill(0);
          if (result.exitCode !== 0 && result.exitCode !== ITEM_NOT_FOUND_EXIT_CODE) {
            throw storeError(`macOS Keychain removal failed with status ${result.exitCode}.`);
          }
        },
        catch: (cause) =>
          cause instanceof NetworkCredentialStoreError
            ? cause
            : storeError("Could not remove the credential from the macOS Keychain."),
      }),
  };
}

export const make = (): NetworkCredentialStoreShape =>
  makeWithSecurityRunner(runSecurity, process.platform);

export const layer = Layer.succeed(NetworkCredentialStore, NetworkCredentialStore.of(make()));

export const NetworkCredentialStoreForTesting = {
  make: makeWithSecurityRunner,
};
