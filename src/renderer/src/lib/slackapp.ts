/**
 * The Slack app a person makes for moho when they add an account with tokens: what it may do, as them, and what it is told
 * of. Slack's page for making an app takes it whole (an "app manifest"), so nothing has to be filled in there.
 */
const SCOPES = [
  'bookmarks:read', 'bookmarks:write', 'canvases:read', 'canvases:write', 'channels:history', 'channels:read', 'channels:write', 'chat:write',
  'dnd:read', 'dnd:write', 'emoji:read', 'files:read', 'files:write', 'groups:history', 'groups:read', 'groups:write',
  'im:history', 'im:read', 'im:write', 'mpim:history', 'mpim:read', 'mpim:write', 'pins:read', 'pins:write',
  'reactions:read', 'reactions:write', 'reminders:read', 'reminders:write', 'search:read', 'stars:read', 'stars:write',
  'team:read', 'usergroups:read', 'usergroups:write', 'users.profile:read', 'users.profile:write', 'users:read', 'users:read.email', 'users:write'
]

const EVENTS = [
  'message.channels', 'message.groups', 'message.im', 'message.mpim', 'reaction_added', 'reaction_removed', 'channel_archive', 'channel_deleted',
  'channel_left', 'channel_rename', 'channel_shared', 'channel_unarchive', 'channel_unshared', 'dnd_updated_user', 'emoji_changed', 'group_archive',
  'group_close', 'group_deleted', 'group_left', 'group_open', 'group_rename', 'group_unarchive', 'im_close', 'im_created', 'im_open',
  'member_joined_channel', 'member_left_channel', 'pin_added', 'pin_removed', 'star_added', 'star_removed', 'subteam_created', 'subteam_updated',
  'team_join', 'user_change', 'user_huddle_changed'
]

export const SLACK_APP_MANIFEST = {
  display_information: { name: 'moho' },
  oauth_config: { scopes: { user: SCOPES } },
  settings: { event_subscriptions: { user_events: EVENTS }, org_deploy_enabled: false, socket_mode_enabled: true, token_rotation_enabled: false }
}

/** Slack's page for making an app, with moho's filled in. */
export const slackAppUrl = (): string => `https://api.slack.com/apps?new_app=1&manifest_json=${encodeURIComponent(JSON.stringify(SLACK_APP_MANIFEST))}`
