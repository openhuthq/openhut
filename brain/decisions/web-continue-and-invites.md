---
status: superseded
---
# Continue in web, browser invites, and step-up (W4, SEC2, SEC10)

> Superseded by [self-hosted-two-images.md](self-hosted-two-images.md) (2026-11-25): no Continue in web, tunnel or step-up; invites are copy-paste links with a password.

## Decision
2026-11-24, lane F2 (card W4 on the plan's Plan tab).

- **Continue in web.** The desktop's account menu and app menu call the runtime's `POST /api/cloud/web-links` with the page's path. Only the computer's own window can (the tunnel refuses every `/api/cloud` write). The runtime asks for Touch ID, then makes a join code with `{ web: true }`: it lasts 60 seconds, works once, and its use is recorded for the maker only (`GET /v1/join-codes/:code`). The link is `<web>/<path>#continue=<code>`; the code stays in the fragment. The runtime polls for the browser that used it and adds that key to the account's member list itself, so there is no knock and no face pick: the click plus Touch ID is the approval.
- **Browser invites.** An invite link opened on the web (`/join#…`) is kept in IndexedDB through Google sign-in. The Cloud lets a signed-in email with a live invite knock on that team (party `invited` may write `join-request`). The owner's or an admin's computer approves with the same match and touch; the new list adds a member with the invite's role and drops the invite. A browser gets no team-key letter. The Cloud counts `invite_accepted` when an invited email becomes a member.
- **What a teammate's browser reaches (SEC10).** It tunnels to the team owner's computers. The runtime gives it `GET /api/agents` (only agents shared in its teams) and the chat routes of those agents, nothing else. On the Cloud it is listed on the team, never on the inviter's account: no key boxes.
- **Step-up (SEC2).** From your own browser or phone, these wait for user presence on the computer that serves the tunnel: changing an agent's instructions, model, sandbox, place or sharing; deleting an agent; grants; approving a change request; connections and providers; creating an agent on a desktop install. Chat and start/stop never ask. Trust routes (devices, keys, people) stay computer-only, as before.
- **W5 gap.** On a server install, the tunnel may make the account's first recovery kit (`POST /api/cloud/kits`) while no kit is saved, so a server-only account finishes the kit in the browser.

## Consequences
- A server has no person to ask, so step-up passes there (user presence returns true without a shell). A server-only account's browser is its only screen.
- `OPENHUT_WEB_URL` names the web App for Continue in web (default `https://app.openhut.dev`).
- Tests: `private/api/test/identity/session.test.ts` (60 s, one use), `test/trust/join-request.test.ts` (invitee knock, funnel), `test/records/rules.test.ts` (SEC10 table); `packages/runtime/test/server/team/identity.test.ts` (SEC2, SEC10, W5 kit), `test/server/cloud/continue-in-web.test.ts` (both flows against the real Cloud). The browser run is `packages/desktop/scripts/web-team-e2e.cjs` against the Cloud image.
