# Web vs desktop onboarding (research, 2026-11-23)

Asked by the owner after a friend's bad first run of the Linux AppImage from an invite. Evidence is directional; no controlled web-vs-desktop or browser-first-invite study is published.

- Every download/install step costs a lot of people; invited users retain better because they land on an existing team (Mixpanel, Heap posts; Andrew Chen's rough 1–2% install vs 10%+ register vs ~50% invited).
- AI agent products are converging on cloud/browser for the account and agents, desktop as an optional bridge to local files/browser: Claude Cowork (cloud sessions keep running with the laptop closed), Manus ("your laptop sleeps"), Codex cloud. n8n (2023) and Balsamiq (end of 2026) retired desktop apps for collaboration.
- Desktop wins only on local files, the user's own browser/logins, local models, data staying on the machine.
- Recommendation: accept invites in the browser (sign in, join, see the team's agents and channels, approve change requests); "Run agents on this computer" becomes a later desktop step. The open question is end-to-end encryption in a web client (server-delivered code could leak keys): passkeys or WebCrypto with non-extractable keys, strict CSP and SRI, or keep key-heavy actions desktop-only. Decide before building.
- Cheaper interim (what 0.6.2's invite work does): keep desktop onboarding, but the invite can't be lost and the friend can join before the Linux runtime finishes installing.
- To settle it, instrument invite sent → opened → joined → first agent interaction.
