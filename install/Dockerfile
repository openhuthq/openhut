# syntax=docker/dockerfile:1.7
# Built from the repo root, one image (scripts/image.sh). `--target main` is openhut: the thin per-commit layer (the tree
# and its node_modules) on top of BASE, a published base by digest or `--target system` built here (dind, gVisor,
# agent-browser, Caddy, the bundled agent image). It runs the web app and the server, and agentd with its own dockerd for
# the agents' boxes.
ARG BASE=system
ARG AGENT_IMAGE
ARG ALPINE=alpine:3.22@sha256:49340b346798875b5592e5d420241f2f9cfba5f47e62ebb1446a1b34734e898f
ARG CLAUDE=2.1.354
ARG CLAUDE_MUSL_SHA256_amd64=2bc73f664d12b392fbe6d492e6b947734dc0b23d8b957749bef34c728a02b092
ARG CLAUDE_MUSL_SHA256_arm64=d2d5cae70e2ccbcf85a6fa04b40b302c92d4aa22b26926f2162a3ddf9a72bc93
ARG DIND=docker:28-dind@sha256:2a232a42256f70d78e3cc5d2b5d6b3276710a0de0596c145f627ecfae90282ac

FROM --platform=$BUILDPLATFORM $ALPINE AS web
RUN apk add --no-cache nodejs npm >/dev/null
WORKDIR /src
COPY package.json package-lock.json ./
COPY packages/common/package.json packages/common/
COPY packages/runtime/package.json packages/runtime/
COPY packages/app/package.json packages/app/
RUN npm ci --no-audit --no-fund --loglevel=error >/dev/null
COPY packages/common packages/common
COPY packages/app packages/app
RUN npm run build -w @openhut/app >/dev/null

FROM --platform=$BUILDPLATFORM $ALPINE AS tree
ARG BUILD=dev
COPY package.json package-lock.json /opt/openhut/
COPY install /opt/openhut/install
COPY packages/common /opt/openhut/packages/common
COPY packages/runtime/package.json /opt/openhut/packages/runtime/
COPY packages/runtime/src /opt/openhut/packages/runtime/src
COPY packages/app/package.json /opt/openhut/packages/app/
COPY --from=web /src/packages/app/dist /opt/openhut/packages/app/dist
RUN printf '%s\n' "$BUILD" > /opt/openhut/BUILD && chmod -R go-w /opt/openhut

FROM --platform=$BUILDPLATFORM $ALPINE AS agent
ARG TARGETARCH
ARG AGENT_IMAGE
RUN apk add --no-cache skopeo zstd >/dev/null
RUN <<EOF
set -eu
name="openhut/hermes-agent:${AGENT_IMAGE##*:}"
skopeo copy -q --override-os linux --override-arch "$TARGETARCH" "docker://$AGENT_IMAGE" "docker-archive:/agent.tar:$name"
zstd -q -T0 --rm /agent.tar
printf '%s\n' "$name" > /image
EOF

FROM $DIND AS base
RUN apk add --no-cache nodejs npm iptables ip6tables iproute2 curl zstd tar su-exec flock util-linux-misc >/dev/null && \
    addgroup -S openhut && adduser -S -D -G openhut openhut

FROM base AS downloads
ARG TARGETARCH
ARG GVISOR=20261109.0
ARG GVISOR_SHA512_amd64=0a0041fd862f4ea3042a9db8d41c742f48a01f909699adc2a0256e46d85e53f97b82b9fd154b3dce636f62b8d557677639f91c77d13f3f875ff9fa535275393c
ARG GVISOR_SHA512_arm64=a0b5d911512ef5fe70e833821e653a90c4d06c7027246ee49423f1d2fe2b2a509389a637797248958b90e49a069bb079ecde860efe1871b1d980ec0fe17e18ac
ARG AGENT_BROWSER=0.43.0
ARG AGENT_BROWSER_SHA512_amd64=598f2fcb649a6b7a11b7a5c49b3e1269ed56e6a4bd4e361c6d7e8813e7716fcb3600f7cbf57c908cc1c2ea3059ae1c2a0c122f51e4cc093fcfd9cab75cb3d207
ARG AGENT_BROWSER_SHA512_arm64=f030b6df82c69570a7f00d985c693ac28cb5b938f27b1bed1ddfd33901cbad5dac7d43190fae3b1d31c427217edb3d49d68477e0b681e63a8727d7744440be0b
ARG CADDY=2.11.9
ARG CADDY_SHA512_amd64=0e85544340290a16ce4bfb76fe7d65e9de1bf3a6e67f5ccfff30b30d27ea4c73e078077b7bf3e58ae60b6b12e44327705287059c775bca5782e8ee85ea7edd75
ARG CADDY_SHA512_arm64=9e5e76d7888542924de2c25353ae87c5f77e2a22c5b1198633cae13688922282e05383d142599205c88d8d80eee5e967d291214d7abce4835329a191b20dd6e0
ARG ANTIGRAVITY=1.6.1-5833254750781440
ARG ANTIGRAVITY_SHA512_amd64=3083fa3981831e7d5e232e789fbf10fe8fe890448f223b8a2910991846904cc463760535d1f854649ea95e12996116b435c086dc9cff0b0af5241516ed03cd3a
ARG ANTIGRAVITY_SHA512_arm64=cb52ad3c4b7a4886b4b31c06b884843680d044aa182d27f45dc93a83e318f89adba92eb95f97747e4ec5e5b1f346fd96dd196a062ad6e297e5fc0ac9b6775134
RUN <<EOF
set -eu
case "$TARGETARCH" in amd64) A=x86_64 N=x64 AG_DIR=linux-x64-musl ;; arm64) A=aarch64 N=arm64 AG_DIR=linux-arm-musl ;; *) exit 1 ;; esac
eval "G=\$GVISOR_SHA512_$TARGETARCH B=\$AGENT_BROWSER_SHA512_$TARGETARCH Y=\$CADDY_SHA512_$TARGETARCH AG=\$ANTIGRAVITY_SHA512_$TARGETARCH"
fetch() { curl -fsSL --retry 4 --retry-all-errors "$1" -o "$2"; }
fetch "https://storage.googleapis.com/gvisor/releases/release/$GVISOR/$A/gvisor.tar.zstd" /tmp/gvisor.tar.zstd
printf '%s  %s\n' "$G" /tmp/gvisor.tar.zstd | sha512sum -c - >/dev/null
mkdir -p /out/usr/local/bin /out/opt/openhut/bin && tar --zstd -xf /tmp/gvisor.tar.zstd -C /out/usr/local/bin --no-same-owner
fetch "https://registry.npmjs.org/@agent-browser/cli-linux-$N-gnu/-/cli-linux-$N-gnu-$AGENT_BROWSER.tgz" /tmp/agent-browser.tgz
printf '%s  %s\n' "$B" /tmp/agent-browser.tgz | sha512sum -c - >/dev/null
tar -xzf /tmp/agent-browser.tgz -C /tmp package/bin/agent-browser && mv /tmp/package/bin/agent-browser /out/opt/openhut/bin/agent-browser
fetch "https://github.com/caddyserver/caddy/releases/download/v$CADDY/caddy_${CADDY}_linux_$TARGETARCH.tar.gz" /tmp/caddy.tgz
printf '%s  %s\n' "$Y" /tmp/caddy.tgz | sha512sum -c - >/dev/null
tar -xzf /tmp/caddy.tgz -C /out/usr/local/bin caddy
fetch "https://storage.googleapis.com/antigravity-public/antigravity-cli/$ANTIGRAVITY/$AG_DIR/cli_linux_${N}_musl.tar.gz" /tmp/antigravity.tgz
printf '%s  %s\n' "$AG" /tmp/antigravity.tgz | sha512sum -c - >/dev/null
tar -xzf /tmp/antigravity.tgz -C /out/usr/local/bin antigravity
rm -f /tmp/gvisor.tar.zstd /tmp/agent-browser.tgz /tmp/caddy.tgz /tmp/antigravity.tgz
chown -R root:root /out && chmod 0755 /out/opt/openhut/bin/* /out/usr/local/bin/*
EOF

FROM base AS system
COPY --from=downloads /out/ /
COPY --from=agent /agent.tar.zst /image /opt/openhut-agent/
RUN mkdir -p /etc/docker && echo '{"runtimes":{"runsc":{"path":"/usr/local/bin/runsc"}}}' > /etc/docker/daemon.json && \
    ln -s /data/log /var/log/openhut && ln -s /run/agentd-etc /etc/agentd

FROM ${BASE} AS deps
COPY --from=tree /opt/openhut/package.json /opt/openhut/package-lock.json /opt/openhut/
COPY --from=tree /opt/openhut/packages/runtime/package.json /opt/openhut/packages/runtime/
COPY --from=tree /opt/openhut/packages/common/package.json /opt/openhut/packages/common/
COPY --from=tree /opt/openhut/packages/app/package.json /opt/openhut/packages/app/
RUN cd /opt/openhut && npm ci --omit=dev --no-audit --no-fund --loglevel=error >/dev/null && \
    mkdir -p packages/runtime/node_modules && \
    chown -R root:root node_modules packages/runtime/node_modules && chmod -R go-w node_modules packages/runtime/node_modules

FROM ${BASE} AS main
ARG TARGETARCH
ARG CLAUDE
ARG CLAUDE_MUSL_SHA256_amd64
ARG CLAUDE_MUSL_SHA256_arm64
COPY --from=deps /opt/openhut/node_modules /opt/openhut/node_modules
COPY --from=deps /opt/openhut/packages/runtime/node_modules /opt/openhut/packages/runtime/node_modules
COPY --from=tree /opt/openhut /opt/openhut
COPY install/updater.sh /usr/local/lib/openhut-updater.sh
# The seat sign-in downloads the musl build of claude once, the first time someone signs in, since this runs on Alpine.
RUN ln -sf /opt/openhut/install/openhut /usr/local/bin/openhut && \
    case "$TARGETARCH" in amd64) N=x64 ;; arm64) N=arm64 ;; *) exit 1 ;; esac && eval "M=\$CLAUDE_MUSL_SHA256_$TARGETARCH" && \
    printf 'https://downloads.claude.ai/claude-code-releases/%s/linux-%s-musl/claude %s\n' "$CLAUDE" "$N" "$M" > /opt/openhut/CLAUDE_HOST
ENV OPENHUT_HOST=0.0.0.0 NODE_OPTIONS=--no-node-snapshot DOCKER_TLS_CERTDIR=
EXPOSE 80 443 8787
ENTRYPOINT ["/opt/openhut/install/main-start.sh"]
