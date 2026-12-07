---
status: accepted
---
# OpenHut website positioning

## Decision
Owner, 2026-11-13, while reviewing the marketing mock (https://claude.ai/artifact/33jiDuCi5RNsCLtJXsca21):
- The headline is "Build, manage & share agents with your team" (what the person building agents gets; from a customer call, where he was already hacking several agents onto one machine). Under it, one short line: "Self-improving agents in Slack and WhatsApp, on your own server." Then: collaboration ("Meet your team where they work"), "Self-improving", "Powered by Hermes", one agent per job, every agent in its own sandbox, "Usage & cost", bring your own Claude plan, and the install command. Section headings are plain words where a sentence ran long (owner, later the same day).
- The three pillars (access, compute, data) are not the page structure. Compute is just "your machine" and is not sold on its own.
- Self-improving is the headline benefit. Hermes gets its own section, "Powered by Hermes", right after "Self-improving" (owner, 2026-11-15): people trust Hermes, so naming it borrows that trust. It is one compact piece (owner, 2026-11-15, after a bigger Slack → sandbox → gateway diagram felt like too much): the real Hermes logo (the Nous girl, `public/hermes.svg`, from the hermes-agent repo) and its powers inside a thick gVisor wall, with things a tricked agent tries (read server files, break out, peek at another agent, grab the database password) bouncing off it. The message: Hermes is the agent teams trust, OpenHut seals it.
- Layout follows gumloop.com, type and hero follow capy.ai (Bebas Neue headings, IBM Plex Mono copy, a real product interaction in the hero): a headline and one rich, interactive component per section. No header, FAQ or "book a call". The collaboration section copies Gumloop's pinned-heading scroll through channels. No enterprise section or wording.
- Owner, 2026-11-18: "Powered by Hermes" / "Sealed and scoped" is replaced by an architecture section (one app, an Agent Runtime per computer, sandboxed Hermes, a Gateway that holds the keys). Hermes is still named there.
- Owner, 2026-11-17: the hero is now an interactive replica of the desktop app, with the downloads around it, and the page takes the app's calm type (Inter, sentence case) instead of Bebas Neue and IBM Plex Mono. Details in `brain/openhut-site.md`.
- Owner, 2026-12-07: OpenHut is sold as **company agents**, set against **personal agents** (Meta's Muse, OpenAI's Dots), which work for one person. Company agents own a team's ongoing work (the "own outcomes" framing Devin uses) and leave decisions to people. Hero: "Your [support / billing / pipeline / inbox / on-call] runs itself now" (rotating words must be singular), then "Company agents keep the everyday operations running, so your team can think about what matters." A comparison section right after the hero shows the Muse and Dots logos against a Chief of Staff plus four team agents with real numbers. Self-improving is no longer its own section: it lives in the Slack mock as a correction answered with "Saved to memory". Less text, more visuals.
- Primary colour is black. Colour comes from the creature avatars. The mascot is a hut with a thatched yellow roof, a face, an open door and a red flag.
- The avatars are the product's own generator (`packages/desktop/src/renderer/src/components/avatar.tsx`), extended with more colours, faces and costumes, and used across the whole page.

## Context
The first mock led with the three pillars from two customer calls and offered a colour picker. The owner called it "far from being good" and redirected it over several messages.

## Why
The buyer self-hosts on one server and cares about the team using the agents, not about infrastructure layers.

## Consequences
- Copy stays short and plain: the owner rejects "yapping".
- No tabs inside cards; make the component itself interactive.
- Characters must really move (blink, look, talk, hop). An image floating up and down is rejected as cheap.
- Mock chat apps must look current; a desktop WhatsApp clone was rejected as dated.
- Per-column data access is not claimed: the OpenHut brain only supports read-only grants per connection.
