document.addEventListener('submit', async (e) => {
  const form = e.target.closest('form.wl')
  if (!form) return
  e.preventDefault()
  const button = form.querySelector('button')
  const message = form.querySelector('.wl-msg')
  button.disabled = true
  message.textContent = ''
  try {
    const res = await fetch(form.action, { method: 'POST', body: new URLSearchParams(new FormData(form)) })
    if (!res.ok) throw new Error((await res.json()).error.message)
    form.querySelector('.wl-row').hidden = true
    message.textContent = "You're on the list. We'll email you when it's your turn."
  } catch (error) {
    message.textContent = error instanceof TypeError || error instanceof SyntaxError ? "That didn't go through. Try again in a minute." : error.message
  }
  button.disabled = false
})
