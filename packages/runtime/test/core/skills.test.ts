import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EGGHEAD } from '@openhut/common/bots/profiles.ts'
import { plugins, pluginsFor } from '../../src/core/plugins.ts'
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

test('every OpenHut tool but the generic ones runs through call_tool, and the index names every skill', () => {
  const own = ownTools()
  for (const name of ['publish_artifact', 'send_card', 'update_thread', 'post_message']) assert.ok(own.has(name), name)
  assert.ok(![...GENERIC].some((name) => own.has(name)))
  for (const plugin of plugins().filter((each) => each.skill)) assert.match(skillIndex(), new RegExp(`\n- openhut-${plugin.name}: `))
  assert.match(skillIndex(), /Read one with read_skill/)
})

test('only Hut gets the hut skill: asking, creating and changing other bots', () => {
  const mine = ownTools(pluginsFor({ profile: EGGHEAD.profile }))
  const others = ownTools(pluginsFor({ profile: null }))
  for (const name of ['bot', 'agent']) {
    assert.ok(mine.has(name), name)
    assert.ok(!others.has(name), name)
  }
  assert.equal(mine.get('agent')?.tool, mine.get('bot')?.tool, 'a bot that calls the old bot tool reaches bot')
  assert.doesNotMatch(readSkill({ name: 'openhut-hut', list: pluginsFor({ profile: EGGHEAD.profile }) }), /\bagent\b/)
  assert.match(skillIndex(pluginsFor({ profile: EGGHEAD.profile })), /\n- openhut-hut: /)
  assert.doesNotMatch(skillIndex(pluginsFor({ profile: null })), /openhut-hut/)
  assert.match(readSkill({ name: 'openhut-hut', list: pluginsFor({ profile: null }) }), /^No skill named openhut-hut/)
})
