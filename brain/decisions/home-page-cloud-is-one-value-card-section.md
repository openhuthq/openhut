---
status: superseded
---
# The home page shows OpenHut Cloud as one section of value cards

Superseded by sign-in-first (2026-11-23): the section was already dropped from the home page on 2026-11-22, and OpenHut Cloud is no longer optional.

## Decision
openhut.dev has one OpenHut Cloud section ("Secure cloud", owner 2026-11-22; was "Your agents, shared and safe"), between "Where your agents live" and "How OpenHut compares": three value cards in the security page's card style, outcomes not mechanisms (owner, 2026-11-22: "name the outcome, not every way you can recover"): End-to-end encrypted (the differentiator, first), Shared agents, Backups. Titles are terms people know, each with a short phrase under it, not sentences (skill `openhut-copywriting`). Recovery kit, Touch ID and "only your team" are details for /security, small pixel pictures or demos, then "OpenHut Cloud is optional." The subtitle ends in "end-to-end encrypted." and in an underlined "Read more" to /security; the "Locked with standards the world trusts" call to action with its buttons is gone (owner, 2026-11-22). The card art is calm pixel scenes in hero-band's style with no faces (beach terrace with two laptops, a stone vault on an island, a sealed envelope and key, a plain cloud with a padlock); the earlier character and pink-cloud art read as childish. No separate security section on the home page.

## Context
Tried first as three big animated scenes with full-width pixel art; the owner dropped them on 2026-11-22 for value cards. Reviewed by four independent reviewers (accuracy, design, copy, speed) until all had zero comments.

## Why
Security has its own page and the home page already covers sandboxes and keys; a second section would repeat it. Cards say outcomes at a glance, with the mechanism one click away.

## Consequences
New cloud claims go into a card only if they pass the accuracy rules in openhut-site.md. The section's pill says "In beta" until 0.5.0 is stable; change it then.
