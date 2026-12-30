import assert from 'node:assert/strict'
import { test } from 'node:test'
import { plugins } from '../../src/core/plugins.ts'
import { dispatch } from '../../src/core/tools.ts'
import { GENERIC, ownTools, readSkill, skillIndex, toolsOf } from '../../src/core/skills.ts'

test('every plugin with tools is a skill', () => {
  const bare = plugins().filter((plugin) => plugin.name !== 'asks' && !plugin.skill && toolsOf({ plugin }).length)
  assert.deepEqual(bare.map((plugin) => plugin.name), [])
})

test('read_skill serves a plugin\'s guidance and its tools\' full descriptions from the server, never their schemas', () => {
  const skill = readSkill({ name: ' OpenHut-Artifacts ' })
  assert.match(skill, /^# openhut-artifacts\n\nPublish web pages.* Tools: publish_artifact, read_artifact\.\n/)
  assert.match(skill, /Use publish_artifact for standalone pages/)
  assert.ok(skill.includes(`### publish_artifact\n\n${ownTools().get('publish_artifact')!.tool.description}`))
  assert.doesNotMatch(skill, /"type":|maxLength/)
  assert.match(readSkill({ name: 'openhut-cards' }), /### send_card[\s\S]+approves it in OpenHut first|### send_card[\s\S]+They answer in OpenHut first/)
  assert.match(readSkill({ name: 'openhut-nope' }), /^No skill named openhut-nope\. Pick one of: openhut-/)
})

test('publish_artifact points to the local design guide, served only on request', () => {
  const path = 'openhut-artifacts/DESIGN.md'
  const instruction = `call read_skill with name "${path}"`
  const skill = readSkill({ name: 'openhut-artifacts' })
  assert.ok(skill.split('## Tools')[0]!.includes(instruction))
  assert.ok(ownTools().get('publish_artifact')!.tool.description.includes(instruction))
  assert.match(readSkill({ name: path }), /name: Spacex-Inspired-design-analysis/)
  assert.doesNotMatch(skill, /Spacex-Inspired-design-analysis/)
  assert.match(readSkill({ name: 'openhut-artifacts/../DESIGN.md' }), /^No skill named/)
})

test('the skill for making apps names guides for server code and design that open, and says how to draw the icon', () => {
  const skill = readSkill({ name: 'openhut-apps' }).split('## Tools')[0]!
  const [server = '', design = ''] = [...skill.matchAll(/call read_skill with name "([^"]+)"/gi)].map(([, name]) => readSkill({ name: name! }))
  assert.match(server, /export class App extends DurableObject/)
  assert.match(design, /^---\nversion/)
  assert.match(skill, /one solid colour.+No gradients/s)
})

test('every OpenHut tool but the generic ones runs through call_tool, and the index names every skill', () => {
  const own = ownTools()
  for (const name of ['publish_artifact', 'send_card', 'update_thread', 'post_message']) assert.ok(own.has(name), name)
  assert.ok(![...GENERIC].some((name) => own.has(name)))
  for (const plugin of plugins().filter((each) => each.skill)) assert.match(skillIndex(), new RegExp(`\n- openhut-${plugin.name}: `))
  assert.match(skillIndex(), /Read one with read_skill/)
})

test('a plain ask for a checklist leads a bot to the apps skill, which covers building, changing and handing it over', () => {
  assert.match(skillIndex(), /\n- openhut-apps: How to make an app for your team, like a checklist/)
  const guide = readSkill({ name: 'openhut-apps' })
  for (const rule of [/self-contained index\.html/, /publish_artifact with from/, /call read_artifact with its artifact ID and to/, /ver to request_publish/, /card under your reply that shows the draft and has its Publish button/, /call request_publish again with the newest ver/, /admin publishes the app and picks who can open it/]) assert.match(guide, rule)
})

test('no bot can list, create, change or delete other bots', () => {
  const own = ownTools()
  for (const name of ['bot', 'agent', 'create_bot', 'update_bot', 'delete_bot']) assert.ok(!own.has(name), name)
  assert.doesNotMatch(skillIndex(), /openhut-hut/)
})

test('a generic tool named in call_tool runs, instead of being refused as an app the bot lacks', async () => {
  const call = dispatch.tools!.call_tool!
  const answer = await call.run({ description: 'Check how publishing works', name: 'read_skill', arguments: { name: 'openhut-artifacts' } }, { bot: { id: 'ag_none' } as never, origin: undefined })
  assert.match(String(answer), /^# openhut-artifacts/)
})
