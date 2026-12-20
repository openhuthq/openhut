import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'

const SCREENS = ['features', 'app'].map((dir) => new URL(`../src/${dir}/`, import.meta.url))
const RAW_CONTROL = /<(button|input|select|textarea|dialog)\b/
const DYNAMIC_STYLES = new Set(['background', 'borderColor', 'color', 'flexGrow', 'rotate', 'translate', 'left', 'top', 'width', "'--i'", "'--sx'", "'--sy'", "'--pw'", "'--ar'", 'viewTransitionName'])

function screens() {
  return SCREENS.flatMap((dir) => readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.tsx'))
    .map((file) => ({ file, source: readFileSync(new URL(file, dir), 'utf8') })))
}

test('screens use the ui/ components, not raw form controls or dialogs', () => {
  const raw = screens().filter(({ source }) => RAW_CONTROL.test(source)).map(({ file }) => file)
  assert.deepEqual(raw, [])
})

test('screens set inline styles only for values computed at runtime', () => {
  const styles = screens().flatMap(({ file, source }) => [...source.matchAll(/style=\{\{([^}]*)\}/g)]
    .flatMap((match) => [...match[1].matchAll(/([\w'-]+):/g)].map((key) => `${file} ${key[1]}`)))
  assert.deepEqual(styles.filter((style) => !DYNAMIC_STYLES.has(style.split(' ')[1])), [])
})

test('no confirm floats in a popover: a popover never holds a Cancel button', () => {
  const dirs = ['features', 'app', 'components'].map((dir) => new URL(`../src/${dir}/`, import.meta.url))
  const files = dirs.flatMap((dir) => readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.tsx')).map((file) => ({ file, source: readFileSync(new URL(file, dir), 'utf8') })))
  assert.deepEqual(files.filter(({ source }) => source.includes('PopoverContent') && />Cancel</.test(source)).map(({ file }) => file), [])
})

test('a dialog family is one Dialog: moving between its views never closes and reopens it', () => {
  const read = (file: string) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8')
  assert.equal(read('app/app.tsx').match(/<SettingsView\b/g)?.length, 1, 'Settings and /connections share one SettingsView')
})

test('a Back button inside a dialog carries data-back, so Esc steps back one view instead of closing the dialog', () => {
  const unmarked = screens().flatMap(({ file, source }) => [...source.matchAll(/<Button\b(?:(?!<Button\b)[^\n])*?>Back<\/Button>/g)].filter((match) => !match[0].includes('data-back')).map(() => file))
  assert.deepEqual(unmarked, [])
})

test('the hidden attribute hides an element even when its classes set a display', () => {
  const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
  assert.match(css, /\[hidden\]:where\(:not\(\[hidden='until-found'\]\)\) \{ display: none !important; \}/)
})

test('a full dialog on the phone rides the keyboard like the main chat, so its composer stays above it', () => {
  const full = readFileSync(new URL('../src/components/ui/dialog.tsx', import.meta.url), 'utf8').match(/^\s*full: '(.*)',$/m)?.[1] ?? ''
  assert.match(full, /\brides-keyboard\b/)
  assert.match(full, /phone:pb-\[calc\(var\(--safe-bottom\)\+var\(--kb\)\)\]/)
})

test('both entries allow zoom and the phone breakpoint also covers landscape', () => {
  // cloud.html is left out of the self-hosted export, so check it only where it exists
  for (const file of ['index.html', 'cloud.html'].filter((name) => existsSync(new URL('../' + name, import.meta.url)))) {
    const html = readFileSync(new URL('../' + file, import.meta.url), 'utf8')
    assert.match(html, /viewport-fit=cover/)
    assert.doesNotMatch(html, /maximum-scale|user-scalable=no/)
  }
  const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
  assert.match(css, /@media \(max-width: 640px\), \(pointer: coarse\) and \(max-height: 500px\) \{\s+\.rides-keyboard/)
  assert.doesNotMatch(css, /keep-motion|data-moves-inside/)
})

test('picker Done keeps the primary focus pair in both themes and plain actions distinguish focus', () => {
  const read = (file: string) => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8')
  const picker = read('components/phone-model-picker.tsx')
  const done = picker.match(/<Button [^>]+onClick=.*?>Done<\/Button>/)?.[0] ?? ''
  assert.match(done, /focus-visible:underline/)
  assert.doesNotMatch(done, /focus-visible:bg-|variant=/)
  const buttons = read('components/ui/button.tsx')
  assert.match(buttons, /default: 'bg-primary text-primary-foreground .*focus-visible:bg-primary-hover'/)
  for (const variant of ['bare', 'link']) assert.match(buttons, new RegExp(variant + ": '[^']*focus-visible:underline"))
  const themes = [...read('index.css').matchAll(/--primary-hover: #([\da-f]{6});[^\n]*--on-primary: #fff;/g)]
  assert.equal(themes.length, 2)
  for (const [, rgb] of themes) {
    const [r, g, b] = rgb.match(/../g)!.map(pair => parseInt(pair, 16) / 255)
      .map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
    assert.ok(1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05) >= 4.5)
  }
})
