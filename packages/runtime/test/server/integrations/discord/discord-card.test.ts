import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CardSpec } from '@openhut/common/cards/card.ts'
import { discordCard } from '../../../../src/server/integrations/discord/discord-card.ts'

const digest: CardSpec = { root: 'card', elements: {
  card: { type: 'Card', props: { title: 'Morning digest · Dec 1', subtitle: '4 things need someone.', brand: 'github' }, children: ['needs', 'broken', 'acts'] },
  needs: { type: 'Fields', props: {}, children: ['mo'] },
  mo: { type: 'Field', props: { label: 'Needs you', value: '@Mo OK the waitpoint fix\n@Ziyad pick a schema' } },
  broken: { type: 'Table', props: { headers: ['Check', 'Owner'], rows: [['DAST staging', 'CI Fixer'], ['Chat Evals', 'CI Fixer']] } },
  acts: { type: 'Actions', props: {}, children: ['ok', 'logs'] },
  ok: { type: 'Button', props: { id: 'ok', label: 'Approve' } },
  logs: { type: 'LinkButton', props: { label: 'Logs', url: 'https://ci.example.com/1' } },
} }

test('a card becomes one Discord embed: title, summary, a field per row, link buttons kept and other buttons as a reply line', () => {
  assert.deepEqual(discordCard(digest), {
    embeds: [{
      title: 'Morning digest · Dec 1',
      description: '4 things need someone.\n\nReply with: Approve',
      color: 0xe0915a,
      fields: [
        { name: 'Needs you', value: '@Mo OK the waitpoint fix\n@Ziyad pick a schema', inline: false },
        { name: 'DAST staging', value: 'Owner: CI Fixer', inline: true },
        { name: 'Chat Evals', value: 'Owner: CI Fixer', inline: true },
      ],
    }],
    components: [{ type: 1, components: [{ type: 2, style: 5, label: 'Logs', url: 'https://ci.example.com/1' }] }],
  })
})

test('a card past Discord\'s limits has no embed, so it is posted as text', () => {
  const rows = Array.from({ length: 30 }, (_, index) => [`row ${index}`, 'x'])
  assert.equal(discordCard({ root: 'card', elements: { card: { type: 'Card', props: { title: 'Big' }, children: ['t'] }, t: { type: 'Table', props: { headers: ['a', 'b'], rows } } } }), undefined)
  assert.equal(discordCard({ root: 'card', elements: { card: { type: 'Card', props: { title: 'Long' }, children: ['f'] }, f: { type: 'Fields', props: {}, children: ['v'] }, v: { type: 'Field', props: { label: 'Log', value: 'x'.repeat(1100) } } } }), undefined)
})
