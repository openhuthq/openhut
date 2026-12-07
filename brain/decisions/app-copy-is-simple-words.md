---
status: accepted
---
# App copy is simple words, not sentences

## Decision
In the app, titles, labels and benefits are short words or phrases ("Backups", "Every Mac", "Teams", "Private"), not sentences. One call to action per screen, in plain words ("Enable cloud"). A sentence appears only where a word can't carry it (a confirmation that lists what gets deleted, an error that says how to fix it).

## Context
Owner, 2026-11-22, reviewing the OpenHut Cloud guided setup: "We don't want to say sentences, we use simple words." Example: "Never lose your agents" became "Backups".

## Why
People scan settings; words read at a glance, sentences get skipped. It also keeps the fixed-size guided dialog calm.

## Consequences
Short must still be understood by anyone: "Private / Even from us" was rejected as cryptic; say "End-to-end encrypted / We can't read your data." Plain full words beat clever two-word labels.
New screens are written as labels first. Marketing pages follow the outcomes-not-technicals rule in openhut-site.md; the app goes further and drops sentences.
