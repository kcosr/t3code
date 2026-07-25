import { useEffect, useRef } from "react";

import { useNetworkAuthorizationSnapshot } from "../networkAuthorizationState";
import { networkAuthorizationEnvironment } from "../state/networkAuthorization";
import { usePrimaryEnvironmentId } from "../state/environments";
import { useAtomCommand } from "../state/use-atom-command";
import { toastManager } from "./ui/toast";

export function NetworkAuthorizationCoordinator() {
  const environmentId = usePrimaryEnvironmentId();
  const { snapshot } = useNetworkAuthorizationSnapshot();
  const respond = useAtomCommand(networkAuthorizationEnvironment.respond, {
    reportFailure: true,
  });
  const shownKeyRef = useRef<string | null>(null);
  const toastIdRef = useRef<ReturnType<typeof toastManager.add> | null>(null);
  const request = snapshot?.pending[0] ?? null;

  useEffect(() => {
    if (request === null || environmentId === null) {
      if (toastIdRef.current !== null) {
        toastManager.close(toastIdRef.current);
        toastIdRef.current = null;
      }
      shownKeyRef.current = null;
      return;
    }
    if (shownKeyRef.current === request.decisionKey) {
      return;
    }
    if (toastIdRef.current !== null) {
      toastManager.close(toastIdRef.current);
    }

    const decide = (decision: "allow_once" | "always_allow" | "deny") => {
      void respond({
        environmentId,
        input: { decisionKey: request.decisionKey, decision },
      });
      if (toastIdRef.current !== null) {
        toastManager.close(toastIdRef.current);
        toastIdRef.current = null;
      }
    };

    shownKeyRef.current = request.decisionKey;
    toastIdRef.current = toastManager.add({
      actionProps: {
        children: "Allow once",
        onClick: () => decide("allow_once"),
      },
      title: "Network access requested",
      description: `${request.method} ${request.url}`,
      timeout: 0,
      type: "warning",
      data: {
        actionLayout: "stacked-end",
        actionVariant: "default",
        secondaryActionVariant: "outline",
        additionalActions: [
          {
            id: "deny",
            props: {
              children: "Deny",
              onClick: () => decide("deny"),
            },
          },
          {
            id: "always",
            props: {
              children: "Always allow",
              onClick: () => decide("always_allow"),
            },
          },
        ],
      },
    });
  }, [environmentId, request, respond]);

  useEffect(
    () => () => {
      if (toastIdRef.current !== null) {
        toastManager.close(toastIdRef.current);
      }
    },
    [],
  );

  return null;
}
