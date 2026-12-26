# Headless bot computer image: pinned Hermes base stripped of Playwright Chromium, Xvnc, Openbox, tint2, and Chrome.
# Built by .github/workflows/agent-image.yml, which prints the digest that goes into packages/runtime/install/agent-image.
ARG HERMES=nousresearch/hermes-agent@sha256:276d44685c65c0cb2a25f190b63c65c8906f9dc76486fb1c05ae71b5826bda08
FROM ${HERMES} AS slim
RUN if [ -f /etc/hermes/chromium-executable-path ]; then \
      rm -rf "$(dirname "$(cat /etc/hermes/chromium-executable-path)")" /etc/hermes/chromium-executable-path; \
    fi && \
    rm -rf /opt/hermes/tools/chromium* /opt/hermes/tools/ffmpeg* /root/.cache/ms-playwright /var/lib/apt/lists/* /tmp/* && \
    printf '#!/bin/sh\necho "Use the browser tool instead of running agent-browser in the terminal." >&2\nexit 1\n' > /usr/local/bin/agent-browser && \
    chmod 755 /usr/local/bin/agent-browser

FROM scratch
COPY --from=slim / /
ENV PATH=/opt/hermes/bin:/opt/hermes/.venv/bin:/opt/data/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    HERMES_RUNTIME_DIR=/opt/hermes/tools \
    HERMES_PYTHON=/opt/hermes/.venv/bin/python \
    CC=gcc \
    CXX=g++ \
    HERMES_WEB_DIST=/opt/hermes/hermes_cli/web_dist \
    HERMES_TUI_DIR=/opt/hermes/ui-tui \
    HERMES_HOME=/opt/data \
    HERMES_WRITE_SAFE_ROOT=/opt/data \
    XDG_RUNTIME_DIR=/tmp/hermes-runtime
WORKDIR /opt/hermes
ENTRYPOINT ["/opt/hermes/docker/entrypoint-dispatch.sh"]
