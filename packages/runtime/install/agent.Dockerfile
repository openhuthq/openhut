# The agents' box image: the pinned Hermes image plus the agent's screen (computer/): Xvnc and websockify for the
# picture, Openbox, tint2 and PCManFM for a small desktop with a taskbar and files, and fonts for every script and emoji.
# On amd64 the browser is Google Chrome: Google refuses sign-in in Chrome for Testing. Google ships no Linux arm64 Chrome,
# so arm64 keeps Hermes's Chromium.
# Built by .github/workflows/agent-image.yml, which prints the digest that goes into packages/runtime/install/agent-image.
ARG HERMES=nousresearch/hermes-agent@sha256:276d44685c65c0cb2a25f190b63c65c8906f9dc76486fb1c05ae71b5826bda08
FROM ${HERMES}
RUN apt-get update -qq && \
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends \
      tigervnc-standalone-server websockify openbox tint2 pcmanfm fonts-noto-cjk fonts-noto-color-emoji curl ca-certificates >/dev/null && \
    if [ "$(dpkg --print-architecture)" = amd64 ]; then \
      curl -fsSL -o /tmp/chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb && \
      DEBIAN_FRONTEND=noninteractive apt-get install -y -qq /tmp/chrome.deb >/dev/null && rm /tmp/chrome.deb && \
      echo /opt/google/chrome/chrome > /etc/hermes/chromium-executable-path; \
    fi && \
    ln -sf "$(dirname "$(cat /etc/hermes/chromium-executable-path)")/product_logo_48.png" /usr/share/pixmaps/browser.png && \
    rm -rf /var/lib/apt/lists/*
