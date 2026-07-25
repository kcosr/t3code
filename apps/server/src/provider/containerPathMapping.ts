function withoutTrailingSlash(value: string): string {
  return value.length > 1 ? value.replace(/\/+$/, "") : value;
}

function translateDescendant(path: string, sourceRoot: string, destinationRoot: string) {
  if (path === sourceRoot) return destinationRoot;
  if (!path.startsWith(`${sourceRoot}/`)) return null;
  return `${destinationRoot}/${path.slice(sourceRoot.length + 1)}`;
}

function inferGuestHome(input: {
  readonly hostHome: string | undefined;
  readonly hostRoot: string;
  readonly guestRoot: string;
}): string | undefined {
  if (!input.hostHome) return undefined;
  const hostHome = withoutTrailingSlash(input.hostHome);
  if (!input.hostRoot.startsWith(`${hostHome}/`)) return undefined;

  const relativeRoot = input.hostRoot.slice(hostHome.length + 1);
  const guestSuffix = `/${relativeRoot}`;
  if (!input.guestRoot.endsWith(guestSuffix)) return undefined;
  return input.guestRoot.slice(0, -guestSuffix.length) || "/";
}

/**
 * Translate the host workspace cwd to the path seen by an agent that is
 * launched through `apple-container-agent-wrapper.sh`.
 *
 * The wrapper can translate its process cwd, but protocols such as Codex
 * app-server send cwd a second time after launch. This function keeps that
 * protocol-level cwd aligned with the container process.
 */
export function mapCwdForAppleContainer(
  cwd: string,
  environment: NodeJS.ProcessEnv | undefined,
): string {
  const hostRootValue = environment?.T3_APPLE_CONTAINER_HOST_ROOT;
  const guestRootValue = environment?.T3_APPLE_CONTAINER_GUEST_ROOT;
  if (!hostRootValue || !guestRootValue) return cwd;

  const hostRoot = withoutTrailingSlash(hostRootValue);
  const guestRoot = withoutTrailingSlash(guestRootValue);
  const translated = translateDescendant(cwd, hostRoot, guestRoot);
  if (translated !== null) return translated;

  const hostHome =
    environment?.T3_APPLE_CONTAINER_HOST_HOME ?? environment?.HOME ?? process.env.HOME;
  const guestHomeValue =
    environment?.T3_APPLE_CONTAINER_HOME ??
    inferGuestHome({
      hostHome,
      hostRoot,
      guestRoot,
    });

  // This mirrors the wrapper's fallback for a host cwd that is not mounted in
  // the container (including T3's own checkout during provider probes).
  return guestHomeValue ? withoutTrailingSlash(guestHomeValue) : cwd;
}
