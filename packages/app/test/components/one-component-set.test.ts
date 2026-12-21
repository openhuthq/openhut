import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'

const SRC = new URL('../../src/', import.meta.url)
const LOOK = /(?:^|\s)(?:[\w-]+:)*!?(?:bg-|text-(?:\[|xs|sm|base|lg|caption|white|black|ink|mute|body|fail|action|\[)|rounded(?!-[lrtb]-none)|border(?:-[a-z]|\s|$)|shadow|h-\d|h-\[|size-|p[xytrbl]?-|font-)/

function files() {
  return readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.tsx')).map((file) => ({ file, source: readFileSync(new URL(file, SRC), 'utf8') }))
}

function classNames(source: string, tag: string) {
  return [...source.matchAll(new RegExp(`<${tag}\\b[^>]*?\\sclassName="([^"]*)"`, 'g'))].map((match) => match[1])
}

test('a Button takes its look from its variant and size; className only places it', () => {
  const restyled = files().flatMap(({ file, source }) => classNames(source, 'Button').filter((name) => LOOK.test(name)).map((name) => `${file}: ${name}`))
  assert.deepEqual(restyled, [])
})

test('nothing uses an unstyled button variant', () => {
  assert.deepEqual(files().filter(({ source }) => source.includes('variant="bare"')).map(({ file }) => file), [])
})

test('components export components, not class strings for others to paste', () => {
  const exported = files().flatMap(({ file, source }) => [...source.matchAll(/^export const ([A-Z_0-9]+) = (?:cn\(|'[^'\n]* [^'\n]*')/gm)].map((match) => `${file} ${match[1]}`))
  assert.deepEqual(exported, [])
})

test('index.css holds the theme, page defaults, keyframes and @utility blocks, and no other class rules', () => {
  const css = readFileSync(new URL('index.css', SRC), 'utf8')
  const top = css.split('\n').filter((line) => /^\.[\w-]/.test(line))
  assert.deepEqual(top, [])
})
