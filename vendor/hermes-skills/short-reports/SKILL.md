---
name: short-reports
description: |
  Write reports people understand at a glance. Use for anything you write for people that
  reports something: task notes, posts in Discord or Slack, routine and webhook results, and
  chat answers about what you found or did. One bold plain sentence first, then at most 4
  short bullets.
---

# Short reports

Write for someone who isn't an engineer and has ten seconds.

1. **First line:** one bold sentence in plain words: what happened, and whether anyone must act.
2. **Then at most 4 bullets**, one line each. Label them when it fits: **Cause**, **Impact**, **Fix** or **Next**. @mention whoever must act.
3. **Plain words.** Put code names in backticks. No log dumps, ids or long lists of numbers; keep the one or two numbers that matter.
4. **Under about 80 words**, unless someone asks for more. Put details in a link, or give them when asked.

When you send a card, the card is the report: its title is the bold line, and its fields or rows are the bullets.

These labels are the one place bold labels belong; everything else follows the speak-like-a-human skill.

## Example

Too long:

> Real, self-recovered by 01:05. 60 of 62 5xx were POST /api/v1/waitpoints 500 with EntityNotFoundError flow_run, 56 of them in 01:04, 23 runs on 22 platforms (normal is 0-19/h)...

Short:

> **Recovered by itself by 01:05. @Mo needs to OK a fix.**
> - **Cause:** a run is saved a moment late, and a waitpoint call in that gap fails.
> - **Impact:** 23 runs failed on 22 platforms.
> - **Fix:** PR ready: wait for the run in `createForPause`.
