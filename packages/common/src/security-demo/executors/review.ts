type Row = [label: string, value: string, passed?: boolean]
type Check = { label: string; result: string; passed: boolean }
type Evidence = { timeline?: Row[]; comparison?: Row[] }
type Scenario = {
  name: string; title: string; subject: string; question: string; brief: string; scope: string; deliverable: string
  ticket: string; owner: string; team: string; repo: string; branch: string; draft: string
  finding: Evidence & { title: string; summary: string; impact: string; details: string }
  fix: { title: string; summary: string; before: string; after: string; tests: number; details: string }
  verify: () => readonly [Check, Check]
  coverage: string; decision: string; remaining: string
  rollout: { build: string; summary: string; evidence: string }
}

type Action = 'delegate' | 'fix' | 'reviewPush' | 'pause' | 'approve' | 'retry' | 'partial' | 'decide' | 'block' | 'hold' | 'send' | 'rollout'
type Scene = Evidence & {
  step: 'Ask' | 'Finding' | 'Fix' | 'Approval' | 'Recheck' | 'Decision' | 'Summary'
  prompt: string
  reply: string
  icon: string
  title: string
  status: string
  tone?: 'grey' | 'green'
  rows: Row[]
  details?: string
  event: string
  choices: Partial<Record<Action, string>>
}

// Each mock has its own history. A state can only be entered through a choice
// on the current card. Reading earlier cards never advances the review.
export function review(source: Scenario) {
  const { name, title, subject, question, finding, fix, ticket, owner, team, repo, draft, rollout } = source
  const reviewer = `${owner} · ${team}`
  const history: { action: Action | 'start'; scene: Scene }[] = []

  function scene(action: Action | 'start'): Scene {
    switch (action) {
      case 'start': return {
        step: 'Ask', prompt: question, reply: source.brief, icon: name,
        title: `${name} · ${subject}`, status: 'Proposed task · Sample assessment', tone: 'grey',
        rows: [['Scope', source.scope], ['Deliverable', source.deliverable]],
        details: 'This demo plays back a fictional result. No tools run. Release asks before sharing a code change.',
        event: `You asked about ${subject.toLowerCase()}.`,
        choices: { delegate: `Delegate to ${name}` },
      }
      case 'delegate': return {
        step: 'Finding', prompt: question, reply: finding.summary, icon: name,
        title: finding.title, status: `${name} · High priority · ${ticket}`,
        timeline: finding.timeline, comparison: finding.comparison,
        rows: [['Impact', finding.impact], ['Owner', reviewer]], details: finding.details,
        event: `${name} returned a sample finding.`, choices: { fix: 'Ask Codex to fix' },
      }
      case 'fix': return {
        step: 'Fix', prompt: 'Prepare a fix and a regression test. Keep the change local.', reply: fix.summary, icon: 'code',
        title: fix.title, status: `Codex · Local draft · ${repo}`, tone: 'green',
        comparison: [['Before', fix.before], ['After', fix.after]],
        rows: [['Regression test', 'Failed before the fix, passed after', true], ['Existing tests', `${fix.tests} passed`, true], ['GitHub', 'No branch pushed']],
        details: fix.details, event: 'Codex prepared a local patch.', choices: { reviewPush: 'Review push' },
      }
      case 'reviewPush': return {
        step: 'Approval', prompt: 'Show me what you want to push.', icon: 'lock',
        reply: `Approving lets Release push to this repository for ten minutes. I’ll open a draft pull request for ${owner}. Nothing will merge or deploy.`,
        title: 'Allow GitHub push?', status: 'Needs you · Demo permission',
        rows: [['Repository', repo], ['Planned branch', source.branch], ['Permission', 'Push branches · This repository · 10 minutes'], ['Reviewer', reviewer]],
        event: 'Release requested permission to push.', choices: { approve: 'Allow once', pause: 'Keep local' },
      }
      case 'pause': return {
        step: 'Approval', prompt: 'Keep the draft local.', reply: 'No branch was pushed. The release is on hold.', icon: 'pause',
        title: 'Waiting for your decision', status: `Paused · ${ticket}`,
        rows: [['Saved work', fix.title], ['Next step', 'Review the branch when you’re ready.']],
        event: 'You kept the draft local.', choices: { reviewPush: 'Review again' },
      }
      case 'partial':
      case 'approve':
      case 'retry': {
        const checks = source.verify()
        const complete = action !== 'partial' && checks.every(check => check.passed)
        const first = action === 'approve'
        return {
          step: 'Recheck', prompt: 'Check the draft before we make a decision.', icon: name,
          reply: complete ? `Draft ${draft} is open. ${name} confirmed both checks on the proposed change.` : 'I can’t confirm both checks. I’ll keep the release on hold.',
          title: 'Check the proposed fix', status: `${name} · ${complete ? 'Both checks passed' : 'Incomplete'} · Draft ${draft}`,
          tone: complete ? 'green' : undefined,
          rows: [...checks.map(({ label, result, passed }, i): Row =>
            action === 'partial' && i === 1 ? [label, 'No result yet'] : [label, passed ? result : 'Check failed', passed]),
            ['Coverage', source.coverage]],
          event: first ? `You approved a push. Draft ${draft} opened.` : complete ? 'Both checks passed.' : 'Verification is incomplete.',
          choices: complete ? { decide: 'Review decision', partial: 'Try incomplete result' } : { retry: 'Recheck', block: 'Keep on hold' },
        }
      }
      case 'decide':
      case 'block': {
        const blocked = action === 'block'
        return {
          step: 'Decision', prompt: 'What’s left before we ship?', icon: blocked ? 'pause' : 'ok',
          reply: blocked ? `I recommend holding the release until ${owner} provides the remaining evidence.` : source.decision,
          title: blocked ? 'Keep the release on hold' : 'Fix ready for review', status: `Release · ${ticket}`,
          tone: blocked ? undefined : 'green',
          rows: [['Draft', `${repo} ${draft}`], ['Reviewer', reviewer], ['Remaining work', blocked ? 'Complete both checks and review the draft.' : source.remaining], ['Production', 'No changes deployed']],
          event: blocked ? 'Verification is incomplete.' : 'Both checks passed on the draft.',
          choices: blocked ? { hold: 'Record hold', retry: 'Recheck' } : { send: 'Send for review', hold: 'Keep on hold' },
        }
      }
      case 'hold':
      case 'send': {
        const held = action === 'hold'
        const missing = history.at(-1)?.action === 'block'
        return {
          step: 'Summary', prompt: held ? 'Keep this release on hold.' : 'Send the fix and the evidence to the reviewer.',
          reply: held ? `I recorded the hold on ${ticket}. The draft stays open and ${owner} owns the follow-up. Nothing has shipped.`
            : `I sent ${owner} the draft and both check results. The finding stays open until the team reviews the change and verifies the rollout.`,
          icon: held ? 'pause' : 'ok', title: held ? 'Release on hold' : 'Review requested', status: `${ticket} · ${reviewer}`,
          tone: held ? undefined : 'green',
          rows: [['Finding', finding.title], ['Draft', `${repo} ${draft} · Unmerged`], ['Verification', missing ? 'Incomplete' : '2 of 2 checks passed on the test build'], ['Next step', missing ? 'Obtain the missing check.' : source.remaining]],
          event: held ? 'You recorded a release hold.' : `You requested a review from ${owner}.`,
          choices: held ? { retry: 'Return to checks' } : { rollout: 'See rollout result' },
        }
      }
      case 'rollout': return {
        step: 'Summary', prompt: 'Has the team verified the fix after rollout?', reply: rollout.summary, icon: 'ok',
        title: 'Finding closed', status: `${ticket} · Verified after rollout`, tone: 'green',
        rows: [['Review', `${reviewer} · Approved ${draft}`], ['Rollout', rollout.build], ['Evidence', rollout.evidence], ['Record', `${ticket} closed`]],
        event: `${owner} approved ${draft}. The team verified the rollout and closed ${ticket}.`, choices: {},
      }
    }
  }

  history.push({ action: 'start', scene: scene('start') })
  return {
    name, title, subject,
    view: () => history.map(({ scene }) => structuredClone(scene)),
    act(choice: string) {
      if (!Object.hasOwn(history.at(-1)!.scene.choices, choice)) throw new Error(`Unavailable choice: ${choice}`)
      const action = choice as Action
      history.push({ action, scene: scene(action) })
    },
  }
}
