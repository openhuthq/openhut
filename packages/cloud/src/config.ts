const env = process.env

const list = (value: string | undefined, fallback: string[]) => value ? value.split(',').map((each) => each.trim()).filter(Boolean) : fallback

export const config = {
  port: Number(env.PORT ?? 8790),
  env: env.CLOUD_ENV ?? 'dev',
  url: (env.CLOUD_URL ?? 'http://cloud.localhost:8790').replace(/\/$/, ''),
  databaseUrl: env.DATABASE_URL,
  dataDir: env.PGLITE_DIR,
  secret: env.CLOUD_SECRET ?? 'dev-secret-change-me-dev-secret-change-me',
  devSignIn: env.DEV_SIGN_IN === '1',
  googleClientId: env.GOOGLE_CLIENT_ID,
  googleClientSecret: env.GOOGLE_CLIENT_SECRET,
  githubApp: env.OPENHUT_GITHUB_APP ? JSON.parse(env.OPENHUT_GITHUB_APP) as Record<string, unknown> : undefined,
  openrouterApi: env.OPENROUTER_API ?? 'https://openrouter.ai/api/v1',
  openrouterKey: env.OPENROUTER_PROVISIONING_KEY,
  boatApi: env.BOAT_API ?? 'https://boat.dev/api/v1',
  boatKey: env.BOAT_API_KEY,
  boatSize: env.BOAT_SIZE ?? 'small',
  installPort: Number(env.INSTALL_PORT ?? 8787),
  appDir: env.CLOUD_APP_DIR ?? '/opt/openhut-app',
  opsWebhook: env.OPS_WEBHOOK_URL,
  heartbeatUrl: env.HEARTBEAT_URL,
  webhookPaths: list(env.WEBHOOK_PATHS, ['POST /inbox/', 'POST /api/slack/events', 'POST /api/telegram/']),
  slackPaths: list(env.SLACK_PATHS, ['POST /api/slack/events']),
  spendPerHourAlertUsd: Number(env.SPEND_PER_HOUR_ALERT_USD ?? 20),
}

export const MINUTE = 60_000
export const rules = {
  welcomeMicros: 5_000_000,
  maxOwnedOrgs: 3,
  floorMicros: 250_000,
  startMicros: 50_000,
  startsPerDay: 50,
  idleMs: 10 * MINUTE,
  wakeTimeoutMs: 90_000,
  preWakeMs: MINUTE,
  preWakeEveryMs: 2 * MINUTE,
  syncEveryMs: 5 * MINUTE,
  tickEveryMs: 30_000,
  driveEveryMs: 250,
  driveForMs: 5 * MINUTE,
  holdMs: 20_000,
  updateTimeoutMs: 15 * MINUTE,
  snapshotEveryMs: 24 * 60 * MINUTE,
  keepSnapshots: 1,
  orphanAgeMs: 15 * MINUTE,
  deleteAfterMs: 7 * 24 * 60 * MINUTE,
  reserved: [
    'api', 'auth', 'oauth', 'login', 'logout', 'sign-in', 'sign-out', 'signin', 'signout', 'signup', 'billing', 'settings', 'organizations', 'orgs',
    'new', 'start', 'admin', 'assets', 'static', 'health', 'status', 'docs', 'help', 'www', 'app', 'internal', 'cloud', 'mail', 'dev', 'account', 'me',
    '_next', 'favicon.ico', 'robots.txt', '.well-known',
  ],
}

export const COOKIE = 'oh_cloud'
