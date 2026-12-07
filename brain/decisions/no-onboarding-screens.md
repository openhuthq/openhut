# No onboarding or waiting screens (owner, 25 Nov)

> Superseded by [self-hosted-two-images.md](self-hosted-two-images.md) (2026-11-25): no Cloud computers, Boat or pausing.

## Decision
Sign in lands in the App. Creating an agent creates its Cloud machine on Boat, with the progress inline in the agent's chat. Your own Linux server is picked in the agent's Runs on, or added from Add a computer (Settings › Computers).

## Status
- Done (openhut#568): the "Where should your agents live?" chooser and the "Connecting to your computer…" screen are gone. A new account starts Cloud by itself.
- Not yet: a new account still sees the full-page "Starting Cloud…" while Cloud boots. The App can't render without a computer today: its Gate reads `/api/cloud` from the runtime and every query goes through the tunnel. Landing in the App first needs the account and workspace read from the Cloud API, an empty App with no computer, and the create-agent flow starting Cloud (the Runs on "Cloud" pick already does: `useStartCloud`, the "Starting Cloud…" button).

**Pausing is invisible (owner, 25 Nov).** People never see that a Cloud computer is paused: no "Cloud is paused" notices anywhere. Settings and agent edits work while it's paused (they wake it quietly); only out-of-credits is shown.
