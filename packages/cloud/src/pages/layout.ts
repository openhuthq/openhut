export const esc = (text: unknown) => String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
export const usd = (micros: number) => `${micros < 0 ? '−' : ''}$${(Math.abs(micros) / 1_000_000).toFixed(2)}`

const CSS = `
:root{--canvas:#fff;--card:#fff;--sidebar:#f5f5f5;--soft:#1c1c1c0f;--mid:#1c1c1c2e;--hair:#1c1c1c14;--ink:#1c1c1c;--body:#1c1c1cad;--mute:#1c1c1c8f;
--primary:#1c1c1c;--primary-hover:#363636;--on-primary:#fff;--fail:oklch(55% .185 27);--amber:oklch(70% .15 70);--radius:.5rem;
--sans:'Inter Variable','Inter',ui-sans-serif,system-ui,sans-serif;color-scheme:light dark}
@media(prefers-color-scheme:dark){:root{--canvas:#161616;--card:#1f1f1f;--sidebar:#0e0e0e;--soft:#f5f5f514;--mid:#f5f5f533;--hair:#f5f5f51a;--ink:#f5f5f5;
--body:#f5f5f5a8;--mute:#f5f5f58a;--primary:#f5f5f5;--primary-hover:#dbdbdb;--on-primary:#161616;--fail:oklch(66% .19 25)}}
*{box-sizing:border-box}body{margin:0;font:14px/1.5 var(--sans);color:var(--ink);background:var(--canvas);-webkit-font-smoothing:antialiased}
a{color:inherit}.wrap{max-width:640px;margin:0 auto;padding:48px 24px}.center{min-height:100vh;width:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:24px}.center h1{font-size:18px}.center p{max-width:360px}
.logo{width:64px;height:64px;margin-bottom:20px}
h1{font-size:22px;font-weight:600;letter-spacing:-.01em;margin:0 0 4px}h2{font-size:13px;font-weight:500;color:var(--mute);margin:28px 0 8px}
p{margin:0 0 12px;color:var(--body)}.mute{color:var(--mute)}.small{font-size:13px}
.top{display:flex;align-items:center;gap:10px;margin-bottom:32px}.top .grow{flex:1}.hut{width:22px;height:22px}
.card{background:var(--card);border:1px solid var(--hair);border-radius:12px;overflow:hidden}
.row{display:flex;align-items:center;gap:12px;padding:12px 16px;border-top:1px solid var(--hair)}.row:first-child{border-top:0}
.row .grow{flex:1;min-width:0}.row .name{font-weight:500}.row .note{font-size:13px;color:var(--mute)}
.mark{width:28px;height:28px;border-radius:7px;display:grid;place-content:center;font-weight:600;font-size:13px;background:var(--ink);color:var(--canvas)}
.btn{display:inline-flex;align-items:center;justify-content:center;height:32px;padding:0 14px;border-radius:999px;border:0;font:500 14px var(--sans);cursor:pointer;text-decoration:none;background:var(--soft);color:var(--ink)}
.btn:hover{background:var(--mid)}.btn.primary{background:var(--primary);color:var(--on-primary)}.btn.primary:hover{background:var(--primary-hover)}
.btn.ghost{background:transparent;height:28px;padding:0 10px}.btn.ghost:hover{background:var(--soft)}.btn.danger{background:transparent;color:var(--fail);height:28px;padding:0 10px}
.btn:active{transform:scale(.96)}.btn[disabled]{opacity:.5;pointer-events:none}
input{height:32px;border:1px solid var(--hair);border-radius:var(--radius);padding:0 10px;font:14px var(--sans);background:var(--card);color:var(--ink);width:100%}
label{display:block;font-size:13px;font-weight:500;margin:0 0 6px}.field{margin-bottom:14px}.suffix{display:flex;align-items:center;gap:6px}.suffix span{color:var(--mute);white-space:nowrap}
.big{font-size:34px;font-weight:600;letter-spacing:-.02em}.stats{display:flex;gap:20px;color:var(--mute);font-size:13px;margin-top:4px}
.note-box{display:flex;gap:10px;align-items:center;padding:12px 16px;border-radius:12px;background:var(--soft);margin:16px 0;color:var(--body)}
.error{color:var(--fail);font-size:13px;margin:0 0 12px}.spin{width:18px;height:18px;border:2px solid var(--mid);border-top-color:var(--ink);border-radius:50%;animation:s 1s linear infinite;margin:0 auto 16px}
@keyframes s{to{transform:rotate(360deg)}}form.inline{display:inline}
`

export const LOGO = `<svg class="logo" xmlns="http://www.w3.org/2000/svg" viewBox="4 8 100 100"><g class="c-body"><rect x="27" y="53" width="54" height="45" rx="10" fill="#fbe3c8" stroke="#0b0b0b" stroke-width="5.500"/><path d="M54 20 92 56q3 6-4 6H20q-7 0-4-6z" fill="#f7c948" stroke="#0b0b0b" stroke-width="5.500" stroke-linejoin="round"/><path d="M37 41q4.5 4 9 0t9 0 9 0 9 0M25 52q4.8 4 9.7 0t9.7 0 9.7 0 9.7 0 9.7 0 9.7 0" stroke="#c9952a" stroke-width="2.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g><g class="c-face"><ellipse cx="37" cy="83" rx="4.300" ry="2.700" fill="#f5a48c"/><ellipse cx="71" cy="83" rx="4.300" ry="2.700" fill="#f5a48c"/><g class="c-eyes"><ellipse cx="44" cy="76" rx="5.2" ry="6.2" fill="#0b0b0b"/><ellipse cx="64" cy="76" rx="5.2" ry="6.2" fill="#0b0b0b"/><circle cx="46.0" cy="73.5" r="2.1" fill="#fff"/><circle cx="66.0" cy="73.5" r="2.1" fill="#fff"/></g><g class="c-mouth"><path d="M49.500 85q4.500 4 9 0" stroke="#0b0b0b" stroke-width="3" fill="none" stroke-linecap="round"/></g></g><g class="c-hat"><path d="M54 20V9.500" stroke="#0b0b0b" stroke-width="3.400" stroke-linecap="round"/><path d="M55.500 9 69 13.500 55.500 18z" fill="#ff5a3c" stroke="#0b0b0b" stroke-width="3" stroke-linejoin="round"/></g></svg>`

export const HUT = `<svg class="hut" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3 11 12 4l9 7"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5h4v5"/></svg>`

export function page({ title, body }: { title: string; body: string }): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · OpenHut</title><style>${CSS}</style></head><body>${body}</body></html>`
}
