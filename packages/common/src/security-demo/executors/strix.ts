import { review } from './review.ts'

// Only field names appear in the sample, never customer data.
const customer = ['Name', 'Order number', 'Date', 'Total']
const staffOnly = 'Staff notes'
const original = [...customer, staffOnly]
const revised = { csv: ['Name', 'Order number', 'Date', 'Total'], staff: original }

function verify() {
  const { csv, staff } = revised
  return [
    { label: 'Customer file', result: `${csv.length} approved fields`, passed: csv.length === customer.length && customer.every(field => csv.includes(field)) },
    { label: 'Staff view', result: 'Private notes still visible', passed: staff.includes(staffOnly) },
  ] as const
}

export function strix() {
  const extra = original.filter(field => !customer.includes(field))
  return review({
    name: 'Strix', title: 'A change before merge', subject: 'Customer exports',
    question: 'Can we ship the new CSV export in pull request #418?',
    brief: 'I’ll ask Strix to review the export change. I’ll compare what customers should receive with the fields in the sample file.',
    scope: 'Pull request #418 · Sample export',
    deliverable: 'Field comparison and a proposed fix',
    ticket: 'SEC-28', owner: 'Leo', team: 'Reports', repo: 'acme/reports', branch: 'fix/customer-export', draft: '#432',
    finding: {
      title: 'Private field in customer CSV',
      summary: 'I’d hold #418. The customer view hides staff notes, but the CSV includes them. A customer could read our internal comments.',
      impact: 'All 12 sample orders include the private column.',
      comparison: [['Customer view', `${customer.length} visible fields`], ['CSV file', `${original.length} exported fields`]],
      details: `Approved fields include ${customer.join(', ')}. The sample includes an extra column called “${extra.join(', ')}”.`,
    },
    fix: {
      title: 'Keep staff notes out of exports',
      summary: 'Codex changed the export to include only customer fields. It also added a test that checks the exact column names in a downloaded file.',
      before: 'All report fields', after: 'Only customer fields', tests: 24,
      details: 'The patch changes only the customer export. Staff views and existing customer records are unchanged.',
    },
    verify,
    coverage: 'Sample CSV and staff view · Test build',
    decision: 'The sample export now contains only the four customer fields. Staff notes still appear in the team view. Leo can review the fix before merging #418.',
    remaining: 'Review the patch alongside #418.',
    rollout: {
      build: 'Reports · Build 902 · Includes #418',
      summary: 'Leo approved the patch and the team shipped the updated export. The post-release sample contained just the four approved columns. Staff notes stayed private.',
      evidence: '4 approved fields · 0 private fields · Staff view unchanged',
    },
  })
}
