import { useMemo } from "react";
import { Clock3Icon, ShieldCheckIcon, Trash2Icon } from "lucide-react";

import { useNetworkAuthorizationSnapshot } from "../../networkAuthorizationState";
import { networkAuthorizationEnvironment } from "../../state/networkAuthorization";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";

function EmptyState({ children }: { readonly children: string }) {
  return (
    <div className="rounded-lg border border-dashed border-border/70 px-4 py-8 text-center text-sm text-muted-foreground">
      {children}
    </div>
  );
}

export function NetworkAccessSettings() {
  const environmentId = usePrimaryEnvironmentId();
  const { snapshot, error, isPending } = useNetworkAuthorizationSnapshot();
  const respond = useAtomCommand(
    networkAuthorizationEnvironment.respond,
    "network authorization response",
  );
  const reset = useAtomCommand(
    networkAuthorizationEnvironment.reset,
    "network authorization reset",
  );
  const pending = snapshot?.pending ?? [];
  const saved = snapshot?.saved ?? [];
  const history = snapshot?.history ?? [];
  const socketLabel = useMemo(
    () => snapshot?.socketPath.replace(/^\/Users\/[^/]+/, "~") ?? "Starting…",
    [snapshot?.socketPath],
  );

  const decide = (decisionKey: string, decision: "allow_once" | "always_allow" | "deny") => {
    if (environmentId === null) return;
    void respond({ environmentId, input: { decisionKey, decision } });
  };

  const clear = (scope: "saved" | "history" | "all") => {
    if (environmentId === null) return;
    void reset({ environmentId, input: { scope } });
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-4xl space-y-8 px-6 py-8">
        <header>
          <div className="flex items-center gap-2">
            <ShieldCheckIcon className="size-5 text-muted-foreground" />
            <h1 className="text-xl font-semibold">Network Access</h1>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            Review network requests delegated by the local ACL proxy.
          </p>
          <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
            <span
              className={
                snapshot?.listening
                  ? "size-2 rounded-full bg-success"
                  : "size-2 rounded-full bg-warning"
              }
            />
            <span>{snapshot?.listening ? "Listening" : "Not listening"}</span>
            <code className="rounded bg-muted px-1.5 py-0.5">{socketLabel}</code>
          </div>
        </header>

        {error ? (
          <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
            {error}
          </div>
        ) : null}

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Pending requests</h2>
            <span className="text-xs text-muted-foreground">{pending.length} waiting</span>
          </div>
          {pending.length === 0 ? (
            <EmptyState>{isPending ? "Loading requests…" : "No requests are waiting."}</EmptyState>
          ) : (
            pending.map((request) => (
              <div
                className="rounded-xl border border-border/70 bg-card p-4 shadow-xs"
                key={request.decisionKey}
              >
                <div className="min-w-0">
                  <div className="font-medium">{request.origin}</div>
                  <div className="mt-1 break-all text-xs text-muted-foreground">
                    {request.method} {request.url}
                  </div>
                  <div className="mt-2 text-[11px] text-muted-foreground">
                    Rule {request.ruleId}
                    {request.requestCount > 1 ? ` · ${request.requestCount} requests` : ""}
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => decide(request.decisionKey, "deny")}
                  >
                    Deny
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => decide(request.decisionKey, "always_allow")}
                  >
                    Always allow
                  </Button>
                  <Button size="sm" onClick={() => decide(request.decisionKey, "allow_once")}>
                    Allow once
                  </Button>
                </div>
              </div>
            ))
          )}
        </section>

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Saved approvals</h2>
            <Button
              disabled={saved.length === 0}
              size="sm"
              variant="ghost"
              onClick={() => clear("saved")}
            >
              <Trash2Icon className="size-3.5" />
              Clear
            </Button>
          </div>
          {saved.length === 0 ? (
            <EmptyState>No hosts are always allowed.</EmptyState>
          ) : (
            <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/70">
              {saved.map((approval) => (
                <div
                  className="flex items-center justify-between gap-4 px-4 py-3"
                  key={approval.decisionKey}
                >
                  <div>
                    <div className="text-sm font-medium">{approval.origin}</div>
                    <div className="text-xs text-muted-foreground">{approval.ruleId}</div>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {new Date(approval.createdAt).toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Clock3Icon className="size-4 text-muted-foreground" />
              History
            </h2>
            <Button
              disabled={history.length === 0}
              size="sm"
              variant="ghost"
              onClick={() => clear("history")}
            >
              <Trash2Icon className="size-3.5" />
              Clear
            </Button>
          </div>
          {history.length === 0 ? (
            <EmptyState>No network decisions have been recorded.</EmptyState>
          ) : (
            <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/70">
              {history.map((entry) => (
                <div className="flex items-center gap-3 px-4 py-3" key={entry.id}>
                  <span
                    className={
                      entry.decision === "allow"
                        ? "rounded-full bg-success/10 px-2 py-0.5 text-[11px] font-medium text-success"
                        : "rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] font-medium text-destructive"
                    }
                  >
                    {entry.decision}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm">{entry.origin}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {entry.method} {entry.url}
                    </div>
                  </div>
                  <div className="text-right text-[11px] text-muted-foreground">
                    <div>{entry.scope}</div>
                    <div>{new Date(entry.decidedAt).toLocaleTimeString()}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
