import { config } from '../config.ts'
import { boat } from './boat.ts'
import { docker } from './docker.ts'
import { memory } from './memory.ts'
import { podman } from './podman.ts'
import type { Computers } from './computer.ts'

// The only place that knows which kind of computer this server uses. Everything else asks `computers`.
export const computers: Computers = config.fakeComputers ? memory : config.boatUrl ? boat : config.server ? podman : docker
