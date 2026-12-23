# syntax=docker/dockerfile:1.7
# What runs on a computer someone connects: this package, Node and a small Podman client. gVisor rides along, and the
# computer copies it out to run bots in. Built with packages/runtime as the context (scripts/image.sh).
ARG ALPINE=alpine:3.22@sha256:49340b346798875b5592e5d420241f2f9cfba5f47e62ebb1446a1b34734e898f

FROM --platform=$BUILDPLATFORM $ALPINE AS gvisor
ARG TARGETARCH
ARG GVISOR=20261109.0
ARG GVISOR_SHA512_amd64=0a0041fd862f4ea3042a9db8d41c742f48a01f909699adc2a0256e46d85e53f97b82b9fd154b3dce636f62b8d557677639f91c77d13f3f875ff9fa535275393c
ARG GVISOR_SHA512_arm64=a0b5d911512ef5fe70e833821e653a90c4d06c7027246ee49423f1d2fe2b2a509389a637797248958b90e49a069bb079ecde860efe1871b1d980ec0fe17e18ac
RUN <<EOF
set -eu
apk add --no-cache curl tar zstd >/dev/null
case "$TARGETARCH" in amd64) A=x86_64 G=$GVISOR_SHA512_amd64 ;; arm64) A=aarch64 G=$GVISOR_SHA512_arm64 ;; *) exit 1 ;; esac
curl -fsSL --retry 4 --retry-all-errors "https://storage.googleapis.com/gvisor/releases/release/$GVISOR/$A/gvisor.tar.zstd" -o /tmp/gvisor.tar.zstd
printf '%s  %s\n' "$G" /tmp/gvisor.tar.zstd | sha512sum -c - >/dev/null
mkdir /out && tar --zstd -xf /tmp/gvisor.tar.zstd -C /out --no-same-owner
rm -f /out/gvisor-bin/runsc-metric-server /out/gvisor-bin/checkpointgofer
printf '#!/bin/sh\nexec "${0%%/*}/runsc" --ignore-cgroups "$@"\n' > /out/run
chown -R root:root /out && chmod 0755 /out /out/run /out/runsc /out/gvisor-bin
EOF

FROM $ALPINE
ARG BUILD=dev
RUN apk add --no-cache nodejs npm podman-remote >/dev/null && \
    printf '#!/bin/sh\nexec podman-remote --url unix:///run/podman.sock "$@"\n' > /usr/local/bin/docker && chmod 0755 /usr/local/bin/docker
WORKDIR /opt/openhut
COPY package.json .
RUN npm install --omit=dev --no-audit --no-fund --no-package-lock --loglevel=error >/dev/null && apk del npm >/dev/null
COPY --from=gvisor /out /opt/gvisor
COPY src src
COPY install install
RUN printf '%s\n' "$BUILD" > BUILD && chmod -R go-w .
CMD ["node", "src/main.ts"]
