#!/bin/sh
set -eu

container_cli=${T3_APPLE_CONTAINER_CLI:-/usr/local/bin/container}
container_name=${T3_APPLE_CONTAINER_NAME:-aw-ubuntu}
container_user=${T3_APPLE_CONTAINER_USER:-kcassidy}
container_binary=${T3_APPLE_CONTAINER_BINARY:?T3_APPLE_CONTAINER_BINARY must name the agent binary}
host_root=${T3_APPLE_CONTAINER_HOST_ROOT:-/Users/kcassidy/aw-shared}
guest_root=${T3_APPLE_CONTAINER_GUEST_ROOT:-/home/kcassidy/aw-shared}
container_home=${T3_APPLE_CONTAINER_HOME:-/home/kcassidy}
container_timezone=${T3_APPLE_CONTAINER_TZ:-America/Chicago}
container_path=${T3_APPLE_CONTAINER_PATH:-/home/kcassidy/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin}
container_shell=${T3_APPLE_CONTAINER_SHELL:-/bin/bash}

case "$PWD" in
  "$host_root")
    guest_cwd=$guest_root
    ;;
  "$host_root"/*)
    guest_cwd=$guest_root/${PWD#"$host_root"/}
    ;;
  *)
    # Status/version probes run from T3's own host checkout, which is not
    # mounted in the agent container. They do not need the project directory.
    guest_cwd=$container_home
    ;;
esac

exec "$container_cli" exec -i \
  --user "$container_user" \
  --env "HOME=$container_home" \
  --env "TZ=$container_timezone" \
  --env "PATH=$container_path" \
  --env "SHELL=$container_shell" \
  --workdir "$guest_cwd" \
  "$container_name" \
  /bin/sh -c 'exec "$@"' t3-container-agent "$container_binary" "$@"
