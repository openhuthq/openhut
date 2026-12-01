const header = document.querySelector('.sn')
const button = header?.querySelector('.sn-sol')
const menu = header?.querySelector('.sn-menu')
if (header && button && menu) {
  const set = (open) => {
    menu.hidden = !open
    button.setAttribute('aria-expanded', String(open))
  }
  const pick = (item) => {
    header.querySelectorAll('.sn-item[data-on]').forEach((each) => each.removeAttribute('data-on'))
    item.setAttribute('data-on', '')
    header.querySelector('.sn-cur-img').src = item.querySelector('img').src
    header.querySelector('.sn-cur-ask').textContent = item.dataset.ask
    header.querySelector('.sn-cur-name').textContent = item.dataset.name
    header.querySelector('.sn-cur-answer').textContent = item.dataset.answer
    const how = header.querySelector('.sn-how')
    how.textContent = `How ${item.dataset.name} works`
    how.href = item.getAttribute('href')
  }
  pick(header.querySelector('.sn-item'))
  button.addEventListener('mouseenter', () => set(true))
  button.addEventListener('click', () => set(menu.hidden))
  header.addEventListener('mouseleave', () => set(false))
  header.querySelectorAll('.sn-links > a').forEach((link) => link.addEventListener('mouseenter', () => set(false)))
  header.querySelectorAll('.sn-item').forEach((item) => {
    item.addEventListener('mouseenter', () => pick(item))
    item.addEventListener('focus', () => pick(item))
  })
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || menu.hidden) return
    set(false)
    if (header.contains(document.activeElement)) button.focus()
  })
  header.addEventListener('focusout', (e) => {
    if (!header.contains(e.relatedTarget)) set(false)
  })
}

const search = document.querySelector('.tg-search input')
if (search) {
  const cards = [...document.querySelectorAll('.tg-card')]
  const start = document.querySelector('.tg-start')
  const heading = document.querySelector('.tg-heading')
  const count = document.querySelector('.tg-count')
  const empty = document.querySelector('.tg-empty')
  search.addEventListener('input', () => {
    const query = search.value.trim()
    const needle = query.toLowerCase()
    let shown = 0
    for (const card of cards) {
      card.hidden = !card.dataset.search.includes(needle)
      if (!card.hidden) shown++
    }
    start.hidden = Boolean(needle)
    heading.textContent = needle ? 'Results' : 'All templates'
    count.textContent = `· ${shown}`
    empty.hidden = shown > 0
    empty.querySelector('.tg-empty-title').textContent = `No template for “${query}” yet`
  })
}
