import { runChecks } from './alerts.ts'
import { buildApp } from './app.ts'
import { config, MINUTE, rules } from './config.ts'
import { migrate } from './db.ts'
import { machines } from './machines.ts'
import { queue } from './proxy.ts'
import { sync } from './sync.ts'

const every = (ms: number, name: string, run: () => Promise<unknown>) => {
  let busy = false
  setInterval(() => {
    if (busy) return
    busy = true
    run().catch((error: unknown) => console.error(`${name} failed`, error)).finally(() => { busy = false })
  }, ms).unref()
}

await migrate()
await machines.reconcile().catch((error: unknown) => console.error('reconcile failed', error))
const app = await buildApp()
await app.listen({ port: config.port, host: '0.0.0.0' })
console.log(`OpenHut Cloud (${config.env}) on ${config.url}, port ${config.port}`)

every(rules.tickEveryMs, 'machines', () => machines.tick())
every(rules.tickEveryMs, 'webhooks', () => queue.deliverAll())
every(rules.syncEveryMs, 'sync', () => sync.all())
every(MINUTE, 'checks', () => runChecks())
every(15 * MINUTE, 'sweep', () => machines.sweep())
