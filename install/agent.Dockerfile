# The agents' box image: the pinned Hermes image plus the agent's screen (install/computer/): Xvnc and websockify for the
# picture, Openbox, tint2 and PCManFM for a small desktop with a taskbar and files, and fonts for every script and emoji.
# Built by .github/workflows/agent-image.yml, which prints the digest that goes into install/agent-image.
ARG HERMES=nousresearch/hermes-agent@sha256:276d44685c65c0cb2a25f190b63c65c8906f9dc76486fb1c05ae71b5826bda08
FROM ${HERMES}
RUN apt-get update -qq && \
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends \
      tigervnc-standalone-server websockify openbox tint2 pcmanfm fonts-noto-cjk fonts-noto-color-emoji >/dev/null && \
    rm -rf /var/lib/apt/lists/*
