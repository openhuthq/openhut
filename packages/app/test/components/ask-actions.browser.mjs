import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const browser = await chromium.launch({ executablePath: process.env.CHROME })
const base = process.env.VITE_URL ?? 'http://localhost:5173'
const stage = process.env.STAGE ?? 'after'

try {
  for (const width of [320, 390, 1280]) {
    const phone = width < 640
    const page = await browser.newPage({ viewport: { width, height: phone ? 720 : 800 }, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' })
    page.setDefaultTimeout(30000)
    page.on('pageerror', console.error)
    await page.route('**/src/main.tsx*', route => route.fulfill({ contentType: 'text/javascript', body: "import '/test/components/ask-actions.fixture.jsx'" }))
    await page.route(base + '/api/**', route => {
      const request = route.request()
      const verb = request.url().split('/').pop()
      return page.evaluate(answer => window.answers.push(answer), { verb, body: request.postDataJSON() }).then(() => route.abort())
    })
    const button = name => page.getByRole('button', { name, exact: true })
    const open = async scenario => {
      await page.goto(base + '/?' + scenario)
      await page.locator('[data-answers]').waitFor()
      await page.evaluate(() => document.fonts.ready)
    }
    const activate = async name => {
      if (phone) return button(name).tap()
      await button(name).focus()
      await page.keyboard.press('Enter')
    }
    const expectAnswer = async (verb, body) => {
      await page.waitForFunction(() => window.answers.length > 0)
      assert.deepEqual(await page.evaluate(() => window.answers.map(({ verb, body }) => ({ verb, body }))), [{ verb, body }])
    }
    const checkLayout = async () => {
      await page.waitForFunction(() => !document.querySelector("button:active"))
      const boxes = await page.locator('button:visible').evaluateAll(buttons => buttons.map(button => button.getBoundingClientRect().toJSON()))
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
      for (const box of boxes) {
        assert.ok(box.left >= 0 && box.right <= width)
        if (!phone) continue
        assert.ok(box.width >= 44 && box.height >= 44, JSON.stringify(box))
        for (const other of boxes) {
          if (other !== box) assert.ok(box.right <= other.left || box.left >= other.right || box.bottom <= other.top || box.top >= other.bottom)
        }
      }
    }
    for (const scenario of ['email', 'change', 'diff', 'edit']) {
      await open(scenario === 'edit' ? 'change' : scenario)
      if (scenario === 'change') await activate('Show 1 change')
      if (scenario === 'edit') await activate('Edit')
      if (process.env.EVIDENCE) {
        for (const theme of ['light', 'dark']) {
          await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme)
          await page.waitForTimeout(350)
          await page.screenshot({ path: `${process.env.EVIDENCE}/${scenario}-${width}-${theme}-${stage}.png`, fullPage: true })
        }
      }
      if (stage === 'before') continue
      await checkLayout()
      if (scenario === 'email') {
        const labels = await page.locator('[data-answers] button').allTextContents()
        assert.deepEqual(labels, phone ? ['Allow once', 'Deny', 'Always allow'] : ['Allow once', 'Always allow', 'Deny'])
        await button('Allow once').focus()
        await page.keyboard.press('Tab')
        assert.equal(await page.evaluate(() => document.activeElement.textContent), labels[1])
        await activate(/^Details/)
        await page.getByText('to: alex@example.com').waitFor()
        await activate('Allow once')
        await expectAnswer('approvals', { answer: { always: false } })
      }
      if (scenario === 'change') {
        assert.equal(await page.locator('dt').allTextContents().then(labels => labels.includes('Job')), false)
        const label = await page.locator('dt').last().boundingBox()
        const diff = await page.locator('[data-diff]').boundingBox()
        assert.equal(diff.x === label.x, phone)
        assert.equal(await button('Show full diff').count(), 0)
        await activate('Edit')
        await page.locator('[name=name]').fill('')
        await activate('Cancel')
        await button('Hide changes').waitFor()
        await activate('Approve')
        await expectAnswer('approvals', {})
      }
      if (scenario === 'diff') {
        await activate('Show full diff')
        assert.equal(await page.locator('[data-diff] [aria-label=Added]').count(), 12)
        assert.equal(await page.locator('[data-diff]').evaluate(box => [...box.querySelectorAll('div')].some(el => el.scrollHeight > el.clientHeight + 1)), false)
        await activate('Show less')
        await button('Show full diff').waitFor()
      }
      if (scenario === 'edit') {
        const draft = page.locator('textarea')
        await draft.fill('Draft instructions')
        await page.keyboard.press('Escape')
        assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Edit')
        await activate('Edit')
        assert.equal(await draft.inputValue(), 'Draft instructions')
        await activate('Cancel')
        await activate('Edit')
        await activate('Approve')
        await expectAnswer('approvals', { answer: { name: 'Release Operations Assistant', summary: '', instructions: 'Draft instructions' } })
      }
    }
    if (stage !== 'before') {
      await open('clear')
      await page.getByText('Clear job').waitFor()
      await page.getByText('Clear instructions').waitFor()
      await activate('Dismiss')
      await expectAnswer('declines', {})
      await open('email')
      await activate('Deny')
      await expectAnswer('declines', {})
      await open('email')
      await activate('Always allow')
      await expectAnswer('approvals', { answer: { always: true } })
    }
    console.log(width, stage)
    await page.close()
  }
} finally {
  await browser.close()
}
