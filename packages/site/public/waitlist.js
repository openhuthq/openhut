const dialog = document.getElementById('waitlist')
const form = dialog.querySelector('.wl-form')
const message = dialog.querySelector('.wl-msg')
document.addEventListener('click', (e) => {
  const opener = e.target.closest('[data-waitlist]')
  if (!opener) return
  form.elements.location.value = opener.dataset.waitlist
  dialog.showModal()
})
form.addEventListener('submit', async (e) => {
  e.preventDefault()
  const button = form.querySelector('button')
  button.disabled = true
  message.textContent = ''
  try {
    const res = await fetch(form.action, { method: 'POST', body: new URLSearchParams(new FormData(form)) })
    if (!res.ok) throw new Error((await res.json()).error.message)
    form.hidden = true
    dialog.querySelector('h2').textContent = "You're on the list"
    dialog.querySelector('h2 + p').hidden = true
    message.textContent = "We'll email you when it's your turn."
  } catch (error) {
    message.textContent = error instanceof TypeError || error instanceof SyntaxError ? "That didn't go through. Try again in a minute." : error.message
  }
  button.disabled = false
})
