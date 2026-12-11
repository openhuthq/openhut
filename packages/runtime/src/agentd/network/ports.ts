import { fileURLToPath } from 'node:url'

export const FIREWALL = fileURLToPath(new URL('../../../../../install/agents-firewall.sh', import.meta.url))
export const AGENT_API_PORT = 8642
export const RESOLV = '/etc/agentd/resolv.conf'
export const ID = /^ag_[a-z0-9]{8}$/
export const SCREEN_PORT = 6080
export const SCREEN_PORTS = [6080, 5901, 9223]
