// Compatibility fixes for our pinned Steel image. Accept an already patched file on restart.
// Refuse to start on a different layout until the changes have been reviewed.
import { readFileSync, writeFileSync } from 'node:fs'

function replace(file, before, after) {
  const path = '/app/api/build/' + file
  const source = readFileSync(path, 'utf8')
  if (source.includes(after)) return
  if (source.split(before).length !== 2) throw new Error('Unexpected Steel build in ' + file)
  writeFileSync(path, source.replace(before, after))
}

// The original ternary treats any supplied path as a request for one shared profile.
replace('services/session.service.js',
  'options.userDataDir || options.persist === true',
  'options.userDataDir ? options.userDataDir : options.persist === true')

// The connected computer also has a loopback listener. Require a non-simple request
// from OpenHut, never grant CORS, and refuse web pages on the separate upgrade path.
replace('index.js', 'await server.register(fastifyCors, { origin: true });',
  `server.addHook("onRequest", async (request, reply) => {
        if (request.headers.origin !== undefined || request.headers["x-openhut"] !== "1") return reply.code(403).send();
    });`)
replace('plugins/browser-socket/browser-socket.js',
  'const url = request.url ?? "";',
  'if (request.headers.origin !== undefined) return socket.destroy();\n            const url = request.url ?? "";')

// Give Chromium a chance to flush cookies and local storage before Steel kills
// the child. Keep Steel's normal cleanup as a fallback for a hung browser.
replace('services/cdp/cdp.service.js', 'this.removeAllHandlers();',
  `this.removeAllHandlers();
            const child = this.browserInstance?.process();
            if (child && child.exitCode === null) {
                const exited = new Promise(resolve => child.once("exit", resolve));
                const flush = async () => {
                    const cdp = await this.browserInstance.target().createCDPSession();
                    await cdp.send("Browser.close");
                    await exited;
                };
                await Promise.race([flush().catch(() => exited), new Promise(resolve => setTimeout(resolve, 2500))]);
            }`)

// The registered route is /v1/sessions/cast, but its handler looks for an ID
// inside the path. Bind the stream to the session chosen by OpenHut instead.
replace('plugins/browser-socket/casting.handler.js',
  'const id = request.url?.split("/sessions/")[1].split("/cast")[0];',
  'const id = request.headers["x-openhut-session"];')
replace('plugins/browser-socket/casting.handler.js',
  'browserWSEndpoint: `ws://${env.HOST}:${env.PORT}`,',
  'browserURL: "http://127.0.0.1:9222",')
