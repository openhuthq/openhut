import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const script = readFileSync(new URL('../install/computer/agent-browser.sh', import.meta.url), 'utf8')
const FROM_OPENBOX_3_6_1 = `  <context name="Icon">
    <mousebind button="Right" action="Press">
      <action name="ShowMenu"><menu>client-menu</menu></action>
    </mousebind>
  </context>

  <context name="Root">
    <!-- Menus -->
    <mousebind button="Middle" action="Press">
      <action name="ShowMenu"><menu>client-list-combined-menu</menu></action>
    </mousebind> 
    <mousebind button="Right" action="Press">
      <action name="ShowMenu"><menu>root-menu</menu></action>
    </mousebind>
  </context>

  <context name="MoveResize">
  </context>
</mouse>

<applications>
</applications>
`

test('clicking the empty desktop opens no menu, and windows keep their own', () => {
  const edits = [...script.match(/sed (-e '.*') \/etc\/xdg\/openbox\/rc\.xml/)![1]!.matchAll(/-e '([^']*)'/g)].flatMap(([, edit]) => ['-e', edit!])
  const made = execFileSync('sed', edits, { input: FROM_OPENBOX_3_6_1, encoding: 'utf8' })
  assert.doesNotMatch(made, /root-menu|client-list-combined-menu/)
  assert.match(made, /client-menu/)
  assert.match(made, /<context name="MoveResize">/)
  assert.match(made, /<maximized>yes<\/maximized>/)
})
