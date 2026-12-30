import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BARE_PATH, replaceMedia } from '../../src/threads/home.ts'

test('a file linked as sandbox:/… opens like any other file in the bot\'s home', () => {
  const said = '[Read the script](sandbox:/opt/data/home/films/script.md) and [the cut](sandbox:~/cut.mp4), not [this](sandbox:/mnt/data/x.md).'
  assert.equal(replaceMedia(said, String), '[Read the script](/opt/data/home/films/script.md) and [the cut](~/cut.mp4), not [this](sandbox:/mnt/data/x.md).')
  assert.deepEqual(said.match(BARE_PATH), ['/opt/data/home/films/script.md', '~/cut.mp4'])
})
