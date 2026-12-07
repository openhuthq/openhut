---
status: accepted
---
# Settings › Updates is two rows

## Decision
Settings › Updates (desktop only) is rows in General's Row style: the version with a short status and one action in the same row (Check for updates, Restart now, Retry with a small Download link). The "Try new features early" switch (`betaUpdates`) was removed with the beta channel on 2026-11-25. No cards and no radio group on that page. The sidebar update card stays as the reminder people see without opening Settings. (The "Encryption code" row that once sat at the bottom of Settings › Cloud was removed on 2026-11-22; see `cloud-setup-lives-in-settings.md` (there is no Cloud page any more).)

## Context
A first version had the update card inside the page and a Stable/Beta radio choice. The owner rejected it on 2026-11-22: "card inside card", too much for one decision.

## Why
One row per thing, one action per row, a switch for an on/off choice. The vault hash on General read as an error to normal users; it belongs with the cloud's encryption.

## Consequences
New settings pages follow the same rule: rows and switches, no nested cards.
