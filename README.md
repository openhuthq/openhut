<p align="center">
  <a href="https://openhut.dev"><img src="packages/site/public/share/openhut.png" alt="OpenHut — proactive AI agents for your team" width="760"></a>
</p>

<p align="center">
  <a href="https://openhut.dev/docs/install/"><strong>Self-host with Docker</strong></a> ·
  <a href="https://cloud.openhut.dev/">Try OpenHut Cloud</a> ·
  <a href="https://openhut.dev/docs/">Read the docs</a> ·
  <a href="LICENSE">MIT license</a>
</p>

Give an agent a recurring job and work with it in a shared chat. For example, a support agent can check a duplicate charge, find both payments, and ask a teammate to approve a refund.

<p align="center">
  <img src="packages/site/public/changelog/threads.webp" width="48%" alt="Support waiting for approval on a refund while investigating a checkout bug">
  <img src="packages/site/public/changelog/agent-inbox.webp" width="48%" alt="An agent asks a teammate whether to refund a duplicate charge">
</p>

## Run OpenHut

Use a dedicated Linux server or VM with Docker. OpenHut runs a privileged container to manage the agents’ computers. The [installation guide](https://openhut.dev/docs/install/) covers hardware, networking and HTTPS.

```sh
curl -fsSL https://openhut.dev | sh
```

Open the address the installer prints right away. The first person to open it becomes the owner. Connect a Claude or ChatGPT plan, or add a model API key. Then [create your first agent](https://openhut.dev/docs/first-agent/).

**Self-hosting** is free under the [MIT license](LICENSE). You pay for your server and model usage. **[OpenHut Cloud](https://openhut.dev/docs/cloud/)** hosts your team and charges credits for the time your agents’ computers run. Your model provider bills you separately.

## Give your team a head start

- [Schedule work](https://openhut.dev/docs/routines/) like a weekday summary of failed builds.
- [Connect your apps](https://openhut.dev/docs/apps/) and choose which actions [need approval](https://openhut.dev/docs/permissions/).
- [Work in Slack](https://openhut.dev/docs/slack/), Telegram, Discord or the browser. Pick up the conversation with your teammates.

## Run it locally

With Node.js 22.18 or newer, try a sample team with a test model and simulated computers.

```sh
npm ci
npm run demo
```

Open the local address printed in your terminal. For a persistent development instance, use `npm run dev`.

The [public repository](https://github.com/openhuthq/openhut) contains release snapshots of the self-hosted app, runtime, shared packages and installer. We maintain hosted billing, team provisioning and deployment separately.
