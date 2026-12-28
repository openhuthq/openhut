<p align="center">
  <a href="https://openhut.dev/"><img src="packages/common/src/brand/art/mimo.svg" width="32" alt=""><img src="packages/common/src/brand/art/sagu.svg" width="38" alt=""><img src="packages/site/public/hut.svg" width="46" alt="OpenHut"><img src="packages/common/src/brand/art/dune.svg" width="38" alt=""><img src="packages/common/src/brand/art/tutti.svg" width="32" alt=""></a>
</p>

<h1 align="center">OpenHut · Self-hosted AI bots for your team</h1>

<p align="center">Your bots review code, follow up on leads and report back in chat.</p>

<p align="center">
  <a href="#self-host-on-linux"><strong>Self-host on Linux</strong></a> &nbsp; · &nbsp;
  <a href="https://openhut.dev/docs/install/">Installation guide</a> &nbsp; · &nbsp;
  <a href="https://cloud.openhut.dev/">Start in Cloud</a>
</p>

- **Hosting.** Self-host the control plane (chats, settings and approvals) or use OpenHut Cloud. The [MIT License](LICENSE) covers the self-hosted code.
- **Compute.** OpenHut Cloud is free when you run bots on your own Linux server. Managed compute uses credits.
- **Cloud credits.** New Cloud teams start with no [compute credits](https://openhut.dev/docs/cloud/#how-credits-work), so connect your own Linux server to run bots. On managed computers, awake time counts, even when idle. When credits run out, bots on managed computers finish their current run and pause. Top-ups are preview only.
- **Models.** For either setup, bring your own Claude Pro or Max plan, ChatGPT Plus or Pro plan, or supported API key. Your provider's limits apply. OpenHut doesn't bill for model usage.
- **Coding.** OpenHut is built on Pi, which can delegate work to Claude Code, Codex or Gemini CLI.
- **Apps.** Use the [desktop app](https://openhut.dev/download) with Cloud, or connect to either setup on [iPhone](https://apps.apple.com/us/app/openhut/id6836418708) or [Android beta](https://play.google.com/apps/testing/dev.openhut.app).
- **Approvals and schedules.** Choose which actions need your approval and schedule one-time or recurring tasks.

## Self-host on Linux

### Install with an AI coder

Copy this prompt into Claude Code, Codex or another coder with access to your server.

```text
Install OpenHut on my dedicated Linux server using https://openhut.dev/docs/install.txt.
Ask for the SSH username and host if needed.
Preserve existing services.
Prefill my team name if it’s clear from context. Otherwise leave it blank.
Send a private setup link and wait for me to enter my email and password.
Verify my sign-in link and show me how to reconnect and choose a model.
Leave agent creation to me.
Ask who needs access.
Check for Tailscale and Cloudflare, explain the options and wait for my choice before exposing anything.
```

[Choose Tailscale, Cloudflare or another setup](https://openhut.dev/docs/install-with-a-bot/#the-prompt)

### Install manually

> [!WARNING]
> **The first account becomes the owner.** Keep setup private until you create yours.

1. On a fresh VM with Docker and `curl`, install OpenHut on a local port. No Cloud account is needed.

   ```sh
   curl -fsSL https://openhut.dev | sh -s -- proxy 8787
   ```

2. On your computer, replace `you@server` with your SSH login and keep this terminal open.

   ```sh
   ssh -N -L 127.0.0.1:8787:127.0.0.1:8787 you@server
   ```

3. Open `http://127.0.0.1:8787` and create your owner account. In **Settings › AI Providers**, connect your plan or API key. Select **New bot**, choose a template or **Blank bot**, then create your bot and send your first message.
4. Before inviting your team, [set up HTTPS](https://openhut.dev/docs/install/#private-setup).

<p align="center">
  <a href="https://openhut.dev/"><img src="assets/readme/writer.png" width="100%" alt="Writer turns notes into a post, revises it with feedback and asks when to schedule it."></a>
</p>

<p align="center">
  <a href="https://openhut.dev/apps"><img src="assets/readme/works.png" width="600" alt="Works with Slack, GitHub, Linear, Gmail, Google Sheets, Postgres, PostHog, Discord and Telegram"></a>
</p>

## Work together in chat

**Slack** · Mention your bot in a channel or thread.

<p align="center">
  <a href="https://openhut.dev/#collaborate"><img src="assets/readme/slack.png" width="760" alt="Growth reports weekly signups and agrees to show trials separately next week."></a>
</p>

<details>
<summary><strong>Microsoft Teams</strong> · Coming soon</summary>

Share updates in chats and channels.

<p align="center">
  <a href="https://openhut.dev/#collaborate"><img src="assets/readme/teams.png" width="760" alt="Maya shares the launch checklist and Lena offers to review the French help page."></a>
</p>

</details>

<details>
<summary><strong>Telegram</strong> · Message your bot directly or add it to a group.</summary>

<p align="center">
  <a href="https://openhut.dev/#collaborate"><img src="assets/readme/telegram.png" width="760" alt="Sales drafts a follow-up for Sam before the trial ends on Friday."></a>
</p>

</details>

## Keep your favorite harness

Ask one bot if a release is ready. It can delegate work to Codex, Claude Code and Gemini CLI, then report back in the same chat.

If your CI publishes Strix or Decepticon checks, grant the bot GitHub read access and ask it to check a commit. For example, call `delegate` with `{"to":"strix","repo":"openhuthq/openhut","sha":"<full commit SHA>"}` or change `to` to `"decepticon"`. For a GitHub push, use the event’s `after` SHA.

OpenHut reads existing results without starting a scan. It matches the GitHub App slug or the first word of the check name, ignoring case. The chat card shows when the bot checked, who published each result and its status at that time. Open the commit or check on GitHub for the latest details. A missing result means the status is unknown.

![OpenHut’s control plane handles chat, approvals and schedules. Pi uses your model and sends tasks to the runtime, which is the same on OpenHut Cloud, your server or your own computer. It runs each bot in its own locked box, where it can delegate coding to Claude Code, Codex or Gemini CLI.](assets/readme/architecture.png)

<p align="center">
  <a href="https://openhut.dev/#code"><img src="assets/readme/release.png" width="868" alt="The Release bot coordinates Codex testing checkout, Claude Code reviewing sign-in security and Gemini CLI drafting release notes."></a>
  <br><em>OpenHut demo workspace with simulated tasks and results.</em>
</p>

## Browse together

Watch your bot browse and take over anytime.

- Stays signed in between chats
- A private browser for each bot
- Every click listed

<p align="center">
  <a href="https://openhut.dev/#browse"><img src="assets/readme/browser.png" width="485" alt="Scout browses Wikipedia with a Take over button below the live page."></a>
</p>

## Learn from feedback

Your bot looks back on chats and remembers your preferences.

<p align="center">
  <a href="https://openhut.dev/#memory"><img src="assets/readme/feedback.png" width="485" alt="After you ask Support to include the ticket number in the subject, the next draft starts with [#1043]."></a>
</p>

## Set bot permissions

Let your bot read code on its own and ask before it pushes changes.

- [Choose who can use each bot](https://openhut.dev/docs/people/)
- [Set permissions for each action](https://openhut.dev/docs/permissions/)
- [See what ran and who approved it](https://openhut.dev/docs/permissions/#activity)

<p align="center">
  <a href="https://openhut.dev/#trust"><img src="assets/readme/permissions.png" width="695" alt="Release asks for approval before pushing a fix for duplicate orders."></a>
</p>

[Read the security guide →](https://openhut.dev/docs/security/)

## Schedules & alerts

Start a job at a set time or when something changes.

<p align="center">
  <a href="https://openhut.dev/#events"><img src="assets/readme/schedule.png" width="625" alt="The Friday invoice check flags a price increase in the finance channel. A checkout alert prompts a fix for review."></a>
</p>

## Where your bots run

On Cloud, run bots on your Linux server or ours. Each bot gets its own container.

| OpenHut Cloud | Self-host |
| :---: | :---: |
| <a href="https://cloud.openhut.dev/"><img src="assets/readme/hosted.png" width="200" alt="OpenHut Cloud"></a> | <a href="https://openhut.dev/docs/install/"><img src="assets/readme/server.png" width="200" alt="Your own Linux server"></a> |
| Free with your own Linux server. Managed compute uses credits. | Host the web app and bots on your Linux server. No Cloud account needed. |
| [Start in Cloud →](https://cloud.openhut.dev/) | [Install with Docker →](https://openhut.dev/docs/install/) |

## Compare team bots

Compare hosting, approvals and the work bots can do on a schedule.

| Feature | OpenHut | Lindy | Gumloop | Dust | Grok Bot |
| --- | --- | --- | --- | --- | --- |
| Built for a team | ✓ Shared bots and chats | ✓ One shared workspace | ✓ Teams | ✓ Shared workspaces | ✓ Team Bots in Slack and Teams |
| You approve what bots do | ✓ Ask first or Always allow, per action | ✓ Approvals built in | ✓ Approval before actions | ✓ Set per tool by admins | ✓ Set per tool by admins |
| Your server or the cloud | ✓ Both | ? | ◐ Your own cloud on Enterprise | ◐ Single-tenant on Enterprise | × xAI’s cloud only |
| Use your Claude or ChatGPT plan | ✓ For your chats | × Lindy credits | ◐ Your own API keys | × Dust credits | × Grok seats |
| Pick the bot harness | ✓ Claude Code, Codex, Gemini or its own | ? | ✓ Claude Agent, Codex or Antigravity | ? | × Grok picks the model |
| Acts on events and schedules | ✓ Webhooks and routines | ✓ Schedules and triggers | ✓ Schedules, app events and webhooks | ✓ Schedules and events | ✓ Routines on schedules and app events |

✓ Yes &nbsp; · &nbsp; ◐ Partly &nbsp; · &nbsp; × No &nbsp; · &nbsp; ? Not published

[From each company's own site, Dec 2026.](https://openhut.dev/compare)

## What’s new

**Dec 17 · [Page versions](https://openhut.dev/changelog#page-versions)**<br>
Ask for a change and the bot updates the same page. Earlier versions stay in its menu.

**Dec 17 · [Drafts ready to copy](https://openhut.dev/changelog#copy-drafts)**<br>
A message a bot writes for you to send elsewhere comes in a box with Copy.

**Dec 17 · [Scripts](https://openhut.dev/changelog#scripts)**<br>
Bots use several tools in one step with a short script, and stop to ask before anything that needs your OK.

[See the changelog →](https://openhut.dev/changelog)

<p align="center">
  <a href="https://openhut.dev/hosting"><img src="assets/readme/beach.png" width="100%" alt="Give your team a bot"></a>
</p>

<p align="center">
  <a href="#self-host-on-linux"><strong>Self-host on Linux</strong></a> &nbsp; · &nbsp;
  <a href="https://openhut.dev/docs/install/">Installation guide</a> &nbsp; · &nbsp;
  <a href="https://cloud.openhut.dev/">Start in Cloud</a>
</p>

<p align="center"><a href="https://openhut.dev/hosting">Compare hosting and costs →</a></p>

---

<details>
<summary>Explore bots by team</summary>

**[Engineering](https://openhut.dev/solutions/engineering)**<br>
[CI Fixer](https://openhut.dev/templates/ci-fixer) · [PR Reviewer](https://openhut.dev/templates/pr-reviewer) · [AI QA](https://openhut.dev/templates/ai-qa) · [Incident Commander](https://openhut.dev/templates/incident-commander) · [Log Watcher](https://openhut.dev/templates/log-watcher)

**[Sales & marketing](https://openhut.dev/solutions/sales-marketing)**<br>
[Lead Researcher](https://openhut.dev/templates/lead-researcher) · [Outbound Writer](https://openhut.dev/templates/outbound-writer) · [Meeting Prep](https://openhut.dev/templates/meeting-prep) · [X Scheduler](https://openhut.dev/templates/x-scheduler) · [Growth Report](https://openhut.dev/templates/growth-report)

**[Support](https://openhut.dev/solutions/support)**<br>
[Support Bot](https://openhut.dev/templates/support) · [Ticket Triage](https://openhut.dev/templates/ticket-triage) · [Help Center Writer](https://openhut.dev/templates/help-center-writer) · [Customer Health](https://openhut.dev/templates/customer-health) · [Escalation Helper](https://openhut.dev/templates/escalation-helper)

**[Product & ops](https://openhut.dev/solutions/product-ops)**<br>
[Data Analyst](https://openhut.dev/templates/data-analyst) · [Feedback Synthesizer](https://openhut.dev/templates/feedback-synthesizer) · [Release Notes](https://openhut.dev/templates/release-notes) · [Standup Summary](https://openhut.dev/templates/standup-summary)

</details>

<details>
<summary>Download for OpenHut Cloud</summary>

[macOS · Apple silicon](https://openhut.dev/download/mac) · [Windows · x64](https://openhut.dev/download/windows) · [Linux · x64 AppImage](https://openhut.dev/download/linux) · [Desktop guide](https://openhut.dev/docs/desktop/)

</details>

[Team bots](https://openhut.dev/team-bots) · [Channels](https://openhut.dev/channels) · [Web browsing](https://openhut.dev/browser) · [Schedules & alerts](https://openhut.dev/schedules) · [Bot harnesses](https://openhut.dev/harnesses) · [Hosting](https://openhut.dev/hosting) · [Browse all apps](https://openhut.dev/apps)

[OpenHut Cloud](https://openhut.dev/docs/cloud/) · [Self-host](https://openhut.dev/docs/install/) · [Docs](https://openhut.dev/docs/) · [Compare](https://openhut.dev/compare) · [Changelog](https://openhut.dev/changelog) · [Blog](https://openhut.dev/blog) · [Brand](https://openhut.dev/brand) · [Avatars](https://openhut.dev/avatars) · [OpenHut TV](https://openhut.dev/tv)

[Security](https://openhut.dev/security) · [Get help](https://openhut.dev/docs/troubleshooting/) · [Privacy](https://openhut.dev/privacy) · [Terms](https://openhut.dev/terms)

© 2026 [OpenHut](https://openhut.dev/)
