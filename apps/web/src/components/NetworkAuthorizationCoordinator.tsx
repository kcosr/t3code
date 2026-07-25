import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

import { useNetworkAuthorizationSnapshot } from "../networkAuthorizationState";
import { networkAuthorizationEnvironment } from "../state/networkAuthorization";
import { usePrimaryEnvironmentId } from "../state/environments";
import { useAtomCommand } from "../state/use-atom-command";
import { toastManager } from "./ui/toast";

export function NetworkAuthorizationCoordinator() {
  const navigate = useNavigate();
  const environmentId = usePrimaryEnvironmentId();
  const { snapshot } = useNetworkAuthorizationSnapshot();
  const respond = useAtomCommand(networkAuthorizationEnvironment.respond, {
    reportFailure: true,
  });
  const shownKeyRef = useRef<string | null>(null);
  const toastIdRef = useRef<ReturnType<typeof toastManager.add> | null>(null);
  const request = snapshot?.pending[0] ?? null;
  const requiredCredentialConfigured =
    request?.credentialId === null
      ? true
      : (snapshot?.credentials.some(
          (credential) => credential.id === request?.credentialId && credential.configured,
        ) ?? false);

  useEffect(() => {
    if (request === null || environmentId === null) {
      if (toastIdRef.current !== null) {
        toastManager.close(toastIdRef.current);
        toastIdRef.current = null;
      }
      shownKeyRef.current = null;
      return;
    }
    const promptKey = `${request.decisionKey}:${requiredCredentialConfigured ? "ready" : "missing-credential"}`;
    if (shownKeyRef.current === promptKey) {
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

    const openCredentials = () => {
      void navigate({ to: "/settings/network-access" });
      if (toastIdRef.current !== null) {
        toastManager.close(toastIdRef.current);
        toastIdRef.current = null;
      }
    };

    shownKeyRef.current = promptKey;
    toastIdRef.current = toastManager.add({
      actionProps: requiredCredentialConfigured
        ? {
            children: "Allow once",
            onClick: () => decide("allow_once"),
          }
        : {
            children: "Add credentials…",
            onClick: openCredentials,
          },
      title:
        request.credentialId === null
          ? "Network access requested"
          : "GitHub credential access requested",
      description: `${request.method} ${request.url}`,
      timeout: 0,
      type: "warning",
      data: {
        actionLayout: "stacked-end",
        actionVariant: "default",
        secondaryActionVariant: "outline",
        additionalActions: requiredCredentialConfigured
          ? [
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
            ]
          : [
              {
                id: "deny",
                props: {
                  children: "Deny",
                  onClick: () => decide("deny"),
                },
              },
            ],
      },
    });
  }, [environmentId, navigate, request, requiredCredentialConfigured, respond]);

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
