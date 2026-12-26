# syntax=docker/dockerfile:1.7
# What runs on a computer someone connects: this package, Node and a small Podman client. gVisor rides along, and the
# computer copies it out to run bots in. Built with packages/runtime as the context (scripts/image.sh).
ARG ALPINE=alpine:3.22@sha256:49340b346798875b5592e5d420241f2f9cfba5f47e62ebb1446a1b34734e898f

FROM --platform=$BUILDPLATFORM $ALPINE AS gvisor
ARG TARGETARCH
ARG GVISOR=20261109.0
ARG GVISOR_SHA512_amd64=0a0041fd862f4ea3042a9db8d41c742f48a01f909699adc2a0256e46d85e53f97b82b9fd154b3dce636f62b8d557677639f91c77d13f3f875ff9fa535275393c
ARG GVISOR_SHA512_arm64=a0b5d911512ef5fe70e833821e653a90c4d06c7027246ee49423f1d2fe2b2a509389a637797248958b90e49a069bb079ecde860efe1871b1d980ec0fe17e18ac
ARG AGENT_BROWSER=0.43.0
ARG AGENT_BROWSER_SHA512_amd64=5a9088d1c21a548563e2dadd76e0e65bdd21e750403f9361c7a9402cea878d484e39a7bf4e42cbe1b2bc8097e33dbfe73a9d85463b05d65efb7faad5c24a6cba
ARG AGENT_BROWSER_SHA512_arm64=fdd61e197d84d65599db9ab5219495b3a3da3e6af41a684753ccff2ed0a1d1a9c7378343e748b97ce3dbcac441684f22402058ef887ed51da478f7c4a83ed7e1
RUN <<EOF
set -eu
apk add --no-cache curl tar zstd >/dev/null
case "$TARGETARCH" in amd64) A=x86_64 N=x64 G=$GVISOR_SHA512_amd64 B=$AGENT_BROWSER_SHA512_amd64 ;; arm64) A=aarch64 N=arm64 G=$GVISOR_SHA512_arm64 B=$AGENT_BROWSER_SHA512_arm64 ;; *) exit 1 ;; esac
curl -fsSL --retry 4 --retry-all-errors "https://storage.googleapis.com/gvisor/releases/release/$GVISOR/$A/gvisor.tar.zstd" -o /tmp/gvisor.tar.zstd
printf '%s  %s\n' "$G" /tmp/gvisor.tar.zstd | sha512sum -c - >/dev/null
mkdir -p /out /bin-out && tar --zstd -xf /tmp/gvisor.tar.zstd -C /out --no-same-owner
rm -f /out/gvisor-bin/runsc-metric-server /out/gvisor-bin/checkpointgofer
printf '#!/bin/sh\nexec "${0%%/*}/runsc" --ignore-cgroups "$@"\n' > /out/run
curl -fsSL --retry 4 --retry-all-errors "https://registry.npmjs.org/@agent-browser/cli-linux-$N-musl/-/cli-linux-$N-musl-$AGENT_BROWSER.tgz" -o /tmp/agent-browser.tgz
printf '%s  %s\n' "$B" /tmp/agent-browser.tgz | sha512sum -c - >/dev/null
tar -xzf /tmp/agent-browser.tgz -C /tmp package/bin/agent-browser && mv /tmp/package/bin/agent-browser /bin-out/agent-browser
rm -f /tmp/gvisor.tar.zstd /tmp/agent-browser.tgz
chown -R root:root /out /bin-out && chmod 0755 /out /out/run /out/runsc /out/gvisor-bin /bin-out /bin-out/agent-browser
EOF

FROM $ALPINE AS fence
RUN apk add --no-cache nftables >/dev/null
COPY install/browser /src
RUN /src/bundle.sh /fence

FROM $ALPINE
ARG BUILD=dev
RUN apk add --no-cache nodejs npm podman-remote >/dev/null && \
    printf '#!/bin/sh\nexec podman-remote --url unix:///run/podman.sock "$@"\n' > /usr/local/bin/docker && chmod 755 /usr/local/bin/docker
WORKDIR /opt/openhut
COPY package.json .
RUN npm install --omit=dev --no-audit --no-fund --no-package-lock --loglevel=error >/dev/null && apk del npm >/dev/null
COPY --from=gvisor /out /opt/gvisor
COPY --from=gvisor /bin-out /opt/openhut/bin
COPY --from=fence /fence /opt/fence
COPY src src
COPY install install
RUN printf '%s\n' "$BUILD" > BUILD && chmod -R go-w .
CMD ["node", "src/main.ts"]
