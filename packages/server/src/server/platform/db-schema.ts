import type { ColumnType, Generated } from 'kysely'
import type { McpScope } from '@openhut/common/team/mcp.ts'
import type { ConnectionKind } from '@openhut/common/connections/connection.ts'

type Timestamp = ColumnType<Date, Date | string | undefined, Date | string>
type Optional = ColumnType<string | null, string | null | undefined, string | null>

export interface Database {
  org: { id: string; slug: string; name: string; needs_model: Generated<boolean>; compute_granted: Optional; compute_used: Generated<string>; compute_out: Generated<boolean>; created_at: Generated<Date> }
  migration: { id: string; ran_at: Generated<Date> }
  account: { id: string; email: string; name: Generated<string>; picture: string | null; email_verified: Generated<boolean>; two_factor_enabled: Generated<boolean>; approved_at: Timestamp | null; created_at: Generated<Date>; updated_at: Generated<Date> }
  member: { org_id: Generated<string>; mcp_feedback: Generated<boolean>; id: string; account_id: string; role: 'owner' | 'admin' | 'member'; created_at: Generated<Date>; removed_at: Timestamp | null }
  session: { id: string; token: string | null; token_hash: string | null; account_id: string; device: string | null; ip_address: string | null; user_agent: string | null; expires_at: Timestamp; created_at: Generated<Date>; updated_at: Generated<Date> }
  auth_account: { id: string; account_id: string; provider_id: string; user_id: string; password: string | null; created_at: Generated<Date>; updated_at: Generated<Date> }
  two_factor: { id: string; secret: string; backup_codes: string; user_id: string; verified: Generated<boolean> }
  oauth_resource: { id: string; identifier: string; name: string; created_at: Timestamp; updated_at: Timestamp }
  oauth_consent: { id: string; client_id: string; user_id: string | null }
  oauth_refresh_token: { id: string; client_id: string; user_id: string }
  oauth_access_token: { id: string; client_id: string; user_id: string | null }
  mcp_app: { org_id: Generated<string>; id: string; member_id: string; client_id: string; name: string; host: string | null; device: string | null; country: string | null; ip: string | null; scopes: McpScope[]; created_at: Generated<Date>; last_used_at: Timestamp | null }
  code: { org_id: Generated<string>; id: string; kind: 'invite' | 'password_reset' | 'phone' | 'telegram' | 'oauth' | 'github_install'; token_hash: string | null; member_id: string | null; data: Generated<string>; expires_at: Timestamp; created_at: Generated<Date> }
  setting: { org_id: Generated<string>; name: string; value: string }
  agent: { org_id: Generated<string>;
    id: string; name: string; owner_id: string; instructions: string; soul: Generated<string>; effort: Generated<'low' | 'medium' | 'high' | 'xhigh'>; summary: Generated<string>; face: Generated<string | null>; profile: Generated<string | null>; featured: Generated<boolean>
    model: string; fallback_model: string | null; helper_models: Generated<string>; net: number; computer_id: Generated<string | null>
    code_execution: Generated<boolean>; web_browser: Generated<boolean>; browser_profile_id: Generated<string | null>; coders: Generated<string[]>; shared: Generated<boolean>
    awake: Generated<boolean>; channel_key: string; token_epoch: Generated<number>; compute_usd: Generated<number>; compute_seconds: Generated<number | null>; compute_billed: Generated<string>
    compute_sent: Generated<string>; compute_box: Generated<string | null>; compute_before_usd: Generated<number>; compute_before_seconds: Generated<number>; last_active_at: Timestamp | null; created_at: Generated<Date>
  }
  event: { org_id: Generated<string>; id: string; name: string; properties: ColumnType<Record<string, unknown>, string, string>; created_at: Date | string; sent_at: Timestamp | null }
  team_computer: { org_id: Generated<string>; id: string; name: string; address: Optional; key_hash: string | null; cpus: number | null; memory_gb: number | null; created_at: Timestamp; last_used_at: Timestamp | null }
  agent_access: { org_id: Generated<string>; agent_id: string; member_id: string; kind: 'use' | 'sidebar' }
  message: { org_id: Generated<string>; id: string; thread_id: string; body: string; session: string | null; created_at: Generated<Date> }
  channel: { org_id: Generated<string>; id: string; agent_id: string; kind: 'slack' | 'telegram' | 'discord'; status: 'connected' | 'linking'; account: string | null; owner_address: string; secrets: string; open: boolean; allowed: string; names: Generated<string>; created_at: Generated<Date> }
  connection: { org_id: Generated<string>;
    id: string; kind: ConnectionKind; name: string; account: Generated<string>; sign_in: Generated<boolean>; owner_id: string; config: string
    everyone: Generated<boolean>; created_at: Timestamp; changed_by: Generated<string | null>; reconnected_at: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>
  }
  connection_access: { org_id: Generated<string>; id: string; connection_id: string; agent_id: string; created_at: Timestamp }
  tool_call: { org_id: Generated<string>;
    id: Generated<string>; at: Timestamp; agent_id: string; connection_id: string | null; tool: string; reason: string
    outcome: 'allowed' | 'asked' | 'denied' | 'failed'; ms: number; approved_by: Generated<string | null>; problem: Generated<'auth' | null>
  }
  tool_rule: { org_id: Generated<string>; agent_id: string; connection_id: string; tool: string; state: 'allow' | 'ask' | 'deny'; changed_by: string; changed_at: Generated<Date> }
  thread: { org_id: Generated<string>; id: string; agent_id: string; root_id: Optional; key: string | null; title: string; origin: string; channel: Generated<string>; place: ColumnType<string | null, string | null | undefined, string | null>; archived_at: ColumnType<Date | null, Date | null | undefined, Date | null>; title_by: Generated<'auto' | 'person'>; progress_state: Generated<'working' | 'needs_you' | 'blocked' | 'in_review' | 'done' | null>; waiting_on: Generated<string | null>; steps: ColumnType<{ text: string; done: boolean }[], string | undefined, string>; progress_at: Generated<Date | null>; created_at: Generated<Date> }
  thread_member: { org_id: Generated<string>; thread_id: string; email: string; seen_at: Timestamp | null; mentioned_at: Timestamp | null }
  turn: { org_id: Generated<string>; id: string; thread_id: string; agent_id: string | null; created_at: Generated<Date> }
  turn_chunk: { org_id: Generated<string>; turn_id: string; seq: number; chunk: ColumnType<unknown, string, string> }
  agent_skill: { org_id: Generated<string>; agent_id: string; path: string; body: string; built_in: Generated<boolean>; edited: Generated<boolean>; updated_at: Generated<Date> }
  memory_page: { org_id: string; id: string; topic: string; title: string; body: string; links: string[]; revision: number; redirect: string | null; question: string | null }
  memory_change: { org_id: string; revision: number; author: string; actor_id: string; source: string; event_id: string | null; summary: string; changes: string; created_at: Generated<Date> }
  memory: { org_id: Generated<string>; agent_id: string; entries: string[]; updated_at: Generated<Date> }
  chat_file: { org_id: Generated<string>; agent_id: string; name: string; media_type: string; body: ColumnType<Buffer | null, Buffer | null | undefined, Buffer | null>; size: number | null; md5: string | null; staged: Generated<boolean>; thread_id: Optional; kind: Generated<'upload' | 'file'>; path: Optional; message_id: Optional; created_at: Generated<Date> }
  loop_session: { org_id: Generated<string>; agent_id: string; key: string; session: string; updated_at: Generated<Date> }
  avatar: { org_id: Generated<string>; agent_id: string; platform: 'github' | 'discord'; sha256: string | null; png: string | null; url: string | null; nick: Generated<boolean> }
  github_intro: { org_id: Generated<string>; agent_id: string; thread: string }
  incident: { org_id: Generated<string>; agent_id: string; chat_id: string; key: string; message_id: string; created_at: Generated<Date> }
  delegation: { org_id: Generated<string>;
    thread_id: string; parent_id: string; lead_id: string; created_at: Generated<Date>; coder: string | null; cwd: string | null; flags: Generated<string>; session: Generated<string>
    private_draft: Generated<boolean>; status: 'working' | 'paused' | 'done' | 'failed' | null; outcome: 'done' | 'failed' | null; reply_id: string | null; read_to: Generated<number>; restarts: Generated<number>; answered_at: Generated<Date>; finished_at: Timestamp | null
  }
  push_device: { org_id: Generated<string>; token: string; member_id: string; session_id: string | null; created_at: Generated<Date> }
  push_setting: { org_id: Generated<string>; member_id: string; value: string }
  push_sent: { org_id: Generated<string>; thread_id: string; message_id: string }
  post: { org_id: Generated<string>; seq: Generated<number>; agent_id: string; platform: string; chat_id: string; place: string; text: string; incident: string | null; created_at: Generated<Date> }
  agent_key: { org_id: Generated<string>; id: string; agent_id: string; name: string; hosts: string; placement: Generated<'header' | 'body'>; header: string; value: string; created_at: Generated<Date>; used_at: Timestamp | null }
  received: { org_id: Generated<string>; key: string; at: Timestamp }
  routine: { org_id: Generated<string>;
    id: string; agent_id: string; name: string; origin: string; plan: Generated<string>; at: Timestamp | null; cron: string | null; zone: Generated<string | null>; until: Timestamp | null; next_run_at: Timestamp | null
    run_status: 'failed' | null; run_at: Timestamp | null; run_text: string | null; failures: Generated<number>; created_by: Generated<string | null>; created_at: Generated<Date>
  }
  webhook: { org_id: Generated<string>;
    id: string; agent_id: string; name: string; secret: string; threads: Generated<'group' | 'each'>; filter: string | null; fingerprint: string | null; thread: string | null; card: string | null
    skipped: Generated<number>; last_at: Timestamp | null; refused_at: Timestamp | null; created_by: Generated<string | null>; created_at: Generated<Date>
  }
  delivery: { org_id: Generated<string>;
    id: string; webhook_id: string; agent_id: string; fingerprint: string; group_key: string | null; text: string; sample: string | null; seen: Generated<number>
    thread_id: string | null; message_id: string | null; last_at: Timestamp | null; created_at: Generated<Date>
  }
  webhook_thread: { org_id: Generated<string>; webhook_id: string; group_key: string; thread_id: string }
  app_signin: { org_id: Generated<string>; id: string; actor: string; secret: string; expires: Date }
  app_hosting: { org_id: Generated<string>; id: string; config: string }
  team_app_address: { org_id: Generated<string>; name: string; app: string }
  team_app: {
    org_id: Generated<string>; id: string; artifact: string | null; bot: string; owner: string | null; slug: string; title: string; version: number; html: string
    release: string; viewers: string[]; live: number | null; resources: string; lease: string | null; locked_until: Timestamp | null
  }
  artifact: { org_id: Generated<string>;
    id: string; agent_id: string | null; created_by: string; title: string; titled: Generated<boolean>; access: Generated<'private' | 'team' | 'link'>; people: Generated<string[]>; entry: Generated<string>
    share_token: string | null; ver: Generated<number>; created_at: Generated<Date>; updated_at: Generated<Date>
  }
  artifact_file: { org_id: Generated<string>; artifact_id: string; path: string; type: string; key: string | null; size: number | null; body: ColumnType<Uint8Array | null, Uint8Array | null | undefined, Uint8Array | null>; from_ver: Generated<number>; to_ver: number | null }
  artifact_version: { org_id: Generated<string>; artifact_id: string; ver: number; title: string; note: Generated<string>; created_at: Generated<Date> }
  template: { org_id: Generated<string>; id: string; agent_id: string; name: string; face: string | null; summary: string; instructions: string; connections: string[]; shared_by: string; created_at: Generated<Date> }
  thread_link: { org_id: Generated<string>;
    thread_id: string; url: string; kind: 'pr' | 'issue'; label: string; repo: string | null; number: number | null; title: string | null; state: string | null
    checks: 'passing' | 'failing' | 'pending' | null; head: string | null; etag: string | null; fails: Generated<number>; checked_at: Timestamp | null; merged_at: Timestamp | null; created_at: Generated<Date>
  }
  ask: { org_id: Generated<string>;
    id: string; agent_id: string; kind: string; input: string; title: string; why: string; origin: string
    status: Generated<'open' | 'done' | 'declined' | 'expired' | 'undone'>; note: string | null; reply: string | null; told: Generated<boolean>; created_at: Generated<Date>
    answered_at: Timestamp | null; expires_at: Timestamp | null; carry_on_at: Timestamp | null; member_id: string | null; wake_id: string | null; about: string | null; snoozed_until: Timestamp | null; posted: Generated<string | null>
  }
  chat_identity: { org_id: Generated<string>; platform: string; user_id: string; member_id: string; linked_at: Generated<Date> }
}
