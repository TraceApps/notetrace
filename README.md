<h1 align="center">NoteTrace</h1>

<p align="center"><b>Trace Every Thought</b></p>

<p align="center">A self-hosted notes app: quick to capture, easy to find, and it works offline.<br/>
No accounts, no telemetry, no cloud sync unless you opt in.</p>

<p align="center">
  <img src="public/icons/logo.png" alt="NoteTrace" width="180" />
</p>

<p align="center">
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-AGPL--3.0-blue"></a>
  <a href="https://github.com/traceapps/notetrace/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/traceapps/notetrace?label=release&color=orange"></a>
  <a href="https://github.com/traceapps/notetrace/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/traceapps/notetrace/total?label=downloads&color=brightgreen"></a>
  <a href="https://github.com/traceapps/notetrace/stargazers"><img alt="Stars" src="https://img.shields.io/github/stars/traceapps/notetrace?style=social"></a>
  <a href="https://traceapps.github.io/docs/getting-started/compose/"><img alt="Platform" src="https://img.shields.io/badge/platform-Web%20%7C%20Android%20%7C%20Wear%20OS%20%7C%20Docker-lightgrey"></a>
  <br/>
  <a href="https://traceapps.github.io/docs/notetrace/"><img alt="Documentation" src="https://img.shields.io/badge/docs-traceapps.github.io-8A2BE2?logo=readthedocs&logoColor=white"></a>
  <a href="https://github.com/traceapps/notetrace/pkgs/container/notetrace"><img alt="GHCR" src="https://img.shields.io/badge/ghcr.io-traceapps%2Fnotetrace-181717?logo=github&logoColor=white"></a>
  <a href="https://hub.docker.com/r/traceapps/notetrace"><img alt="Docker Hub pulls" src="https://img.shields.io/docker/pulls/traceapps/notetrace?logo=docker&logoColor=white&label=docker%20pulls&color=2496ED"></a>
  <a href="https://hosted.weblate.org/engage/notetrace/"><img alt="Translation status" src="https://hosted.weblate.org/widget/notetrace/svg-badge.svg"></a>
</p>

<p align="center">
  <b>Coming to Apple devices:</b> the Trace apps have no iPhone app yet, because building and testing one needs a Mac and an iPhone.
  <a href="https://ko-fi.com/traceapps">Chip in on Ko-fi</a>. Self-hosting stays free either way.
</p>

---

**[Try the demo](https://traceapps.github.io/notetrace/).** Runs in your browser with sample notes. Sharing, sync, Trace and server settings aren't included.

**Jump to:** [What it is](#what-notetrace-is) · [Status](#status) · [Install](#install) · [Env vars](#env-vars) · [Docs](https://traceapps.github.io/docs/notetrace/)

---

## What NoteTrace is

NoteTrace is a self-hosted home for everyday notes: open it and start typing, with notes, checklists, and reminders in a clean card grid, plus the polish and a few of the advanced features that simple note apps leave out.

It's built to replace whatever you're using now, and to take your notes with you when you move:

- **Google Keep**, if you want the same card grid, checklists, colors, labels, and reminders without Google. Import straight from Takeout, photos included.
- **Evernote**, if you only ever used the everyday part of it. Import your `.enex` files with their images and tags.
- **Apple Notes** and **OneNote**, through Markdown, so the notes land as notes rather than as a wall of text.
- **Memos** and **Blinko**, if you want real checklists, reminders, and a grid instead of a timeline. Import straight from your server or a backup.
- **Obsidian**, **Joplin**, and other Markdown vaults, for the short notes and lists that don't belong in a knowledge base. NoteTrace stores Markdown too, with the same `[[links]]`, so nothing gets locked in.
- **Simplenote**, **Standard Notes**, and the note app that came with your phone, if you want one place that syncs everywhere and is yours.

Whatever you come from, everything goes back out again: export the lot as Markdown with images, any time.

**It works with no connection.** The Android app runs fully offline, either standalone or syncing to your server when it can reach it. The PWA does too, once you've installed it: it opens with no connection, shows the notes, images, and voice notes it has already seen, and lets you keep writing. New notes, edits, ticks, colors, labels, and reminders wait in an outbox and go up when you're back, merged the same way the phone's changes are, and open tabs stay in step with each other. Pictures and drawings you add offline go up with the rest, and a recording waits on the device until it can upload. Adding any other kind of file needs a connection, as do sharing, version history, and imports; the app says so rather than failing quietly. That makes the PWA usable on iPhone, where there's no native app yet.

It runs as a single Docker container on your own hardware, with a PWA for the browser and a native Android app for your phone. Fourth app in the Trace family alongside [NutriTrace](https://github.com/traceapps/nutritrace), [LiftTrace](https://github.com/traceapps/lifttrace), and [CookTrace](https://github.com/traceapps/cooktrace).

## Principles

- **Self-hosting is and will remain free.** The server, PWA, and source code will never be paywalled.
- **No trackers, no analytics, no telemetry.** NoteTrace doesn't phone home; your usage is invisible to anyone but you.
- **Your data stays on your hardware.** No central server, no cloud sync that can read it; nothing leaves your network unless you opt into a third-party integration (an AI provider, a push service).
- **Open source under AGPL-3.0.** Every line that touches your data is readable.

---

![NoteTrace notes grid: pinned notes and checklists with reminders and labels, the sidebar with labels, and the Capture a thought bar](docs/screenshots/01-notes.png)

---

## Status

Stable since v1.0.0. What it does today:

- **Notes and checklists.** Card grid with a pinned section and quick capture, checklists with drag to reorder, sorting A to Z, and pasting a whole list at once, images on any note, labels with colors and icons, sixteen note colors, archive, trash with a 30-day purge, full-text search (Ctrl+K), and version history.
- **A real editor.** Markdown underneath, with bold, italic, underline, highlight, links, headings, quotes, code, tables, lists that indent, and checkboxes inside a text note. Select text and a small bar offers the common ones; slash commands and keyboard shortcuts cover the rest. Undo for deleted items and attachments. Make a note **Read Only** and it opens for reading, safe from a stray tap or Cut, with Edit a tap away.
- **Templates and printing.** Save a note as a template and start new notes from it. Print a note or save it as a PDF, from the browser or the Android app.
- **Reminders.** One-off or repeating (daily, weekly, monthly, yearly), kept at the same local time across daylight saving. Android fires them as exact alarms even with the app closed, the browser shows them while NoteTrace is open, and the server delivers them through your push service and a `reminder.fired` webhook.
- **Sharing.** Share a note or list with other accounts on your server, with view or edit access. Pin, archive, labels, and reminders stay personal. Or make a public link: anyone with it reads the note without an account, and chat apps show a preview of it.
- **Import and export.** Google Keep (Google Takeout, images included), Evernote (.enex), Memos (straight from your Memos server), Blinko backups, and Markdown files (Obsidian, Joplin, and other Markdown exports). Export everything as a Markdown ZIP with images.
- **Links and timeline.** `[[Note title]]` links with suggestions as you type and a Linked From section on the linked note; renaming a note updates the links. Switch the grid to a timeline grouped by day.
- **Voice notes.** Start one from Capture a thought, the + button, a home screen shortcut, or `v`. Pause while recording, with a level meter; the Android app keeps recording with the screen off, for up to 3 hours. Scrub the waveform, change the play speed, and pick up where you left off. Audio files, shared recordings, and Google Keep's voice recordings come in too (converted by the server's built-in ffmpeg when needed). Trace transcribes each one with timestamps you can tap, splitting long recordings to fit the provider.
- **Image text.** Trace reads the text in images, so a photo of a receipt or a whiteboard turns up in search.
- **Trace in your notes.** Tidy Up, Expand, Summarize, Make a Checklist, or your own Custom Instruction from the editor, and a Trace chat that can find, create, and update notes, check items off, and set reminders. The same note tools are on the MCP endpoint for external AI agents.
- **Tasks and List layout.** A Tasks view of checklist items with due dates and of checklists you choose to show there, grouped by due date or list, with a daily Tasks Due notification. A List layout with grouping by label, color, or date that opens the note beside the list on wide screens.
- **Fast with thousands of notes.** Notes draw a screenful at a time as you scroll; search, Select All, and the keyboard still cover the whole library.
- **Offline in the browser.** The installed web app opens without a connection, shows the notes, images, and voice notes it has seen, and lets you write. Edits, new notes, ticks, colors, labels, and reminders wait in an outbox and go up when you're back, merged the same way the phone's changes are. Open tabs stay in step, and a voice note whose upload fails waits on the device and goes up later.
- **Organize fast.** Filter search by type, color, and label; search marks the matching words and shows when a match came from a voice note or an image; select many notes and pin, color, label, remind, archive, or trash them at once; drag notes into your own order; nest labels (`Home/Garage`) and list them A to Z, by most used, or in an order you drag; a Shared with Me view; and link previews on cards, fetched by your server.
- **Foldables and screen sizes.** Navigation that fits the screen, a layout remembered per screen, the open note moving between full screen and the side pane as you fold and unfold, and layouts that keep content off the crease when a foldable is half open.
- **Polish.** A sidebar that collapses to icons, keyboard shortcuts (press `?`), slash commands in the editor, compact cards, swipe to archive and pull to refresh on phones, and a note that grows out of its card when opened.
- **CookTrace shopping list.** Your CookTrace list, live, in a Shopping List view grouped by aisle: check items off, add to it, and clear what's bought, offline too. Send a checklist's open items to it. The same item from two recipes shows once, with the amounts added up.
- **Share from anywhere.** Share text, links, photos, and audio into a new note from any Android app or into the installed web app, and an optional fingerprint, face, or PIN app lock on Android.
- **Home screen widgets.** A quick note bar with buttons for a list, a voice note, and a drawing, a scrolling list of your notes that opens the one you tap, and a New Note tile in the quick settings.
- **Drawings and files.** Draw on any note, and attach files of any kind alongside images and recordings.

The foundation it shares with the other Trace apps:

- **Accounts.** Multi-user with OIDC SSO (Authentik, Keycloak, Pocket ID, Authelia, and others) and [two-step sign-in](https://traceapps.github.io/docs/auth/two-step/) with an authenticator app.
- **Backups.** Full-database zip, scheduled auto-backups, portable export, Android local-backup zip.
- **Android app.** Offline local mode or server-connected differential sync.
- **In-app updates.** Stable and Dev channels, same as the rest of the family.
- **Trace AI.** Multi-provider assistant (Claude / OpenAI / Gemini / any OpenAI-compatible endpoint).
- **Push notifications.** Apprise, Gotify, and ntfy.
- **Integrations.** API tokens, webhooks, an MCP endpoint, and a public API that lets another app add notes and tasks with a token that can do nothing else ([Public API](https://traceapps.github.io/docs/notetrace/public-api/)).
- **Accessibility.** Dialogs hold and return focus, switches say what they are, landmarks and headings are in place, and text meets contrast targets, checked with an automated audit.

Planned work is in [ROADMAP.md](ROADMAP.md).

---

## Apps

- **Web (PWA).** Any modern browser. Add to home screen for a full-screen app-like experience.
- **Android.** Signed APK on the [Releases page](https://github.com/traceapps/notetrace/releases/latest). Local mode is fully offline; connected mode syncs to your server.
- **Wear OS.** A watch app for Wear OS 3 and up: notes, checklists, the shopping list, and reminders, with a tile and a watch face complication. With a server it talks to it itself, so it works with the phone out of range; in Local mode it works through the phone. It pairs itself when you open NoteTrace on the phone.
- **iOS.** Not currently available.

---

## Install

Published to two registries with identical tag sets: `ghcr.io/traceapps/notetrace` (primary) and `traceapps/notetrace` on [Docker Hub](https://hub.docker.com/r/traceapps/notetrace) (mirror).

**Unraid:** NoteTrace is in Community Applications. Search for NoteTrace in the Apps tab; the template sets the port, the appdata folders and the settings. Fill in JWT Secret before the first start.

Minimal `docker-compose.yml`:

```yaml
services:
  notetrace:
    image: ghcr.io/traceapps/notetrace:latest
    container_name: notetrace
    ports:
      - "3004:3004"
    volumes:
      - ./data/db:/data/db
      - ./data/uploads:/data/uploads
    environment:
      # Optional: your own session secret (openssl rand -base64 48). Unset, NoteTrace makes and keeps one.
      # - JWT_SECRET=
      - DB_PATH=/data/db/notetrace.db
      - UPLOADS_PATH=/data/uploads
    restart: unless-stopped
```

Generate the JWT secret with `openssl rand -base64 48`, then:

```bash
docker compose up -d
```

Open `http://localhost:3004` and a first-run wizard walks you through creating an admin account. See [DEPLOY.md](DEPLOY.md) for the full walkthrough.

---

## Env vars

| Variable | Default | Purpose |
|---|---|---|
| `JWT_SECRET` | a generated `session-secret.key` next to the database | Secret that sessions are signed with. A long random string (`openssl rand -base64 48`). |
| `DB_PATH` | `/data/db/notetrace.db` | SQLite file inside the container. |
| `UPLOADS_PATH` | `/data/uploads` | Uploaded images and server-side backups. |
| `PORT` | `3004` | Port the server listens on inside the container. |
| `BASE_URL` | - | Mount at a subpath, e.g. `/notetrace`. |
| `PUBLIC_URL` | - | The full address people open the app at, subpath included (e.g. `https://notes.example.com`). Links in emails (password reset, invites, sharing) use it. Unset, they use an address an admin has opened the app at. The server also takes it as the app's own address when it refuses changes sent from other sites' pages: set it if your reverse proxy passes neither the public `Host` nor `X-Forwarded-Host`; otherwise changes from a browser are refused (403, `cross_site`) over plain http, and over https from older browsers without `Sec-Fetch-Site` (such as Safari before 16.4). |
| `LOG_LEVEL` | `info` | `error` \| `warn` \| `info` \| `debug`. |
| `INSECURE_COOKIES` | `0` | Set `1` to send the sign-in cookie over plain HTTP too. The cookie is HTTPS-only by default, so at a plain `http://` address other than `localhost` (a LAN IP, an Unraid WebUI link) the browser drops it and signing in loops back to the sign-in page; the sign-in and setup screens say so. Use `1` only on a trusted LAN, and leave it `0` behind HTTPS. See [Plain-HTTP LAN](https://traceapps.github.io/docs/getting-started/lan-http/). |
| `TZ` | `UTC` | The server's time zone, such as `America/New_York` (needs no tzdata). Names backups and runs a backup schedule that has no time zone of its own, `BACKUP_TIME` included. Set it in the container's environment and restart. |
| `MAX_SESSION_HOURS` | `8760` | Session-length cap in hours. Lower for shared / kiosk machines. |
| `RECOVERY_TOKEN` | - | Passphrase for Locked Out? on the login page: reset two-step sign-in for one account (16 characters or more), or disable user management (lockout recovery). |
| `TWO_STEP_KEY` | a generated `two-step.key` next to the database | Key that locks two-step sign-in secrets. Leave it unset unless you keep secrets outside the data folder. See [DEPLOY.md](DEPLOY.md#two-step-sign-in). |
| `OIDC_APP_LINK_TOKEN` | on | `off` refuses single sign-on from older Android builds that take their sign-in in the deep link. On by default. See [DEPLOY.md](DEPLOY.md#sessions). |
| `FRAME_ANCESTORS` | - | Addresses allowed to show NoteTrace inside a frame, such as a dashboard (`https://home.example.com`; several separated by spaces or commas). By default only NoteTrace itself may. If you show NoteTrace inside a dashboard (Homarr, Organizr, Home Assistant), it shows blank after this update until you set `FRAME_ANCESTORS` to the dashboard's address, for example `FRAME_ANCESTORS=https://home.example.com`. Origins only; a path is ignored. A proxy that already sets its own frame-ancestors for the dashboard needs `FRAME_ANCESTORS` too. |
| `UPDATE_CHECK` | - | `off` stops the server asking GitHub about new releases for good, whatever Settings, Updates says. Unset, the setting decides (off until someone turns it on). |
| `BACKUP_UPLOAD_MAX_MB` | `512` | Upload cap for restore-from-zip. |
| `BACKUP_SCHEDULE` | - | `off` \| `daily` \| `weekly` \| `monthly`. Locks the UI field when set. |
| `BACKUP_TIME` | - | Auto-backup time (HH:MM, container TZ). Locks the UI field. |
| `BACKUP_RETENTION` | - | How many auto-backups to keep. |
| `DEFAULT_LANGUAGE` / `DEFAULT_DATE_FORMAT` / `DEFAULT_TIME_FORMAT` | each device's language and region | What everyone who hasn't chosen their own starts with. Each one set locks it in Settings > Users > Defaults for Everyone. Values as `.env.example` lists them. |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` / `SMTP_SECURE` | - | Password reset + invite email. Without SMTP, invites fall back to a copyable link. |
| `AI_PROVIDER` / `AI_API_KEY` / `AI_MODEL` / `AI_BASE_URL` / `AI_ENABLED` | - | Lock Trace to a server-side provider. |
| `AI_TRANSCRIBE_MODEL` | provider default | Speech-to-text model for voice notes when Trace is set by env (`gpt-transcribe` on OpenAI, `whisper-1` on OpenAI-compatible servers). |
| `OIDC_ISSUER` / `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET` (or numbered `OIDC_PROVIDER_N_*`) | - | OIDC SSO provider(s). Env-defined providers are read-only in the UI. |
| `OIDC_ID_TOKEN_SIGNED_RESPONSE_ALG` (or `OIDC_PROVIDER_N_...`) | RS256 if offered | Algorithm the provider signs ID tokens with, such as `ES256` or `EdDSA`. Unset: RS256 when the provider offers it, otherwise the first one it lists, so Kanidm works without it. Set it only for a provider that lists several and signs with one that isn't RS256. |
| `MCP_ENABLED` / `MCP_WRITE_ENABLED` / `MCP_DESTROY_ENABLED` | unset | Model Context Protocol endpoint and its write / destructive tiers. |
| `WEBHOOKS_ENABLED` | unset | Outgoing signed webhooks. |
| `ALLOW_PRIVATE_LINK_PREVIEWS` | unset | Show link previews for links to LAN, loopback, or Docker network addresses. |
| `FFMPEG_PATH` / `FFPROBE_PATH` | `ffmpeg` / `ffprobe` | Audio tools for converting voice recordings and splitting long ones for transcription. The Docker image includes a small audio-only build; set these when running outside Docker. |

Env values take priority over Settings-UI values and lock the field for all users. The full annotated list is in [.env.example](.env.example).

---

## Data persistence

Bind-mount two host directories: the SQLite database (`DB_PATH` dir) and uploads (`UPLOADS_PATH`, which also holds `uploads/backups/`). The container is stateless beyond these two volumes.

## Updating

```bash
docker compose pull
docker compose up -d
```

Schema migrates on startup. Images are multi-arch (linux/amd64 + linux/arm64).

---

## Tech stack

Svelte 5 (compat mode) + Vite 8 PWA · Capacitor 9 Android · Node.js + Express 5 + better-sqlite3 · JWT httpOnly cookies + OIDC 1.0 (PKCE + state + nonce) · multi-arch Docker via GitHub Actions → GHCR + Docker Hub.

---

## Trace family

Part of the **TraceApps** family. Sister apps: [NutriTrace](https://github.com/traceapps/nutritrace) for nutrition tracking, [LiftTrace](https://github.com/traceapps/lifttrace) for weightlifting, [CookTrace](https://github.com/traceapps/cooktrace) for recipes and cooking. Docs for the family at [traceapps.github.io/docs](https://traceapps.github.io/docs/).

---

## Translations

NoteTrace is translated with [Weblate](https://weblate.org/), a free web platform for libre translation projects. No coding required: pick your language, translate the strings, submit. Missing strings fall back to English, so a partial translation is safe to use.

Start translating at [hosted.weblate.org/projects/notetrace/](https://hosted.weblate.org/projects/notetrace/). See [CONTRIBUTING.md](CONTRIBUTING.md#translations) for guidance (note-taking terms, proper nouns, tone).

---

## More

[ROADMAP.md](ROADMAP.md) · [CONTRIBUTING.md](CONTRIBUTING.md) · [PRIVACY.md](PRIVACY.md)

## Support

NoteTrace is free to self-host and always will be. No paid tier, nothing behind a donation, no telemetry. It's built and maintained by one person.

**The current goal is a Mac and an iPhone.** None of the Trace apps run properly on an iPhone, because building and testing for iOS needs Apple hardware, plus the developer accounts for both app stores. That comes to about $1,300, and the itemised breakdown is on the [Support page](https://traceapps.github.io/docs/support/).

Helping doesn't have to cost anything: starring the repo, reporting bugs with detail, and translating all count, and stars are how self-hosted projects get found.

[![Ko-fi](https://img.shields.io/badge/Ko--fi-Toward_a_Mac_and_iPhone-FF5E5B?logo=ko-fi&logoColor=white)](https://ko-fi.com/traceapps) [![GitHub Sponsors](https://img.shields.io/badge/GitHub_Sponsors-Sponsor_monthly-EA4AAA?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/TraceApps?metadata_app=notetrace&metadata_from=readme)

## License

[AGPL-3.0](LICENSE): entire codebase including the Android app source.
