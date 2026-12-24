import { telemetryTeamName } from '@openhut/common/telemetry.ts'

// A suggestion in the fragment stays in the browser until the owner submits the form.
export function setupName(hash: string): string {
  const name = new URLSearchParams(hash.slice(1)).get('team')
  return telemetryTeamName(name) ?? ''
}
