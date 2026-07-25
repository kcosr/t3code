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
T3_APPLE_CONTAINER_HOME=/home/kcassidy
T3_APPLE_CONTAINER_SHELL=/bin/bash
```

For Claude, use the same wrapper and set
`T3_APPLE_CONTAINER_BINARY=claude`.

The wrapper uses `container exec -i` without a TTY so provider JSON protocols
remain on clean standard input and output. Project paths under the host root
are translated to the mounted guest root. Version and status probes that run
outside the shared root use the container user's home directory. T3 also
translates the cwd sent in Codex's post-launch `thread/start` request; without
that second translation Codex would change back to a macOS `/Users/...` path
after the wrapper had correctly started it under `/home/...`. The wrapper
explicitly sets the Linux `HOME`, `PATH`, and `SHELL` rather than inheriting
their macOS values. Codex text-generation helpers also place their temporary
schema, output, and copied attachment files in the shared mount so the host
server and container process can access the same bytes.

## ACL authorization provider

The desktop server listens at:

```text
~/.t3/userdata/run/aw-authorization.sock
```

Development builds use:

```text
~/.t3/dev/run/aw-authorization.sock
```

Configure both the general approval provider and a GitHub credential provider
with the applicable absolute socket path. The GitHub provider must declare:

```toml
[authorization.providers.github_credentials.outputs.github_token]
kind = "basic"
username = "x-access-token"
transport_security = "tls_required"
required = true
```

Route `https://github.com/**` and `https://api.github.com/**` through a
delegated rule named `authorize-github-with-credentials` using that provider.

T3 displays
requests as persistent in-app notifications and under **Settings → Network
Access**. The page includes pending requests, saved host approvals, history,
reset controls, and GitHub credential management.

The GitHub credential is stored as a generic password in the macOS login
Keychain under service `com.t3code.network-authorization.credentials`. It is
never written to T3's database or settings files. The broker releases it only
as output `github_token` for an approved `authorize-github-with-credentials`
request whose normalized origin is `https://github.com:443` or
`https://api.github.com:443`. The ACL proxy declares that output as Basic
authentication with username `x-access-token`.

All other configured workstation rules return only `allow` or `deny`.
