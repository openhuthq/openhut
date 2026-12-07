---
name: openhut-separate-instances
description: Run several OpenHut instances that don't interfere (two people, two accounts, a fresh install) to test flows like invitations, joining a team or approving a new computer. Uses box for real Linux machines, or isolated dev copies on the Mac for quick checks.
---
Use this when a test needs more than one OpenHut: an invite from one person to another, a second computer asking for access, a fresh install that has never seen your account. Two copies on one Mac share ports, the Keychain item and the data folder unless you separate them, and they get confused fast. Prefer boxes for anything that should look like a second person's computer.

## Real separate machines with box

`box` gives each agent its own Linux VM (x64 Ubuntu 24.04, Docker, passwordless `sudo`), reachable as `<env>-<name>.box` over SSH and on the tailnet under the same name.

1. Make one machine per person or computer: `box new -e activepieces -n openhut-sara`. It opens Claude in `~/.box/activepieces/openhut-sara/`; you can quit Claude, the machine stays.
2. Keep it awake for the test: `box awake activepieces-openhut-sara 1`. A fresh VM sleeps after about 15 minutes and once rebooted mid-install.
3. Boxes ship Node 20; OpenHut needs 22.18+. Set it up once (about 3 minutes): `ssh <name>.box 'curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs'`.
4. Run commands on it: `ssh activepieces-openhut-sara.box '…'`. Long-running things go in the background with `nohup … > /tmp/x.log 2>&1 &`.
5. Install what the test needs:
   - A runtime (a computer that runs agents): `ssh <name>.box 'curl -fsSL https://openhut.dev | sh'`, or add it from the app with Settings › Computers › Add a computer › Tailscale, since boxes are on the tailnet.
   - A second person: a second browser profile on the web App, signed in to another account.
6. Sign-ins: each person needs their own account. With real Google, use a second Google account in another browser profile. Without one, run the cloud with dev sign-in (below) and point every copy at it with `OPENHUT_CLOUD_URL`.
7. Clean up when done: `box rm activepieces-openhut-sara`.

## Quick copies on the Mac

For a fast check that doesn't need a second machine:

- Give each runtime its own data and ports: `OPENHUT_DATA=<empty folder> OPENHUT_GATEWAY_PORT=<free port>`, and each person their own browser profile.
- A local cloud with test accounts: `npm run dev` runs `private/api` with `DEV_SIGN_IN=1` (or `cd private/api && DEV_SIGN_IN=1 PORT=8790 API_URL=http://127.0.0.1:8790 node src/server.ts`), and the dev sign-in page lists the test emails.
- Don't use the owner's own dev data folder or kill their running app; only stop processes you started.
