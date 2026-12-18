// Run against the app's Vite server. The fixture replaces main.tsx and never contacts a runtime.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const browser = await chromium.launch({ executablePath: process.env.CHROME })
const base = process.env.VITE_URL ?? 'http://localhost:5173'
try {
  for (const width of [320, 402, 1280]) {
    const phone = width < 640
    const height = width === 320 ? 568 : 874
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' })
    await page.route('**/src/main.tsx*', route => route.fulfill({ contentType: 'text/javascript', body: "import '/test/components/model-picker.fixture.jsx'" }))
    await page.route('**/api/**', route => route.abort())
    const button = name => page.getByRole('button', { name, exact: true })
    const tap = name => button(name).tap()
    const pressed = async name => assert.equal(await button(name).getAttribute('aria-pressed'), 'true')
    const writes = () => page.evaluate(() => window.writes)
    const trigger = page.locator('[aria-haspopup]').first()
    await page.goto(base)
    if (!phone) {
      await trigger.click()
      await page.getByRole('menu').waitFor()
      await page.getByRole('slider').waitFor()
      await page.getByText('Model 1', { exact: true }).click()
      assert.deepEqual(await writes(), [['codex:m1', null]])
      continue
    }
    const search = page.getByRole('searchbox', { name: 'Search models' })
    await trigger.tap()
    await page.getByRole('dialog', { name: 'Model', exact: true }).waitFor()
    assert.equal(await search.evaluate(field => field === document.activeElement), false)
    for (const name of ['Back', 'Close']) {
      const box = await button(name).boundingBox()
      assert.ok(box.width >= 44 && box.height >= 44)
    }
    await pressed('Model 0')
    await search.tap()
    const inset = width === 320 ? 216 : 301
    await page.evaluate(px => document.documentElement.style.setProperty('--kb', px + 'px'), inset)
    const list = page.getByRole('group', { name: 'Models', exact: true })
    await page.waitForFunction(bottom => document.querySelector('[aria-label="Models"]').getBoundingClientRect().bottom <= bottom, height - inset)
    assert.ok(await list.evaluate(node => { node.scrollTop = node.scrollHeight; return node.clientHeight >= 44 && node.scrollTop > 0 }))
    // In a mobile browser the visual viewport can shrink without a native inset.
    await page.evaluate(bottom => {
      Object.defineProperty(visualViewport, 'height', { configurable: true, value: bottom })
      visualViewport.dispatchEvent(new Event('resize'))
      document.documentElement.style.removeProperty('--kb')
    }, height - inset)
    assert.ok(await list.evaluate((node, bottom) => node.getBoundingClientRect().bottom <= bottom, height - inset))
    await search.fill('missing')
    await page.getByText('No model matches').waitFor()
    await search.fill(' M19 ')
    await tap('Model 19')
    await page.evaluate(() => {
      delete visualViewport.height
      visualViewport.dispatchEvent(new Event('resize'))
    })
    await tap('High')
    await tap('Close')
    await trigger.waitFor()
    assert.ok(await trigger.evaluate(node => node === document.activeElement))
    await trigger.tap()
    await pressed('Model 0')
    await pressed('Medium')
    await tap('High')
    await tap('Model 1')
    await pressed('Medium')
    await tap('Back')
    await tap('OpenAI')
    await tap('Model 1')
    assert.equal(await button('High').count(), 0)
    await page.keyboard.press('Escape')
    await tap('Claude')
    assert.deepEqual(await writes(), [])
    await tap('Model 1')
    await tap('Low')
    await tap('Done')
    assert.deepEqual(await writes(), [['claude:m1', 'low']])
    await trigger.tap()
    await pressed('Model 1')
    await pressed('Low')
    await button('High').focus()
    await page.keyboard.press('Space')
    await pressed('High')
    await tap('Done')
    assert.deepEqual(await writes(), [['claude:m1', 'low'], ['claude:m1', 'high']])
    await page.goto(base + '/?default')
    await trigger.tap()
    await tap('Model 2')
    assert.equal(await button('Low').count(), 0)
    await tap('Done')
    assert.deepEqual(await writes(), [['codex:m2', null]])
    await trigger.tap()
    await pressed('Model 2')
    await page.close()
  }
} finally {
  await browser.close()
}
