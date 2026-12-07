import assert from 'node:assert/strict'
import { test } from 'node:test'
import { plugins } from '../../src/core/plugins.ts'
import { GENERIC, ownTools, readSkill, skillIndex, toolsOf } from '../../src/core/skills.ts'

test('every plugin with tools is a skill', () => {
  const bare = plugins().filter((plugin) => plugin.name !== 'asks' && !plugin.skill && toolsOf({ plugin }).length)
  assert.deepEqual(bare.map((plugin) => plugin.name), [])
})

test('read_skill serves a plugin\'s guidance and its tools\' full descriptions from the server, never their schemas', () => {
  const skill = readSkill(' OpenHut-Artifacts ')
  assert.match(skill, /^# openhut-artifacts\n\nPublish web pages.* Tools: publish_artifact, read_artifact, list_artifacts, share_artifact\.\n/)
  assert.match(skill, /Use publish_artifact for standalone pages/)
  assert.ok(skill.includes(`### publish_artifact\n\n${ownTools().get('publish_artifact')!.tool.description}`))
  assert.doesNotMatch(skill, /"type":|maxLength/)
  assert.match(readSkill('openhut-cards'), /### send_card[\s\S]+approves it in OpenHut first|### send_card[\s\S]+They answer in OpenHut first/)
  assert.match(readSkill('openhut-nope'), /^No skill named openhut-nope\. Pick one of: openhut-chat, /)
})

test('every OpenHut tool but the generic ones runs through call_tool, and the index names every skill', () => {
  const own = ownTools()
  for (const name of ['publish_artifact', 'send_card', 'update_thread', 'post_message']) assert.ok(own.has(name), name)
  assert.ok(![...GENERIC].some((name) => own.has(name)))
  for (const plugin of plugins().filter((each) => each.skill)) assert.match(skillIndex(), new RegExp(`\n- openhut-${plugin.name}: `))
  assert.match(skillIndex(), /Read one with read_skill/)
})
