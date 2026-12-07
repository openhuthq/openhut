import type { ColumnType, Generated } from 'kysely'
import type { ConnectionKind } from '@openhut/common/connections/connection.ts'

type Timestamp = ColumnType<Date, Date | string | undefined, Date | string>

export interface Database {
  org: { id: string; slug: string; name: string; owner_email: string; created_at: Generated<Date> }
  install_setting: { org_id: Generated<string>; name: string; value: string }
  person: { org_id: Generated<string>; id: string; email: string; name: Generated<string>; picture: ColumnType<string | null, string | null | undefined, string | null>; pass: string | null; role: 'owner' | 'admin' | 'member'; created_at: Timestamp; removed_at: Timestamp | null }
  session: { org_id: Generated<string>; hash: string; person_id: string; expires_at: Timestamp }
  invite: { org_id: Generated<string>; hash: string; role: 'admin' | 'member'; created_by: string; expires_at: Timestamp }
  password_reset: { org_id: Generated<string>; hash: string; person_id: string; expires_at: Timestamp }
  phone_sign_in: { org_id: Generated<string>; hash: string; person_id: string; expires_at: Timestamp; session_hash: string | null; device: string | null; signed_in_at: Timestamp | null }
  computer: { org_id: Generated<string>; id: string; name: string; token_hash: string; expires_at: Timestamp | null; version: string | null; gvisor: boolean | null; update_error: string | null; seen_at: Timestamp | null; created_at: Generated<Date> }
  agent: { org_id: Generated<string>;
    id: string; name: string; owner_id: string; instructions: string; model: string; fallback_model: string | null; helper_models: Generated<string>; net: number
    awake: Generated<boolean>; last_active_at: Timestamp | null; code_execution: Generated<boolean>; web_browser: Generated<boolean>; face: Generated<string | null>; token_epoch: Generated<number>; channel_key: string; created_at: Timestamp
    runs_on: Generated<string | null>; changed_by: Generated<string | null>; shared: Generated<boolean>; people: Generated<string>; owner: Generated<string | null>
    notify: Generated<string | null>; summary: Generated<string>; profile: Generated<string | null>; featured: Generated<boolean>; harness: Generated<'hermes' | 'claude-code'>
  }
  subscription: { org_id: Generated<string>; person_id: string; provider: 'claude' | 'codex'; secret: string; created_at: Generated<Date> }
  credit_consent: { org_id: Generated<string>; thread_id: string; person_id: string | null; created_at: Generated<Date> }
  channel: { org_id: Generated<string>; id: string; agent_id: string; kind: 'slack' | 'telegram' | 'discord'; status: 'connected' | 'linking'; account: string | null; owner_address: string; secrets: string; open: boolean; allowed: string; created_at: Timestamp }
  connection: { org_id: Generated<string>;
    id: string; kind: ConnectionKind; name: string; account: Generated<string>; sign_in: Generated<boolean>; owner_id: string; config: string
    everyone: Generated<boolean>; created_at: Timestamp; changed_by: Generated<string | null>; reconnected_at: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>
  }
  connection_grant: { org_id: Generated<string>; id: string; connection_id: string; agent_id: string; created_at: Timestamp }
  connection_event: { org_id: Generated<string>;
    id: Generated<string>; at: Timestamp; agent_id: string; connection_id: string | null; tool: string; reason: string
    outcome: 'allowed' | 'asked' | 'denied' | 'failed'; ms: number; approved_by: Generated<string | null>; problem: Generated<'auth' | null>
  }
  tool_permission: { org_id: Generated<string>; agent_id: string; connection_id: string; tool: string; state: 'allow' | 'ask' | 'deny'; changed_by: string; changed_at: Generated<Date> }
  record: { org_id: Generated<string>; key: string; collection: string; id: string; parent: string | null; ver: number; value: string; secret: string | null; personal: boolean; deleted: boolean }
  chat_thread: { org_id: Generated<string>; id: string; agent_id: string; key: string | null; title: string; origin: string; channel: Generated<string>; place: ColumnType<string | null, string | null | undefined, string | null>; archived_at: ColumnType<Date | null, Date | null | undefined, Date | null>; title_by: Generated<'auto' | 'person'>; created_at: Generated<Date> }
  thread_member: { org_id: Generated<string>; thread_id: string; email: string; joined_at: Timestamp | null; seen_at: Timestamp | null; archived_at: Timestamp | null; mentioned_at: Timestamp | null }
  thread_turn: { org_id: Generated<string>; id: string; thread_id: string; agent_id: string | null; created_at: Generated<Date> }
  thread_chunk: { org_id: Generated<string>; turn_id: string; seq: number; chunk: ColumnType<unknown, string, string> }
  github_face: { org_id: Generated<string>; agent_id: string; sha256: string; png: string; url: string | null }
  discord_profile: { org_id: Generated<string>; agent_id: string; face: string | null; nick: boolean }
  github_thread: { org_id: Generated<string>; agent_id: string; thread: string }
  post_incident: { org_id: Generated<string>; agent_id: string; chat_id: string; key: string; message_id: string; created_at: Generated<Date> }
  agent_post: { org_id: Generated<string>; seq: Generated<number>; agent_id: string; platform: string; chat_id: string; place: string; text: string; incident: string | null; created_at: Generated<Date> }
  github_install_wait: { org_id: Generated<string>; ask_id: string; actor: string; permissions: string; known: string; created_at: Generated<Date> }
  agent_secret: { org_id: Generated<string>; id: string; agent_id: string; name: string; hosts: string; header: string; value: string; created_at: Generated<Date>; used_at: Timestamp | null }
  inbound_event: { org_id: Generated<string>; key: string; at: Timestamp }
  telegram_code: { org_id: Generated<string>; hash: string; channel_id: string; agent_id: string; kind: 'claim' | 'invite'; sealed: string | null; expires_at: Timestamp }
  inbox_source: { org_id: Generated<string>;
    id: string; agent_id: string; kind: 'schedule' | 'webhook'; name: string; origin: string; created_at: Generated<Date>
    plan: Generated<string>; at: Timestamp | null; cron: string | null; until: Timestamp | null; next_run_at: Timestamp | null
    run_id: string | null; run_status: 'open' | 'told' | 'quiet' | 'failed' | null; run_picked_at: Timestamp | null; run_at: Timestamp | null
    run_text: string | null; failures: Generated<number>; secret: string | null; last_at: Timestamp | null; created_by: Generated<string | null>
    threads: Generated<'group' | 'each'>
    filter: string | null; fingerprint: string | null; thread: string | null; card: string | null; skipped: Generated<number>
  }
  inbox_thread: { org_id: Generated<string>; source_id: string; group_key: string; thread_id: string }
  inbox_item: { org_id: Generated<string>;
    id: string; source_id: string; agent_id: string; fingerprint: string | null; text: string; group_key: string | null; told: Generated<boolean>; created_at: Generated<Date>
    seen: Generated<number>; last_at: Timestamp | null; sample: string | null; thread_id: string | null; message_id: string | null
  }
  sign_in: { org_id: Generated<string>;
    state: string; actor: string; actor_id: string; kind: string; name: string; existing_id: string | null; data: string
    status: 'pending' | 'working' | 'done' | 'failed'; connection_id: Generated<string | null>; error: Generated<string | null>; expires_at: Timestamp; created_at: Generated<Date>
  }
  artifact: { org_id: Generated<string>;
    id: string; agent_id: string; created_by: string; title: string; titled: Generated<boolean>; access: Generated<'private' | 'team' | 'link'>; people: Generated<string[]>; entry: Generated<string>
    share_token: string | null; ver: Generated<number>; created_at: Generated<Date>; updated_at: Generated<Date>
  }
  artifact_file: { org_id: Generated<string>; artifact_id: string; path: string; type: string; body: Uint8Array }
  task: { org_id: Generated<string>;
    id: string; agent_id: string; title: string; details: string | null; state: Generated<'todo' | 'doing' | 'blocked' | 'review' | 'done' | 'canceled'>; blocked_on: string | null
    origin: string | null; thread_id: string | null; origin_label: string; steps: ColumnType<{ text: string; done: boolean }[], string | undefined, string>; created_at: Generated<Date>; updated_at: Generated<Date>; closed_at: Timestamp | null
  }
  team_template: { org_id: Generated<string>; id: string; agent_id: string; name: string; face: string | null; summary: string; instructions: string; apps: string[]; shared_by: string; created_at: Generated<Date> }
  task_pr: { org_id: Generated<string>;
    task_id: string; url: string; repo: string; number: number; title: string | null; state: Generated<'open' | 'merged' | 'closed' | 'gone'>; checks: 'passing' | 'failing' | 'pending' | null
    head: string | null; etag: string | null; fails: Generated<number>; checked_at: Timestamp | null; merged_at: Timestamp | null; created_at: Generated<Date>
  }
  task_issue: { org_id: Generated<string>; task_id: string; url: string; key: string; title: string | null; state: string | null; created_at: Generated<Date> }
  task_activity: { org_id: Generated<string>;
    id: string; task_id: string; kind: 'note' | 'state' | 'pr' | 'issue'; by_kind: 'agent' | 'user' | 'github'; by_id: string | null; by_name: string; text: string | null
    state: 'todo' | 'doing' | 'blocked' | 'review' | 'done' | 'canceled' | null; pr_number: number | null; pr_event: 'opened' | 'merged' | 'closed' | null; told: Generated<boolean>; created_at: Generated<Date>
  }
  task_ask: { org_id: Generated<string>; ask_id: string; task_id: string; answered: Generated<boolean> }
  ask: { org_id: Generated<string>;
    id: string; agent_id: string; kind: string; input: string; title: string; why: string; origin: string
    status: Generated<'open' | 'done' | 'declined' | 'expired' | 'undone'>; note: string | null; reply: string | null; told: Generated<boolean>; created_at: Generated<Date>
    answered_at: Timestamp | null; expires_at: Timestamp | null; carry_on_at: Timestamp | null; remind_at: Timestamp | null; person_id: string | null; wake_id: string | null
  }
}
