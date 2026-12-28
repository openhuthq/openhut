import { review } from './review.ts'

// Fictional snapshots from two apps. Removing a member and ending a direct
// share are separate events in this example.
const directory = [
  { id: 'guest', member: false },
  { id: 'teammate', member: true },
] as const
const original = { guest: 3, teammate: 3 }
const revised = { guest: 0, teammate: 3 }

function compare(shares: typeof original) {
  return directory.map(({ id, member }) => {
    const count = shares[id]
    return { member, count, matches: member === (count > 0) }
  })
}

export function decepticon() {
  const exposed = compare(original).filter(person => !person.member && !person.matches)
  const reports = exposed.reduce((total, person) => total + person.count, 0)
  return review({
    name: 'Decepticon', title: 'Access across apps', subject: 'Contractor offboarding',
    question: 'When a contractor leaves, do they lose access to our client reports?',
    brief: 'I’ll ask Decepticon to compare the team directory with the reports app. I’ll flag any access that remained after offboarding.',
    scope: 'Team directory and client reports · Demo team',
    deliverable: 'Access history, impact and a proposed fix',
    ticket: 'SEC-27', owner: 'Maya', team: 'Identity', repo: 'acme/access', branch: 'fix/end-report-access', draft: '#431',
    finding: {
      title: 'Access remained after removal',
      summary: 'A former contractor can still read client reports. Removing them from the team ended their membership, but a separate sharing permission stayed active.',
      impact: `${reports} sample reports remain visible to a former contractor.`,
      timeline: [['9:00 · Directory', 'Removed'], ['9:02 · Reports', 'Still shared'], ['9:04 · Review', 'Access confirmed']],
      details: 'Each app showed a valid state on its own. Comparing the two records exposed the gap. No client files appear in the sample.',
    },
    fix: {
      title: 'End report access on removal',
      summary: 'Codex updated offboarding to end direct report shares as well as team membership. The test covers both a former contractor and a current teammate.',
      before: 'Team membership ends', after: 'Membership and shares end', tests: 18,
      details: 'The change covers future removals. The identity team still needs to review existing shares.',
    },
    verify() {
      const [guest, teammate] = compare(revised)
      return [
        { label: 'Former contractor', result: 'No report access', passed: guest.matches },
        { label: 'Current teammate', result: 'Retains access', passed: teammate.matches },
      ]
    },
    coverage: 'Two sample accounts · Test build',
    decision: 'The former contractor lost report access and the current teammate kept it. Maya still needs to review existing shares before rollout.',
    remaining: 'Audit existing shares and review the patch.',
    rollout: {
      build: 'Access service · Build 812',
      summary: 'Maya reviewed the existing shares and removed three outdated ones. After rollout, the former contractor had no access and a current teammate could still open the reports.',
      evidence: 'No outdated shares remain. Both access checks passed.',
    },
  })
}
