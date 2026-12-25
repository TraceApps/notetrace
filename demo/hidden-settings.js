// Settings sections that need a server, or a key nobody should type into a demo.
export const HIDDEN_SETTINGS = new Set([
  'ai', 'cooktrace', 'email', 'users', 'auth', 'apitokens', 'webhooks', 'backup', 'updates', 'notifications',
]);

export const HIDDEN_SETTINGS_NOTE = {
  text: "This demo leaves out settings that need a server, like users, backups, email and the Trace assistant. They're all in the full app.",
  link: 'See all settings',
  url: 'https://traceapps.github.io/docs/notetrace/settings/',
};
