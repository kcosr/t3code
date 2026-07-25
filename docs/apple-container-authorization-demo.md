# Apple Container authorization demo

This branch can run T3 Code Desktop on macOS while Codex and Claude execute in
the existing `aw-ubuntu` Apple container. The desktop server also exposes an
ACL-proxy authorization provider socket and renders approval requests in T3.

## Agent provider configuration

Set the provider binary path to:

```text
/absolute/path/to/t3code/scripts/apple-container-agent-wrapper.sh
```

Add these provider environment variables:

```text
T3_APPLE_CONTAINER_BINARY=codex
T3_APPLE_CONTAINER_NAME=aw-ubuntu
T3_APPLE_CONTAINER_USER=kcassidy
T3_APPLE_CONTAINER_HOST_ROOT=/Users/kcassidy/aw-shared
T3_APPLE_CONTAINER_GUEST_ROOT=/home/kcassidy/aw-shared
```

For Claude, use the same wrapper and set
`T3_APPLE_CONTAINER_BINARY=claude`.

The wrapper uses `container exec -i` without a TTY so provider JSON protocols
remain on clean standard input and output. Project paths under the host root
are translated to the mounted guest root. Version and status probes that run
outside the shared root use the container user's home directory.

## ACL authorization provider

The desktop server listens at:

```text
~/.t3/userdata/run/aw-authorization.sock
```

Configure the ACL proxy authorization provider with that socket. T3 displays
requests as persistent in-app notifications and under **Settings → Network
Access**. The page includes pending requests, saved host approvals, history,
and reset controls.

The demo provider returns only `allow` or `deny`; it does not supply
credentials or Keychain values.
