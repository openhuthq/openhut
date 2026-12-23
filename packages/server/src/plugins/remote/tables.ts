import { sql, type Kysely } from 'kysely'
import type { Database } from '../../server/platform/db-schema.ts'
import { HOME_ORG } from '../../server/platform/org-scope.ts'

export async function createTables(db: Kysely<Database>): Promise<void> {
  await sql`create table if not exists jwks (id text primary key, public_key text not null, private_key text not null, created_at timestamptz not null, expires_at timestamptz, alg text, crv text)`.execute(db)
  await sql`create table if not exists oauth_client (
    id text primary key, client_id text unique not null, client_secret text, client_discovery_id text, disabled boolean, skip_consent boolean, enable_end_session boolean, subject_type text,
    scopes jsonb, client_credentials_scopes jsonb, user_id text references account(id) on delete cascade, created_at timestamptz, updated_at timestamptz, name text, uri text, icon text, contacts jsonb, tos text, policy text,
    software_id text, software_version text, software_statement text, redirect_uris jsonb not null, post_logout_redirect_uris jsonb, backchannel_logout_uri text, backchannel_logout_session_required boolean,
    token_endpoint_auth_method text, application_type text, jwks text, jwks_uri text, grant_types jsonb, response_types jsonb, require_pkce boolean, dpop_bound_access_tokens boolean, reference_id text, metadata jsonb)`.execute(db)
  await sql`create table if not exists oauth_resource (
    id text primary key, identifier text unique not null, name text not null, access_token_ttl integer, refresh_token_ttl integer, signing_algorithm text, signing_key_id text, allowed_scopes jsonb, custom_claims jsonb,
    dpop_bound_access_tokens_required boolean, disabled boolean, created_at timestamptz, updated_at timestamptz, policy_version integer, metadata jsonb)`.execute(db)
  await sql`create table if not exists oauth_client_resource (
    id text primary key, client_id text not null references oauth_client(client_id) on delete cascade, resource_id text not null references oauth_resource(identifier) on delete cascade, metadata jsonb, created_at timestamptz,
    unique (client_id, resource_id))`.execute(db)
  await sql`create table if not exists oauth_refresh_token (
    id text primary key, token text unique not null, client_id text not null references oauth_client(client_id) on delete cascade, session_id text references session(id) on delete set null,
    user_id text not null references account(id) on delete cascade, reference_id text, authorization_code_id text, resources jsonb, requested_user_info_claims jsonb, expires_at timestamptz not null, created_at timestamptz not null,
    revoked timestamptz, rotated_at timestamptz, rotation_replay_response text, rotation_replay_expires_at timestamptz, auth_time timestamptz, confirmation jsonb, scopes jsonb not null)`.execute(db)
  await sql`create table if not exists oauth_access_token (
    id text primary key, token text unique not null, client_id text not null references oauth_client(client_id) on delete cascade, session_id text references session(id) on delete set null,
    user_id text references account(id) on delete cascade, reference_id text, authorization_code_id text, resources jsonb, requested_user_info_claims jsonb, refresh_id text references oauth_refresh_token(id) on delete cascade,
    expires_at timestamptz not null, created_at timestamptz not null, revoked timestamptz, confirmation jsonb, scopes jsonb not null)`.execute(db)
  await sql`create table if not exists oauth_consent (
    id text primary key, client_id text not null references oauth_client(client_id) on delete cascade, user_id text references account(id) on delete cascade, reference_id text, resources jsonb, requested_user_info_claims jsonb,
    scopes jsonb not null, created_at timestamptz not null, updated_at timestamptz not null)`.execute(db)
  await sql`create table if not exists oauth_client_assertion (id text primary key, expires_at timestamptz not null)`.execute(db)
  await sql`create index if not exists oauth_refresh_token_user on oauth_refresh_token (user_id, client_id)`.execute(db)
  await sql`create index if not exists oauth_refresh_token_code on oauth_refresh_token (authorization_code_id)`.execute(db)
  await sql`create index if not exists oauth_consent_user on oauth_consent (user_id, client_id)`.execute(db)
  await sql`create table if not exists mcp_app (
    org_id text not null default ${sql.lit(HOME_ORG)}, id text primary key, member_id text not null references member(id) on delete cascade, client_id text not null references oauth_client(client_id) on delete cascade,
    name text not null, host text, device text, country text, ip text, scopes text[] not null, created_at timestamptz not null default now(), last_used_at timestamptz, unique (member_id, client_id))`.execute(db)
}
