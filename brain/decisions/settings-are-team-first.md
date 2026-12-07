---
status: superseded
---
# Settings are team-first

Superseded by sign-in-first (2026-11-23): no backup ring and no Cloud group. Settings is one flat list: Account, Team, Computers, Models, MCP, General, Updates; the team page is labelled Team.

Now (owner, 2026-11-23): General, People, Computers, Phones (Soon), Models, Updates; no MCP, Team or Account tab. General holds the team (name, website), You (sign-in and Sign out, Recovery kit with a lifebuoy icon, Touch ID), the app switches, and one Danger zone (Reset encryption, Leave, Delete account). The kit is yours ("Your 12 words to get back in if you lose every computer"); Reset encryption is the team's ("New encryption for <team>…"). People is the member list and invites ("N members"). Updates shows in the browser too. `/settings/account`, `/settings/team` and `/settings/mcp` open General. Connect apps has no search box or filters; Google services show their own logos (Sheets for Workspace) and Google Search is off the list (the kind stays for existing connections).

## Decision
Owner, 2026-11-22 (layout B, chosen over C after a use-case review: https://claude.ai/artifact/6ertGdHifxCjx8EeJkJ1uy). The sidebar's bottom-left team mark opens the team switcher: your teams (current one checked), Join another team, Team settings, with backup progress at the top; the mark spins a ring while backing up and shows a green or red dot after. Settings › Cloud has the current team's tab (named after it, with its logo: the team website's icon, else guessed from the owner's work email domain) and Account. The team tab holds the name and website edited in place, People and Invited, and More options (Reset encryption, Leave, Delete team). Account is only you: sign-in, backup, kit (New kit), Touch ID, sign out, Delete account. Phones stay behind the `PHONES` flag. Notifications have no setting (owner, 2026-11-22): an agent's reply notifies while the window is closed or in the background, and an agent that stops answering always notifies. Next candidate (D in the review): show your personal space as Personal instead of a team of one.

## Context
The old Backup/Cloud page mixed your account with the team, and the switcher dropdown added a second place to manage teams.

## Why
Teams are the product now; personal settings and team settings confused each other on one page. Switching lives on the Team tab so the sidebar stays clean.

## Consequences
Row buttons on these tabs are transparent: ghost for normal actions, danger (red text) for destructive ones; only the main action is solid. Create a team went away with the switcher. Old links (`/settings/backup`, `/settings/cloud`, `/settings/devices`) still open the right tab through `MOVED` in `settings-view.tsx`.
