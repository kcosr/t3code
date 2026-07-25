// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalDateInEffect:off globalTimersInEffect:off runEffectInsideEffect:off unnecessaryFailYieldableError:off instanceOfSchema:off - This service adapts Node's Unix socket API to the ACL proxy wire protocol.
import * as Crypto from "node:crypto";
import * as Fs from "node:fs/promises";
import * as Net from "node:net";
import * as Path from "node:path";

import {
  NetworkAuthorizationError,
  type NetworkAuthorizationCredentialId,
  type NetworkAuthorizationHistoryEntry,
  type NetworkAuthorizationRemoveCredentialInput,
  type NetworkAuthorizationRemoveSavedApprovalInput,
  type NetworkAuthorizationRespondInput,
  type NetworkAuthorizationSavedApproval,
  type NetworkAuthorizationSetCredentialInput,
  type NetworkAuthorizationSnapshot,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/unstable/sql/SqlClient";

import * as ServerConfig from "../config.ts";
import * as NetworkCredentialStore from "./NetworkCredentialStore.ts";

const REQUEST_MAGIC = Buffer.from("AWAP");
const PROTOCOL_VERSION = 1;
const REQUEST_TYPE = 1;
const RESPONSE_TYPE = 2;
const HEADER_LENGTH = 10;
const MAX_REQUEST_BYTES = 262_144;
// Complete before the installed ACL proxy's 60-second provider timeout so a
// stale request cannot remain in the T3 approval queue after the proxy closes.
const RESPONSE_TIMEOUT_MS = 50_000;
const ALLOW_ONCE_LEASE_MS = 30_000;
const GENERAL_APPROVAL_RULE_ID = "authorize-workstation-request";
const GITHUB_RULE_ID = "authorize-github-with-credentials";
const GITHUB_OUTPUT_NAME = "github_token";
const GITHUB_ORIGINS = new Set(["https://github.com:443", "https://api.github.com:443"]);

interface WireRequest {
  readonly id: string;
  readonly type: "request";
  readonly requestId: string;
  readonly ruleId: string;
  readonly invocation: "decision_only" | "effects_allowed";
  readonly url: string;
  readonly method: string;
}

interface PendingWaiter {
  readonly socket: Net.Socket;
  readonly request: WireRequest;
}

interface PendingGroup {
  readonly decisionKey: string;
  readonly ruleId: string;
  readonly origin: string;
  readonly credentialId: NetworkAuthorizationCredentialId | null;
  readonly firstSeenAt: string;
  readonly waiters: Array<PendingWaiter>;
  readonly timeout: NodeJS.Timeout;
}

interface AllowOnceLease {
  readonly expiresAt: number;
  remaining: number;
}

export interface NetworkAuthorizationShape {
  readonly snapshot: Effect.Effect<NetworkAuthorizationSnapshot, NetworkAuthorizationError>;
  readonly respond: (
    input: NetworkAuthorizationRespondInput,
  ) => Effect.Effect<NetworkAuthorizationSnapshot, NetworkAuthorizationError>;
  readonly reset: (
    scope: "saved" | "history" | "all",
  ) => Effect.Effect<NetworkAuthorizationSnapshot, NetworkAuthorizationError>;
  readonly removeSavedApproval: (
    input: NetworkAuthorizationRemoveSavedApprovalInput,
  ) => Effect.Effect<NetworkAuthorizationSnapshot, NetworkAuthorizationError>;
  readonly setCredential: (
    input: NetworkAuthorizationSetCredentialInput,
  ) => Effect.Effect<NetworkAuthorizationSnapshot, NetworkAuthorizationError>;
  readonly removeCredential: (
    input: NetworkAuthorizationRemoveCredentialInput,
  ) => Effect.Effect<NetworkAuthorizationSnapshot, NetworkAuthorizationError>;
  readonly events: Stream.Stream<NetworkAuthorizationSnapshot, NetworkAuthorizationError>;
}

export class NetworkAuthorization extends Context.Service<
  NetworkAuthorization,
  NetworkAuthorizationShape
>()("t3/networkAuthorization/NetworkAuthorization") {}

const disabledSnapshot: NetworkAuthorizationSnapshot = {
  version: 2,
  listening: false,
  socketPath: "",
  credentials: [
    {
      id: "github",
      displayName: "GitHub",
      detail: "github.com and api.github.com",
      configured: false,
    },
  ],
  pending: [],
  saved: [],
  history: [],
};

export const layerDisabled = Layer.succeed(
  NetworkAuthorization,
  NetworkAuthorization.of({
    snapshot: Effect.succeed(disabledSnapshot),
    respond: () => Effect.succeed(disabledSnapshot),
    reset: () => Effect.succeed(disabledSnapshot),
    removeSavedApproval: () => Effect.succeed(disabledSnapshot),
    setCredential: () => Effect.succeed(disabledSnapshot),
    removeCredential: () => Effect.succeed(disabledSnapshot),
    events: Stream.make(disabledSnapshot),
  }),
);

function authorizationError(message: string): NetworkAuthorizationError {
  return new NetworkAuthorizationError({ message });
}

function parseRequest(frame: Buffer): WireRequest {
  if (frame.length < HEADER_LENGTH || !frame.subarray(0, 4).equals(REQUEST_MAGIC)) {
    throw new Error("Invalid authorization frame header.");
  }
  if (frame[4] !== PROTOCOL_VERSION || frame[5] !== REQUEST_TYPE) {
    throw new Error("Unsupported authorization protocol version or message type.");
  }
  const bodyLength = frame.readUInt32BE(6);
  if (bodyLength > MAX_REQUEST_BYTES || frame.length !== HEADER_LENGTH + bodyLength) {
    throw new Error("Invalid authorization frame length.");
  }
  const value = JSON.parse(frame.subarray(HEADER_LENGTH).toString("utf8")) as Record<
    string,
    unknown
  >;
  if (
    typeof value.id !== "string" ||
    value.type !== "request" ||
    typeof value.requestId !== "string" ||
    typeof value.ruleId !== "string" ||
    (value.invocation !== "decision_only" && value.invocation !== "effects_allowed") ||
    typeof value.url !== "string" ||
    typeof value.method !== "string"
  ) {
    throw new Error("Invalid authorization request body.");
  }
  const parsedUrl = new URL(value.url);
  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    throw new Error("Authorization URL must use HTTP or HTTPS.");
  }
  return {
    id: value.id,
    type: "request",
    requestId: value.requestId,
    ruleId: value.ruleId,
    invocation: value.invocation,
    url: value.url,
    method: value.method,
  };
}

function requestOrigin(request: WireRequest): string {
  const url = new URL(request.url);
  const port = url.port || (url.protocol === "https:" ? "443" : "80");
  return `${url.protocol}//${url.hostname}:${port}`;
}

function requestCredential(
  request: WireRequest,
  origin: string,
): NetworkAuthorizationCredentialId | null | undefined {
  if (request.ruleId === GENERAL_APPROVAL_RULE_ID) {
    return null;
  }
  if (request.ruleId === GITHUB_RULE_ID && GITHUB_ORIGINS.has(origin)) {
    return NetworkCredentialStore.GITHUB_CREDENTIAL_ID;
  }
  return undefined;
}

function responseFrame(
  requestId: string,
  decision: "allow" | "deny" | "pass",
  output?: { readonly name: string; readonly secret: Buffer },
): Buffer {
  const response: {
    id: string;
    type: "response";
    decision: "allow" | "deny" | "pass";
    values?: Record<string, string>;
  } = {
    id: requestId,
    type: "response",
    decision,
  };
  if (decision === "allow" && output !== undefined) {
    response.values = {
      [output.name]: output.secret.toString("utf8"),
    };
  }
  const body = Buffer.from(JSON.stringify(response), "utf8");
  const header = Buffer.alloc(HEADER_LENGTH);
  REQUEST_MAGIC.copy(header, 0);
  header[4] = PROTOCOL_VERSION;
  header[5] = RESPONSE_TYPE;
  header.writeUInt32BE(body.length, 6);
  return Buffer.concat([header, body]);
}

function sendDecision(
  waiter: PendingWaiter,
  decision: "allow" | "deny" | "pass",
  output?: { readonly name: string; readonly secret: Buffer },
): void {
  if (!waiter.socket.destroyed) {
    const frame = responseFrame(waiter.request.id, decision, output);
    waiter.socket.end(frame, () => frame.fill(0));
  }
}

export const layer = Layer.effect(
  NetworkAuthorization,
  Effect.gen(function* () {
    const config = yield* ServerConfig.ServerConfig;
    const sql = yield* SqlClient.SqlClient;
    const credentialStore = yield* NetworkCredentialStore.NetworkCredentialStore;
    const updates = yield* PubSub.sliding<NetworkAuthorizationSnapshot>(16);
    const pending = new Map<string, PendingGroup>();
    const leases = new Map<string, AllowOnceLease>();
    let listening = false;
    let githubCredentialConfigured = yield* credentialStore.contains(
      NetworkCredentialStore.GITHUB_CREDENTIAL_ID,
    );

    const readSaved = Effect.fn("networkAuthorization.readSaved")(function* () {
      const rows = yield* sql<{
        decision_key: string;
        rule_id: string;
        origin: string;
        created_at: string;
      }>`SELECT decision_key, rule_id, origin, created_at
          FROM network_authorization_saved
          ORDER BY created_at DESC`;
      return rows.map(
        (row): NetworkAuthorizationSavedApproval => ({
          decisionKey: row.decision_key,
          ruleId: row.rule_id,
          origin: row.origin,
          createdAt: row.created_at,
        }),
      );
    });

    const readHistory = Effect.fn("networkAuthorization.readHistory")(function* () {
      const rows = yield* sql<{
        id: string;
        rule_id: string;
        origin: string;
        url: string;
        method: string;
        decision: "allow" | "deny";
        scope: "once" | "saved" | "automatic";
        decided_at: string;
      }>`SELECT id, rule_id, origin, url, method, decision, scope, decided_at
          FROM network_authorization_history
          ORDER BY decided_at DESC
          LIMIT 200`;
      return rows.map(
        (row): NetworkAuthorizationHistoryEntry => ({
          id: row.id,
          ruleId: row.rule_id,
          origin: row.origin,
          url: row.url,
          method: row.method,
          decision: row.decision,
          scope: row.scope,
          decidedAt: row.decided_at,
        }),
      );
    });

    const makeSnapshot = Effect.fn("networkAuthorization.snapshot")(function* () {
      const [saved, history] = yield* Effect.all([readSaved(), readHistory()]);
      return {
        version: 2 as const,
        listening,
        socketPath: config.networkAuthorizationSocketPath,
        credentials: [
          {
            id: "github" as const,
            displayName: "GitHub",
            detail: "github.com and api.github.com",
            configured: githubCredentialConfigured,
          },
        ],
        pending: Array.from(pending.values()).map((group) => {
          const request = group.waiters[0]!.request;
          return {
            decisionKey: group.decisionKey,
            ruleId: group.ruleId,
            origin: group.origin,
            url: request.url,
            method: request.method,
            invocation: request.invocation,
            credentialId: group.credentialId,
            requestCount: group.waiters.length,
            firstSeenAt: group.firstSeenAt,
          };
        }),
        saved,
        history,
      } satisfies NetworkAuthorizationSnapshot;
    });

    const snapshot = makeSnapshot().pipe(
      Effect.mapError((cause) =>
        authorizationError(`Could not read network authorization state: ${cause.message}`),
      ),
    );

    const publish = makeSnapshot().pipe(
      Effect.flatMap((value) => PubSub.publish(updates, value)),
      Effect.asVoid,
    );

    const recordHistory = (
      waiter: PendingWaiter,
      origin: string,
      decision: "allow" | "deny",
      scope: "once" | "saved" | "automatic",
    ) => {
      const id = Crypto.randomUUID();
      const decidedAt = new Date().toISOString();
      return sql`
        INSERT INTO network_authorization_history
          (id, rule_id, origin, url, method, decision, scope, decided_at)
        VALUES
          (${id}, ${waiter.request.ruleId}, ${origin}, ${waiter.request.url},
           ${waiter.request.method}, ${decision}, ${scope}, ${decidedAt})
      `;
    };

    const sendResolution = Effect.fn("networkAuthorization.sendResolution")(function* (
      waiter: PendingWaiter,
      credentialId: NetworkAuthorizationCredentialId | null,
      decision: "allow" | "deny",
    ) {
      if (
        decision !== "allow" ||
        waiter.request.invocation !== "effects_allowed" ||
        credentialId === null
      ) {
        sendDecision(waiter, decision);
        return decision;
      }

      const secret = yield* credentialStore.get(credentialId);
      if (secret === null || secret.length === 0) {
        secret?.fill(0);
        sendDecision(waiter, "deny");
        return "deny" as const;
      }
      try {
        sendDecision(waiter, "allow", {
          name: GITHUB_OUTPUT_NAME,
          secret,
        });
        return "allow" as const;
      } finally {
        secret.fill(0);
      }
    });

    const finishGroup = Effect.fn("networkAuthorization.finishGroup")(function* (
      group: PendingGroup,
      decision: "allow" | "deny",
      scope: "once" | "saved",
    ) {
      clearTimeout(group.timeout);
      pending.delete(group.decisionKey);
      if (decision === "allow" && scope === "once") {
        const decisionOnlyCount = group.waiters.filter(
          (waiter) => waiter.request.invocation === "decision_only",
        ).length;
        if (decisionOnlyCount > 0) {
          leases.set(group.decisionKey, {
            expiresAt: Date.now() + ALLOW_ONCE_LEASE_MS,
            remaining: decisionOnlyCount,
          });
        }
      }
      yield* Effect.all(
        group.waiters.map((waiter) =>
          sendResolution(waiter, group.credentialId, decision).pipe(
            Effect.flatMap((actualDecision) =>
              recordHistory(waiter, group.origin, actualDecision, scope),
            ),
          ),
        ),
        { concurrency: "unbounded" },
      );
      yield* publish;
    });

    const denyTimedOutGroup = (decisionKey: string): void => {
      const group = pending.get(decisionKey);
      if (group === undefined) {
        return;
      }
      void Effect.runPromise(
        finishGroup(group, "deny", "once").pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning("Failed to deny timed-out network authorization request", { cause }),
          ),
        ),
      );
    };

    const handleRequest = Effect.fn("networkAuthorization.handleRequest")(function* (
      waiter: PendingWaiter,
    ) {
      const origin = requestOrigin(waiter.request);
      const credentialId = requestCredential(waiter.request, origin);
      if (credentialId === undefined) {
        sendDecision(waiter, "deny");
        yield* recordHistory(waiter, origin, "deny", "automatic");
        yield* publish;
        return;
      }
      const decisionKey = `${waiter.request.ruleId}|${origin}`;
      const savedRows = yield* sql<{ decision_key: string }>`
        SELECT decision_key FROM network_authorization_saved WHERE decision_key = ${decisionKey}
      `;
      if (savedRows.length > 0) {
        const actualDecision = yield* sendResolution(waiter, credentialId, "allow");
        yield* recordHistory(waiter, origin, actualDecision, "saved");
        yield* publish;
        return;
      }

      const lease = leases.get(decisionKey);
      if (
        waiter.request.invocation === "effects_allowed" &&
        lease !== undefined &&
        lease.expiresAt > Date.now() &&
        lease.remaining > 0
      ) {
        lease.remaining -= 1;
        if (lease.remaining === 0) {
          leases.delete(decisionKey);
        }
        const actualDecision = yield* sendResolution(waiter, credentialId, "allow");
        yield* recordHistory(waiter, origin, actualDecision, "automatic");
        yield* publish;
        return;
      }
      if (lease !== undefined && lease.expiresAt <= Date.now()) {
        leases.delete(decisionKey);
      }

      const existing = pending.get(decisionKey);
      if (existing !== undefined) {
        existing.waiters.push(waiter);
      } else {
        pending.set(decisionKey, {
          decisionKey,
          ruleId: waiter.request.ruleId,
          origin,
          credentialId,
          firstSeenAt: new Date().toISOString(),
          waiters: [waiter],
          timeout: setTimeout(() => denyTimedOutGroup(decisionKey), RESPONSE_TIMEOUT_MS),
        });
      }
      yield* publish;
    });

    const server = Net.createServer({ allowHalfOpen: true }, (socket) => {
      const chunks: Array<Buffer> = [];
      let total = 0;
      socket.on("data", (chunk: Buffer) => {
        total += chunk.length;
        if (total > MAX_REQUEST_BYTES + HEADER_LENGTH) {
          socket.destroy();
          return;
        }
        chunks.push(chunk);
      });
      socket.on("end", () => {
        try {
          const request = parseRequest(Buffer.concat(chunks));
          void Effect.runPromise(
            handleRequest({ socket, request }).pipe(
              Effect.catchCause((cause) =>
                Effect.sync(() => {
                  Effect.runFork(
                    Effect.logWarning("Network authorization request failed", { cause }),
                  );
                  sendDecision({ socket, request }, "deny");
                }),
              ),
            ),
          );
        } catch {
          socket.destroy();
        }
      });
      socket.on("error", () => undefined);
    });

    yield* Effect.acquireRelease(
      Effect.tryPromise({
        try: async () => {
          await Fs.mkdir(Path.dirname(config.networkAuthorizationSocketPath), {
            recursive: true,
            mode: 0o700,
          });
          await Fs.unlink(config.networkAuthorizationSocketPath).catch(
            (cause: NodeJS.ErrnoException) => {
              if (cause.code !== "ENOENT") {
                throw cause;
              }
            },
          );
          await new Promise<void>((resolve, reject) => {
            server.once("error", reject);
            server.listen(config.networkAuthorizationSocketPath, () => {
              server.off("error", reject);
              resolve();
            });
          });
          await Fs.chmod(config.networkAuthorizationSocketPath, 0o600);
          listening = true;
          await Effect.runPromise(publish);
        },
        catch: (cause) =>
          authorizationError(`Could not start network authorization socket: ${String(cause)}`),
      }),
      () =>
        Effect.promise(async () => {
          listening = false;
          for (const group of pending.values()) {
            clearTimeout(group.timeout);
            for (const waiter of group.waiters) {
              sendDecision(waiter, "deny");
            }
          }
          pending.clear();
          if (server.listening) {
            await new Promise<void>((resolve) => server.close(() => resolve()));
          }
          await Fs.unlink(config.networkAuthorizationSocketPath).catch(() => undefined);
        }),
    );

    const respond: NetworkAuthorizationShape["respond"] = (input) =>
      Effect.gen(function* () {
        const group = pending.get(input.decisionKey);
        if (group === undefined) {
          return yield* Effect.fail(
            authorizationError("That network authorization request is no longer pending."),
          );
        }
        if (
          input.decision !== "deny" &&
          group.credentialId === NetworkCredentialStore.GITHUB_CREDENTIAL_ID &&
          !githubCredentialConfigured
        ) {
          return yield* Effect.fail(
            authorizationError("Configure the GitHub credential before allowing this request."),
          );
        }
        if (input.decision === "always_allow") {
          const createdAt = new Date().toISOString();
          yield* sql`
            INSERT INTO network_authorization_saved
              (decision_key, rule_id, origin, created_at)
            VALUES
              (${group.decisionKey}, ${group.ruleId}, ${group.origin}, ${createdAt})
            ON CONFLICT(decision_key) DO UPDATE SET
              rule_id = excluded.rule_id,
              origin = excluded.origin,
              created_at = excluded.created_at
          `;
          yield* finishGroup(group, "allow", "saved");
        } else {
          yield* finishGroup(group, input.decision === "allow_once" ? "allow" : "deny", "once");
        }
        return yield* makeSnapshot();
      }).pipe(
        Effect.mapError((cause) =>
          cause instanceof NetworkAuthorizationError
            ? cause
            : authorizationError(`Could not respond to request: ${cause.message}`),
        ),
      );

    const reset: NetworkAuthorizationShape["reset"] = (scope) =>
      Effect.gen(function* () {
        if (scope === "saved" || scope === "all") {
          yield* sql`DELETE FROM network_authorization_saved`;
          leases.clear();
        }
        if (scope === "history" || scope === "all") {
          yield* sql`DELETE FROM network_authorization_history`;
        }
        yield* publish;
        return yield* makeSnapshot();
      }).pipe(
        Effect.mapError((cause) =>
          authorizationError(`Could not reset network authorization state: ${cause.message}`),
        ),
      );

    const removeSavedApproval: NetworkAuthorizationShape["removeSavedApproval"] = (input) =>
      Effect.gen(function* () {
        yield* sql`
          DELETE FROM network_authorization_saved
          WHERE decision_key = ${input.decisionKey}
        `;
        leases.delete(input.decisionKey);
        yield* publish;
        return yield* makeSnapshot();
      }).pipe(
        Effect.mapError((cause) =>
          authorizationError(`Could not remove the saved approval: ${cause.message}`),
        ),
      );

    const setCredential: NetworkAuthorizationShape["setCredential"] = (input) =>
      Effect.gen(function* () {
        yield* credentialStore.set(input.credentialId, input.secret);
        githubCredentialConfigured = true;
        yield* publish;
        return yield* makeSnapshot();
      }).pipe(
        Effect.mapError((cause) =>
          authorizationError(`Could not save the GitHub credential: ${cause.message}`),
        ),
      );

    const removeCredential: NetworkAuthorizationShape["removeCredential"] = (input) =>
      Effect.gen(function* () {
        yield* credentialStore.remove(input.credentialId);
        githubCredentialConfigured = false;
        yield* publish;
        return yield* makeSnapshot();
      }).pipe(
        Effect.mapError((cause) =>
          authorizationError(`Could not remove the GitHub credential: ${cause.message}`),
        ),
      );

    return NetworkAuthorization.of({
      snapshot,
      respond,
      reset,
      removeSavedApproval,
      setCredential,
      removeCredential,
      events: Stream.unwrap(
        makeSnapshot().pipe(
          Effect.map((initial) => Stream.concat(Stream.make(initial), Stream.fromPubSub(updates))),
          Effect.mapError((cause) =>
            authorizationError(`Could not subscribe to authorization state: ${cause.message}`),
          ),
        ),
      ),
    });
  }),
).pipe(Layer.provide(NetworkCredentialStore.layer));

export const NetworkAuthorizationProtocolForTesting = {
  parseRequest,
  requestOrigin,
  requestCredential,
  responseFrame,
};
