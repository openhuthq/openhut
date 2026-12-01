const header = document.querySelector('.sn')
const button = header?.querySelector('.sn-sol')
const menu = header?.querySelector('.sn-menu')
if (header && button && menu) {
  const set = (open) => {
    menu.hidden = !open
    button.setAttribute('aria-expanded', String(open))
  }
  button.addEventListener('mouseenter', () => set(true))
  button.addEventListener('click', () => set(menu.hidden))
  header.addEventListener('mouseleave', () => set(false))
  header.querySelectorAll('.sn-links > a').forEach((link) => link.addEventListener('mouseenter', () => set(false)))
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || menu.hidden) return
    set(false)
    if (header.contains(document.activeElement)) button.focus()
  })
  header.addEventListener('focusout', (e) => {
    if (!header.contains(e.relatedTarget)) set(false)
  })
}

