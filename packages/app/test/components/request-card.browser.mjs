import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const browser = await chromium.launch({ executablePath: process.env.CHROME })
const base = process.env.VITE_URL ?? 'http://localhost:5173'
const stage = process.env.STAGE ?? 'after'
try {
  for (const width of [320, 390, 1280]) {
    const phone = width < 640
    const page = await browser.newPage({ viewport: { width, height: 800 }, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' })
    page.on('pageerror', console.error)
    await page.route('**/src/main.tsx*', route => route.fulfill({ contentType: 'text/javascript', body: "import '/test/components/request-card.fixture.jsx'" }))
    await page.route(base + '/api/**', route => route.abort())
    await page.goto(base)
    await page.locator('[data-ask]').last().waitFor({ timeout: 15000 })
    await page.evaluate(() => document.fonts.ready)
    assert.equal(await page.locator('[data-ask]').count(), 7)
    if (process.env.EVIDENCE) {
      for (const theme of ['light', 'dark']) {
        await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme)
        await page.waitForTimeout(400)
        await page.screenshot({ path: `${process.env.EVIDENCE}/icons-${width}-${theme}-${stage}.png`, fullPage: true })
      }
    }
    if (stage !== 'before') {
      const card = id => page.locator(`[data-reply="${id}"] [data-ask]`)
      const face = '[data-slot=creature]'
      assert.equal(await page.locator(`[data-reply] > :first-child ${face}`).count(), 6)
      assert.equal(await page.locator(`[data-reply] [data-ask] ${face}`).count(), 1)
      assert.equal(await card('settings').locator('dd').filter({ hasText: 'Release Engineering' }).locator(face).count(), 1)
      assert.equal(await page.locator('[data-ask]').last().locator(face).count(), 1)
      assert.equal(await card('gmail').locator('use[href="#lg-gmail"]').count(), 1)
      assert.equal(await card('github').locator('svg path[style*="var(--ink)"]').count(), 1)
      assert.equal(await card('settings').locator('svg.text-hue-blue').count(), 1)
      assert.equal(await card('unknown').locator('svg.text-mute').count(), 1)
      const mark = id => card(id).locator('svg').first().innerHTML()
      assert.notEqual(await mark('permission'), await mark('unknown'))
      assert.notEqual(await mark('missing'), await mark('unknown'))
      const body = await card('gmail').locator('.msg-t.compact').boundingBox()
      const actions = await card('gmail').locator('[data-answers]').boundingBox()
      assert.equal(body.x, actions.x)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
      const details = card('gmail').getByRole('button', { name: /^Details/ })
      if (phone) await details.tap()
      else await details.press('Enter')
      await card('gmail').getByText('Send email', { exact: true }).waitFor()
      assert.equal(await card('gmail').locator('use[href="#lg-gmail"]').count(), 2)
    }
    console.log(width, stage)
    await page.close()
  }
} finally {
  await browser.close()
}
