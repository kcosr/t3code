import { createFileRoute } from "@tanstack/react-router";

import { NetworkAccessSettings } from "../components/settings/NetworkAccessSettings";

export const Route = createFileRoute("/settings/network-access")({
  component: NetworkAccessSettings,
});
