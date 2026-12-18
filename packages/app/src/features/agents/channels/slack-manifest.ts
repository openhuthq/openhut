export function slackManifest({ id, name, base }: { id: string; name: string; base: string }) {
  const display = name.slice(0, 35)
  const url = `${location.origin}${base}/inbox/slack/${id}`
  return {
    _metadata: { major_version: 1, minor_version: 1 },
    display_information: { name: display, description: `${display}, an OpenHut agent`.slice(0, 140), background_color: '#1a1a2e' },
    features: {
      app_home: { home_tab_enabled: false, messages_tab_enabled: false, messages_tab_read_only_enabled: false },
      bot_user: { display_name: display, always_online: true },
    },
    oauth_config: {
      scopes: {
        bot: ['app_mentions:read', 'channels:history', 'channels:join', 'channels:read', 'chat:write', 'files:read', 'files:write', 'groups:history', 'groups:read',
          'mpim:history', 'mpim:read', 'reactions:read', 'reactions:write', 'users:read', 'users:read.email'],
      },
    },
    settings: {
      event_subscriptions: {
        request_url: url,
        bot_events: ['app_mention'],
      },
      interactivity: { is_enabled: true, request_url: url },
      org_deploy_enabled: false,
      socket_mode_enabled: false,
      token_rotation_enabled: false,
    },
  }
}

export const slackCreateUrl = (agent: { id: string; name: string; base: string }) => `https://api.slack.com/apps?new_app=1&manifest_json=${encodeURIComponent(JSON.stringify(slackManifest(agent)))}`
