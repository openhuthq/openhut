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
COPY packages/server/package.json packages/server/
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
COPY packages/server/package.json /opt/openhut/packages/server/
COPY packages/server/src /opt/openhut/packages/server/src
COPY packages/runtime/package.json /opt/openhut/packages/runtime/
COPY packages/runtime/src /opt/openhut/packages/runtime/src
COPY packages/runtime/install /opt/openhut/packages/runtime/install
COPY packages/app/package.json /opt/openhut/packages/app/
COPY --from=web /src/packages/app/dist /opt/openhut/packages/app/dist
RUN printf '%s\n' "$BUILD" > /opt/openhut/BUILD && ln -s ../packages/runtime/install/box-health.mjs /opt/openhut/install/box-health.mjs && chmod -R go-w /opt/openhut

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
ARG AGENT_BROWSER_SHA512_amd64=5a9088d1c21a548563e2dadd76e0e65bdd21e750403f9361c7a9402cea878d484e39a7bf4e42cbe1b2bc8097e33dbfe73a9d85463b05d65efb7faad5c24a6cba
ARG AGENT_BROWSER_SHA512_arm64=fdd61e197d84d65599db9ab5219495b3a3da3e6af41a684753ccff2ed0a1d1a9c7378343e748b97ce3dbcac441684f22402058ef887ed51da478f7c4a83ed7e1
ARG CADDY=2.11.9
ARG CADDY_SHA512_amd64=0e85544340290a16ce4bfb76fe7d65e9de1bf3a6e67f5ccfff30b30d27ea4c73e078077b7bf3e58ae60b6b12e44327705287059c775bca5782e8ee85ea7edd75
ARG CADDY_SHA512_arm64=9e5e76d7888542924de2c25353ae87c5f77e2a22c5b1198633cae13688922282e05383d142599205c88d8d80eee5e967d291214d7abce4835329a191b20dd6e0
# Google deleted Antigravity CLI 1.6.1's musl builds, so it comes from the downloads layer of our own 0.6.1712 image, by digest.
ARG ANTIGRAVITY_LAYER_amd64=c6fa7dde3e3995673d7b2524e092573196c478c169857d3229b56512383512f0
ARG ANTIGRAVITY_LAYER_arm64=b7d77ae2b548ffdcebbe43a2b7e7a3b26f0847218705f9ed28465ba382fa4c6a
RUN <<EOF
set -eu
case "$TARGETARCH" in amd64) A=x86_64 N=x64 ;; arm64) A=aarch64 N=arm64 ;; *) exit 1 ;; esac
eval "G=\$GVISOR_SHA512_$TARGETARCH B=\$AGENT_BROWSER_SHA512_$TARGETARCH Y=\$CADDY_SHA512_$TARGETARCH AG=\$ANTIGRAVITY_LAYER_$TARGETARCH"
fetch() { curl -fsSL --retry 4 --retry-all-errors "$1" -o "$2"; }
fetch "https://storage.googleapis.com/gvisor/releases/release/$GVISOR/$A/gvisor.tar.zstd" /tmp/gvisor.tar.zstd
printf '%s  %s\n' "$G" /tmp/gvisor.tar.zstd | sha512sum -c - >/dev/null
mkdir -p /out/usr/local/bin /out/opt/openhut/bin && tar --zstd -xf /tmp/gvisor.tar.zstd -C /out/usr/local/bin --no-same-owner
fetch "https://registry.npmjs.org/@agent-browser/cli-linux-$N-musl/-/cli-linux-$N-musl-$AGENT_BROWSER.tgz" /tmp/agent-browser.tgz
printf '%s  %s\n' "$B" /tmp/agent-browser.tgz | sha512sum -c - >/dev/null
tar -xzf /tmp/agent-browser.tgz -C /tmp package/bin/agent-browser && mv /tmp/package/bin/agent-browser /out/opt/openhut/bin/agent-browser
fetch "https://github.com/caddyserver/caddy/releases/download/v$CADDY/caddy_${CADDY}_linux_$TARGETARCH.tar.gz" /tmp/caddy.tgz
printf '%s  %s\n' "$Y" /tmp/caddy.tgz | sha512sum -c - >/dev/null
tar -xzf /tmp/caddy.tgz -C /out/usr/local/bin caddy
TOKEN=$(curl -fsSL --retry 4 "https://ghcr.io/token?scope=repository:openhuthq/openhut:pull" | sed 's/.*"token":"\([^"]*\)".*/\1/')
curl -fsSL --retry 4 --retry-all-errors -H "authorization: Bearer $TOKEN" "https://ghcr.io/v2/openhuthq/openhut/blobs/sha256:$AG" -o /tmp/antigravity.tgz
printf '%s  %s\n' "$AG" /tmp/antigravity.tgz | sha256sum -c - >/dev/null
tar -xzf /tmp/antigravity.tgz -C /out usr/local/bin/antigravity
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
COPY --from=tree /opt/openhut/packages/server/package.json /opt/openhut/packages/server/
COPY --from=tree /opt/openhut/packages/runtime/package.json /opt/openhut/packages/runtime/
COPY --from=tree /opt/openhut/packages/common/package.json /opt/openhut/packages/common/
COPY --from=tree /opt/openhut/packages/app/package.json /opt/openhut/packages/app/
RUN cd /opt/openhut && npm ci --omit=dev --no-audit --no-fund --loglevel=error >/dev/null && \
    mkdir -p packages/server/node_modules && \
    chown -R root:root node_modules packages/server/node_modules && chmod -R go-w node_modules packages/server/node_modules

FROM $ALPINE AS fence
RUN apk add --no-cache nftables >/dev/null
COPY packages/runtime/install/browser /src
RUN /src/bundle.sh /fence

FROM ${BASE} AS main
ARG TARGETARCH
ARG CLAUDE
ARG CLAUDE_MUSL_SHA256_amd64
ARG CLAUDE_MUSL_SHA256_arm64
COPY --from=deps /opt/openhut/node_modules /opt/openhut/node_modules
COPY --from=deps /opt/openhut/packages/server/node_modules /opt/openhut/packages/server/node_modules
COPY --from=tree /opt/openhut /opt/openhut
COPY --from=fence /fence /opt/openhut-fence
COPY install/updater.sh /usr/local/lib/openhut-updater.sh
# The seat sign-in downloads the musl build of claude once, the first time someone signs in, since this runs on Alpine.
RUN ln -sf /opt/openhut/install/openhut /usr/local/bin/openhut && \
    case "$TARGETARCH" in amd64) N=x64 ;; arm64) N=arm64 ;; *) exit 1 ;; esac && eval "M=\$CLAUDE_MUSL_SHA256_$TARGETARCH" && \
    printf 'https://downloads.claude.ai/claude-code-releases/%s/linux-%s-musl/claude %s\n' "$CLAUDE" "$N" "$M" > /opt/openhut/CLAUDE_HOST
ENV OPENHUT_HOST=0.0.0.0 NODE_OPTIONS=--no-node-snapshot DOCKER_TLS_CERTDIR=
EXPOSE 80 443 8787
ENTRYPOINT ["/opt/openhut/install/main-start.sh"]
