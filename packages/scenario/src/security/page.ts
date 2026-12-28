import { decepticon } from '@openhut/common/security-demo/executors/decepticon.ts'
import { strix } from '@openhut/common/security-demo/executors/strix.ts'
import { icon } from './icons.ts'

const factories = [decepticon, strix]
const runs = factories.map(create => create())
const steps = ['Ask', 'Finding', 'Fix', 'Approval', 'Recheck', 'Decision', 'Summary']
const app = document.querySelector<HTMLElement>('#app')!
const face = document.querySelector<HTMLTemplateElement>('#release')!.innerHTML
let selected = 0
let cursor = 0
let details = false
let activity = false

function button(action: string, label: string, style = '', attributes = '') {
  return `<button type="button" data-action="${action}" class="${style}" ${attributes}>${label}</button>`
}

// All content comes from the two built-in scenarios. There is no user input.
function render() {
  const run = runs[selected]
  const history = run.view()
  const current = history[cursor]
  const last = history.length - 1
  const step = steps.indexOf(current.step)
  const tabs = runs.map(({ name }, i) => button(`select-${i}`, icon(name) + name, '', `aria-pressed="${i === selected}"`))
  const route = steps.map((name, i) => {
    const index = history.findLastIndex(scene => scene.step === name)
    return button(`event-${index}`, name, i < step ? 'past' : '', index < 0 ? 'disabled' : i === step ? 'aria-current="step"' : '')
  })
  const comparison = current.comparison?.map(([label, value]) => `<div><small>${label}</small><b>${value}</b></div>`)
  const timeline = current.timeline?.map(([label, value]) => `<div class="node"><small>${label}</small>${value}</div>`)
  const rows = current.rows.map(([label, value, passed]) =>
    `<div class="row"><span>${label}</span><span class="cell">${passed ? icon('ok') : ''}${value}</span></div>`)
  const actions = Object.entries(current.choices).map(([id, label], i) => button(id, label, i === 0 ? 'primary' : ''))
  if (!actions.length) actions.push(button('restart', 'Replay', 'primary'))
  if (cursor !== last) actions.splice(0, actions.length, button(`event-${last}`, 'Return to latest', 'primary'))
  if (current.details) actions.push(button('details', details ? 'Hide details' : 'View details', '', `aria-expanded="${details}"`))
  const log = history.map(({ event }, index) =>
    `<div class="row"><span>Event ${index + 1}</span>${button(`event-${index}`, event)}</div>`)
  app.innerHTML = `
    <div class="top">
      <div><div class="lead">${run.title}</div><small>${run.subject} · Acme</small></div>
      <div class="switch" role="group" aria-label="Choose a demo">${tabs.join('')}</div>
    </div>
    <nav class="route" aria-label="Review visited steps">${route.join('')}</nav>
    <section id="scene" aria-live="polite">
      <div class="bubble">${current.prompt}</div>
      <div class="answer"><span class="face">${face}</span><div class="reply">
        <div class="by"><b>Release</b><small>${cursor === last ? 'Current step' : 'Earlier step'}</small></div>
        <div class="say">${current.reply}</div>
        <div class="panel">
          <div class="bar"><div class="item">${icon(current.icon)}
            <div><b>${current.title}</b><div class="meta"><i class="dot ${current.tone ?? ''}"></i>${current.status}</div></div>
          </div></div>
          ${timeline ? `<div class="path">${timeline.join(icon('arrow'))}</div>` : ''}
          ${comparison ? `<div class="compare">${comparison.join('')}</div>` : ''}
          ${rows.join('')}
        </div>
        ${details && current.details ? `<div class="more">${current.details}</div>` : ''}
        <div class="action">${actions.join('')}</div>
      </div></div>
    </section>
    <div class="end">
      ${button('activity', icon('history') + (activity ? 'Hide activity' : 'Activity'), '', `aria-expanded="${activity}"`)}
      <div class="controls">
        ${button('restart', icon('reset') + '<span class="wide">Restart</span>', '', 'aria-label="Restart this demo"')}
        ${button(`event-${cursor - 1}`, icon('back'), '', 'aria-label="Previous event"' + (cursor === 0 ? ' disabled' : ''))}
        <span class="pos">${step + 1} / ${steps.length}</span>
        ${button(`event-${cursor + 1}`, icon('next'), '', 'aria-label="Next event"' + (cursor === last ? ' disabled' : ''))}
      </div>
    </div>
    ${activity ? `<div class="overview"><h3>Demo activity</h3>${log.join('')}</div>` : ''}
    <div class="demo">${icon('lock')}Simulation only. No scans run. No changes or messages are sent.</div>`
}

app.addEventListener('click', event => {
  const target = event.target
  const clicked = target instanceof Element && target.closest('button')
  if (!clicked || clicked.disabled) return
  const action = clicked.dataset.action!
  details = action === 'details' && !details
  if (action === 'activity') activity = !activity
  else if (action.startsWith('event-')) cursor = Number(action.slice(6))
  else if (action !== 'details') {
    if (action.startsWith('select-')) selected = Number(action.slice(7))
    else if (action === 'restart') {
      runs[selected] = factories[selected]()
      activity = false
    } else runs[selected].act(action)
    cursor = runs[selected].view().length - 1
  }
  render()
  const focus = app.querySelector<HTMLElement>(`button[data-action="${action}"]:not(:disabled)`) ?? app.querySelector<HTMLElement>('.primary')
  focus?.focus({ preventScroll: true })
})

render()
