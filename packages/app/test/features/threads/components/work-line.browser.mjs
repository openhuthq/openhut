// Run with VITE_URL pointing to the app's local Vite server.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const browser = await chromium.launch({ executablePath: process.env.CHROME })
const base = process.env.VITE_URL ?? 'http://localhost:5173'
try {
  for (const width of [320, 402, 1280]) {
    const phone = width < 640
    const page = await browser.newPage({ viewport: { width, height: 800 }, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' })
    page.setDefaultTimeout(5000)
    await page.route('**/src/main.tsx*', route => route.fulfill({ contentType: 'text/javascript', body: "import '/test/features/threads/components/work-line.fixture.jsx?test'" }))
    await page.route(new URL('/api/**', base).href, route => route.abort())
    await page.clock.setFixedTime(new Date('2026-01-01T10:00:00Z'))
    await page.goto(base)
    const reply = page.locator('[data-reply]')
    const summary = reply.locator('button[aria-expanded]').first()
    const show = options => page.evaluate(options => window.showWork(options), options)
    const click = button => phone ? button.tap() : button.click()
    await summary.waitFor({ timeout: 30000 })
    await page.evaluate(() => document.fonts.ready)
    for (const count of [0, 1]) {
      await show({ main: true, count })
      const face = reply.getByRole('img', { name: 'Scout' })
      await face.locator('canvas').waitFor()
      await show({ main: true, count, coder: 'codex' })
      await face.waitFor({ state: 'detached' })
      assert.equal(await reply.locator('[data-slot="creature"]').count(), 0)
    }
    await show({ count: 0, waiting: true })
    await page.getByText('Waiting', { exact: true }).waitFor()
    await show({ count: 0, state: 'thinking', step: '' })
    await page.getByText('Thinking', { exact: true }).waitFor()
    const height = () => reply.evaluate(node => node.offsetHeight)
    const thinking = await height()
    await show({ count: 0, streaming: true })
    await reply.locator('.msg-t').waitFor()
    assert.equal(await height(), thinking)
    await reply.getByRole('status').getByText('Working').waitFor()
    assert.equal(await height(), thinking)
    await show({ count: 0, done: true })
    await reply.getByRole('status').waitFor({ state: 'detached' })
    assert.equal(await height(), thinking)
    await show({ count: 0, named: true, stop: true, reasoning: 'streaming' })
    await reply.getByRole('button', { name: 'Stop Scout' }).waitFor()
    assert.equal(await reply.getByRole('status').count(), 1)
    assert.equal(await height(), thinking)
    for (const text of ['All checks passed.', '> Quote', '| A | B |\n| --- | --- |\n| 1 | 2 |', '```js\nlet x = 2\n```']) {
      await show({ count: 0, named: true, streaming: true, text })
      await reply.locator('.msg-t > div[class]').waitFor()
      const live = await height()
      if (text === 'All checks passed.') assert.equal(live, thinking)
      await show({ count: 0, named: true, done: true, text })
      await reply.locator('.msg-t > div[class]').waitFor({ state: 'detached' })
      assert.equal(await height(), live)
    }
    for (const count of [5, 1]) {
      await show({ count, stop: true })
      const stop = page.getByRole('button', { name: 'Stop Scout' })
      await stop.waitFor()
      await summary.getByText('· 53s', { exact: true }).waitFor()
      assert.equal(await reply.evaluate(node => node.offsetHeight), phone ? 44 : 28)
      assert.equal(await summary.evaluate(node => node.offsetHeight === node.closest('[data-reply]').offsetHeight && node.scrollWidth <= node.clientWidth), true)
      assert.equal(await summary.getByText(/^Compare the weekend/).evaluate(node => {
        const title = node.parentElement
        return title.clientWidth >= 90 && title.scrollWidth > title.clientWidth && getComputedStyle(title).textOverflow === 'ellipsis'
      }), true)
      assert.equal(await reply.getByRole('status').count(), 1)
      assert.doesNotMatch(await summary.innerText(), /21s/)
      assert.equal(await page.getByRole('button', { name: /Compare the weekend.*across the calendar/ }).count(), 1)
      if (count === 5) assert.equal(await page.getByRole('button', { name: /5 steps/ }).count(), 1)
      if (phone) await summary.tap()
      else {
        await summary.focus()
        await page.keyboard.press('Enter')
      }
      await summary.getByText('· 21s', { exact: true }).waitFor()
      await click(reply.locator('li button').last())
      await page.getByText('Calendar result').waitFor()
      if (phone) await summary.tap()
      else {
        await summary.focus()
        await page.keyboard.press('Space')
        assert(await summary.evaluate(node => node === document.activeElement && getComputedStyle(node).outlineStyle === 'solid'))
      }
      await summary.getByText('· 53s', { exact: true }).waitFor()
      if (count === 1) {
        await page.clock.setFixedTime(new Date('2026-01-01T10:00:08Z'))
        await summary.getByText('· 1m 1s').waitFor()
        assert.equal(await reply.evaluate(node => node.offsetHeight), phone ? 44 : 28)
        if (phone) await stop.tap()
        else {
          await page.keyboard.press('Tab')
          assert(await stop.evaluate(node => node === document.activeElement && getComputedStyle(node).outlineStyle === 'solid'))
          await page.keyboard.press('Enter')
        }
        assert(await page.evaluate(() => window.stopped))
        await page.getByText('Stopping…').waitFor()
      }
    }
    await show({ step: 'Reading the next month' })
    await page.getByText('Reading the next month').waitFor()
    await show({ actor: 'someone-else' })
    await page.getByText(/^Compare the weekend/).nth(1).waitFor()
    assert((await reply.evaluate(node => node.offsetHeight)) > 44)
    await show({ failed: true })
    await summary.getByText('· 1 failed').waitFor()
    await show({ done: true, error: 'Calendar unavailable.' })
    await page.getByRole('alert').waitFor()
    assert.equal(await summary.getAttribute('aria-expanded'), 'false')
    await show({ done: true })
    await page.getByText('All checks passed.').waitFor()
    assert.equal(await reply.getByRole('status').count(), 0)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    await page.close()
    console.log('Passed at', width)
  }
} finally {
  await browser.close()
}
