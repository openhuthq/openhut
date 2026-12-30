import { test } from 'node:test'
import assert from 'node:assert/strict'
import { attachmentBatch, carriedOnce, fileLines, filesIn, hasInlineVideo, mediaTypeOf, playable, unplayable, fileNames, filesNamedIn, linkHomeFiles, type MdNode } from '../../../src/features/threads/files.ts'
import { homePathsIn, MAX_FILE_BYTES, MAX_FILES } from '@openhut/common/threads/thread.ts'

test('finds bare home paths with an extension in plain text, without trailing punctuation', () => {
  const text = [
    'I saved it to /opt/data/home/report.csv.',
    'Also ~/out/summary.md, and (see /opt/data/home/archive.tar.gz)',
    'The chart is at "/opt/data/home/chart.png"; done!',
    'Saved /opt/data/home/report.csv again.',
  ].join('\n')
  assert.deepEqual(homePathsIn(text), ['/opt/data/home/report.csv', '~/out/summary.md', '/opt/data/home/archive.tar.gz', '/opt/data/home/chart.png'])
})

test('ignores folders, paths outside the home, traversal, URLs and paths glued to other text', () => {
  const text = [
    'Your files live in /opt/data/home/projects and ~/notes/',
    'Not these: /etc/passwd, /opt/data/.env, /opt/data/home/../.env, ~/../config.yaml',
    'https://example.com/opt/data/home/x.csv and foo/opt/data/home/y.csv and `/opt/data/home/z.csv`',
    'Version 1.2 of ~ is fine, ~/.',
  ].join('\n')
  assert.deepEqual(homePathsIn(text), [])
})

test('only paths found in the home become links, and text inside links or code stays as it is', () => {
  const tree: MdNode = { type: 'root', children: [
    { type: 'paragraph', children: [{ type: 'text', value: 'Saved /opt/data/home/a.csv and /opt/data/home/missing.csv.' }] },
    { type: 'paragraph', children: [{ type: 'link', url: 'https://x.test', children: [{ type: 'text', value: '/opt/data/home/a.csv' }] }] },
    { type: 'code', value: '/opt/data/home/a.csv' },
  ] }
  linkHomeFiles(new Set(['/opt/data/home/a.csv']))()(tree)
  assert.deepEqual(tree.children?.[0].children, [
    { type: 'text', value: 'Saved ' },
    { type: 'link', url: '/opt/data/home/a.csv', href: '/opt/data/home/a.csv', children: [{ type: 'text', value: '/opt/data/home/a.csv' }] },
    { type: 'text', value: ' and /opt/data/home/missing.csv.' },
  ])
  assert.deepEqual(tree.children?.[1].children, [{ type: 'link', url: 'https://x.test', children: [{ type: 'text', value: '/opt/data/home/a.csv' }] }])
  assert.deepEqual(tree.children?.[2], { type: 'code', value: '/opt/data/home/a.csv' })
})

test('a file named mid-sentence shows its name, and its card moves to a line of its own', () => {
  const card = { type: 'inlineCode', value: '/opt/data/home/out.zip' }
  const tree: MdNode = { type: 'root', children: [
    { type: 'paragraph', children: [{ type: 'text', value: 'Download ' }, card, { type: 'text', value: ', unzip it.' }] },
    { type: 'paragraph', children: [{ type: 'inlineCode', value: '/opt/data/home/alone.png' }] },
  ] }
  fileLines(() => true)()(tree)
  assert.deepEqual(tree.children, [
    { type: 'paragraph', children: [{ type: 'text', value: 'Download ' }, { type: 'inlineCode', value: 'out.zip' }, { type: 'text', value: ', unzip it.' }] },
    { type: 'paragraph', children: [card] },
    { type: 'paragraph', children: [{ type: 'inlineCode', value: '/opt/data/home/alone.png' }] },
  ])
})

test('a file named twice in a reply gets one card', () => {
  const shows = (path: string) => path !== '~/other.png'
  const text = '![Moons](/opt/data/home/moons.png)\n\n- `~/moons.png`\n- [the chart](~/moons.png)\n- `~/other.png` and `~/other.png`\n\n```\n`~/moons.png`\n```\n\n| `~/moons.png` |\n\n![Moons](~/moons.png)'
  assert.equal(carriedOnce({ text, shows }), '![Moons](/opt/data/home/moons.png)\n\n- `moons.png`\n- the chart\n- `~/other.png` and `~/other.png`\n\n```\n`~/moons.png`\n```\n\n| `~/moons.png` |\n\n')
})

test('a path that is not one of the bot’s files stays as it was written', () => {
  const sentence = () => ({ type: 'paragraph', children: [{ type: 'text', value: 'Save it in ' }, { type: 'inlineCode', value: '~/.pgpass' }] })
  const tree: MdNode = { type: 'root', children: [sentence()] }
  fileLines((path) => path !== '~/.pgpass')()(tree)
  assert.deepEqual(tree.children, [sentence()])
})

test('a linked file keeps the words of its link in the sentence', () => {
  const link = { type: 'link', url: '/opt/data/home/a.md', children: [{ type: 'text', value: 'Read the script' }] }
  const tree: MdNode = { type: 'root', children: [{ type: 'paragraph', children: [link, { type: 'text', value: ' first.' }] }] }
  fileLines(() => true)()(tree)
  assert.deepEqual(tree.children, [{ type: 'paragraph', children: [{ type: 'text', value: 'Read the script' }, { type: 'text', value: ' first.' }] }, { type: 'paragraph', children: [link] }])
})

test('in a list without blank lines the card stays in the same paragraph, which is drawn as one run of text', () => {
  const card = { type: 'inlineCode', value: '/opt/data/home/out.zip' }
  const list = (loose: boolean): MdNode => ({ type: 'list', loose, items: [{ type: 'listItem', children: [{ type: 'paragraph', children: [{ type: 'text', value: 'Download ' }, card] }] }] })
  const counts = [false, true].map((loose) => {
    const tree = { type: 'root', children: [list(loose)] }
    fileLines(() => true)()(tree)
    return tree.children[0].items?.[0].children?.map((each) => each.children?.length)
  })
  assert.deepEqual(counts, [[3], [2, 1]])
})

test('a sentence that only introduces a file leaves the name to its card', () => {
  const card = { type: 'inlineCode', value: '/opt/data/home/a.py' }
  const tree: MdNode = { type: 'root', children: [{ type: 'paragraph', children: [{ type: 'text', value: 'The script is here: ' }, card] }] }
  fileLines(() => true)()(tree)
  assert.deepEqual(tree.children, [{ type: 'paragraph', children: [{ type: 'text', value: 'The script is here: ' }] }, { type: 'paragraph', children: [card] }])
})

test('a file keeps its name where the card would lose it: a link with its own words, or two files in one sentence', () => {
  const words = (...children: MdNode[]) => {
    const tree: MdNode = { type: 'root', children: [{ type: 'paragraph', children }] }
    fileLines(() => true)()(tree)
    return tree.children?.[0].children?.map((each) => each.value ?? each.children?.[0].value).join('')
  }
  assert.equal(words({ type: 'text', value: 'Report: ' }, { type: 'link', url: '/opt/data/home/q3.pdf', children: [{ type: 'text', value: 'Third quarter' }] }), 'Report: Third quarter')
  assert.equal(words({ type: 'text', value: 'Before: ' }, { type: 'inlineCode', value: '/opt/data/home/a.png' }, { type: 'text', value: ' and after: ' }, { type: 'inlineCode', value: '/opt/data/home/b.png' }), 'Before: a.png and after: b.png')
})

test('files that open a list stand alone, without a bullet beside each card', () => {
  const said = (...children: MdNode[]): MdNode => ({ type: 'listItem', children: [{ type: 'paragraph', children }] })
  const files = ['a.py', 'b.py'].map((name) => said({ type: 'inlineCode', value: `/opt/data/home/${name}` }))
  const words = said({ type: 'text', value: '/opt/da' })
  const shapeOf = (list: MdNode) => {
    const tree: MdNode = { type: 'root', children: [list] }
    fileLines(() => true)()(tree)
    return tree.children?.map((each) => each.type === 'list' ? (each.items ?? each.children)?.length : each.type)
  }
  assert.deepEqual(shapeOf({ type: 'list', items: files }), ['paragraph', 'paragraph'])
  assert.deepEqual(shapeOf({ type: 'list', children: [files[0], words] }), ['paragraph', 1])
  assert.deepEqual(shapeOf({ type: 'list', items: [words, files[0]] }), [2])
  assert.deepEqual(shapeOf({ type: 'list', ordered: true, items: files }), [2])
})

test('in your own message a file is only its name, and the files it names are listed once', () => {
  const tree: MdNode = { type: 'root', children: [{ type: 'paragraph', children: [{ type: 'text', value: 'See ' }, { type: 'inlineCode', value: '/opt/data/home/a.zip' }] }] }
  fileNames()(tree)
  assert.deepEqual(tree.children?.[0].children, [{ type: 'text', value: 'See ' }, { type: 'inlineCode', value: 'a.zip' }])
  assert.deepEqual(filesNamedIn('Get `/opt/data/home/a.zip` and [b](/opt/data/home/b.png), again `/opt/data/home/a.zip`, not `npm run`'), ['/opt/data/home/a.zip', '/opt/data/home/b.png'])
})

test('a mixed attachment batch keeps accepted files and reports both limits once', () => {
  const large = { name: 'large.csv', size: MAX_FILE_BYTES + 1 }
  const fits = { name: 'ok.txt', size: MAX_FILE_BYTES }
  const extra = { name: 'extra.pdf', size: 12 }
  const result = attachmentBatch({ files: [large, fits, extra], taken: MAX_FILES - 1 })
  assert.deepEqual(result.accepted, [fits])
  assert.match(result.problem, /large.csv.*100 MB.*extra.pdf.*10 files/)
  assert.equal(attachmentBatch({ files: [extra], taken: 0 }).problem, '')
})

test('an empty file and a folder are refused with what to do, and the rest is attached', () => {
  const notes = { name: 'notes.txt', size: 5 }
  const { accepted, problem } = attachmentBatch({ files: [notes, { name: 'empty.txt', size: 0 }], folders: ['Photos'], taken: 0 })
  assert.deepEqual(accepted, [notes])
  assert.equal(problem, 'Folders can’t be attached. Zip Photos first, or add the files inside. empty.txt is empty, so there’s nothing to attach.')
})

test('a paste from Excel or Word stays text, a copied picture is a file, and a dropped folder is named', () => {
  const item = (name: string, isDirectory = false) => ({ kind: 'file', getAsFile: () => new File(['x'], name), webkitGetAsEntry: () => ({ isDirectory }) as FileSystemEntry })
  assert.deepEqual(filesIn({ types: ['text/plain', 'text/html', 'Files'], items: [item('image.png')] }), { files: [], folders: [] })
  const { files, folders } = filesIn({ types: ['text/html', 'Files'], items: [item('image.png'), item('Photos', true)] })
  assert.deepEqual([files.map((file) => file.name), folders], [['image.png'], ['Photos']])
})

test('a video that won’t play says why: the server’s reason, else that the format can’t play here', () => {
  assert.equal(unplayable({ name: 'big.mp4', error: new Error('That file is over 100 MB.') }), 'That file is over 100 MB.')
  assert.equal(unplayable({ name: 'clip.mov', error: null }), 'clip.mov can’t play in this browser. Use Download to open it on your device.')
})

test('videos and music play by their extension, in home paths and in https links with a query', () => {
  const kinds = ['/opt/data/home/uploads/clip.MP4', '~/song.mp3', '~/take.m4a', '~/tone.wav', '~/loop.flac', 'https://cdn.test/a/song.ogg?sig=1#t=3', '~/chart.png', '~/notes.md', 'https://cdn.test/video.mp4.html', '~/odd.constructor']
    .map((path) => [mediaTypeOf(path), playable(mediaTypeOf(path))])
  assert.deepEqual(kinds, [['video/mp4', true], ['audio/mpeg', true], ['audio/mp4', true], ['audio/wav', true], ['audio/flac', true], ['audio/ogg', true], ['image/png', false], ['', false], ['', false], ['', false]])
})

test('files inside list items are linked too', () => {
  const tree: MdNode = { type: 'root', children: [{ type: 'list', items: [{ type: 'listItem', children: [{ type: 'paragraph', children: [{ type: 'text', value: 'See /opt/data/home/a.csv' }] }] }] }] }
  linkHomeFiles(new Set(['/opt/data/home/a.csv']))()(tree)
  assert.deepEqual(tree.children?.[0].items?.[0].children?.[0].children?.[1], { type: 'link', url: '/opt/data/home/a.csv', href: '/opt/data/home/a.csv', children: [{ type: 'text', value: '/opt/data/home/a.csv' }] })
})

test('explicit video references use the final renderer while streaming, bare paths wait for lookup', () => {
  for (const text of ['[one](~/one.mp4)', '`/opt/data/home/two takes.MOV`', '![](~/clip.webm)', '[clip](https://cdn.test/a.m4v?t=1)']) {
    assert.equal(hasInlineVideo(text), true, text)
  }
  for (const text of ['~/one.mp4', '[unfinished](~/one.mp4', '`~/../one.mp4`', '[sound](~/a.mp3)', '[doc](~/a.mp4.txt)']) {
    assert.equal(hasInlineVideo(text), false, text)
  }
})
