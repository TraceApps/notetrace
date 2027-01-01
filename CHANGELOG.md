# Changelog

All notable changes to NoteTrace are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

---

## [Unreleased]

### Added

- **Paste a whole list into a checklist.** Each line becomes its own item, without its bullet or number, and `- [x]` lines come in checked. One Undo takes it all back out. Before, the list went into a single item.
- **Sort a checklist A to Z**, from More Options, with Undo. Numbers sort by value (2 before 10), and it works offline.
- **Hide a label's notes from the Notes page.** In Edit Labels, the eye beside a label keeps its notes, pinned ones and nested labels included, off the Notes page and the Android widget, on every device. They still show under the label, in search, Reminders and Tasks, and a line on the Notes page says how many are hidden and shows them when tapped. Asked for by @adkeyz ([#52](https://github.com/TraceApps/notetrace/issues/52)).

### Changed

- **Voice notes use OpenAI's current speech model.** OpenAI shuts the old ones down on February 26, 2027. New transcripts use `gpt-transcribe`, and a saved `gpt-4o` one is sent as it. `whisper-1`, which adds timestamps, stays if you chose it until that day, then changes by itself. Your own Whisper server isn't affected.
- **Switching text to a checklist also removes `•` bullets**, not just `-`, `*`, `+` and numbers.
- **The web app and server run on current versions of their main components**, including Svelte 5.63, Vite 8, the note editor, the PDF viewer, Express, SQLite, the page router, email and single sign-on. The browsers and Android versions NoteTrace opens in stay the same.
- **The Android and watch apps are built on current tools**: Capacitor 9, newer Android and Wear OS libraries, and a smaller database library that takes about 10 MB off the phone app. They still run on Android 8 and Wear OS 3 and up, and an update keeps your notes and settings.
- **Import JSON adds to what you have, everywhere.** In the Android app used without a server it replaced everything on the phone. Now nothing is erased or changed: notes already here stay as they are, also if you've edited them since, so importing a file twice adds nothing the second time. To replace everything, use Restore From ZIP.
- **Exported files leave out tokens, keys and public note links**, so a file is safer to pass on. Files the Android app saved before this can still hold them.
- **The Strong password policy catches more easy passwords**, such as one made from your own name, or a date. It applies when someone chooses a new password; existing ones keep working.

### Fixed

- **Trace answers from an older phone app when the server is set to GPT-4o.** On a server with `AI_MODEL=gpt-4o` or `gpt-4o-mini`, which now go out as GPT-6 Luna, questions that looked something up failed in an app older than 1.2.0.
- **Export JSON saves your notes.** On a server, the file held only your settings, and Import JSON brought only settings back. It now holds your notes with their checklists, labels and earlier versions, your Trace chat and settings, and Import JSON adds them to any account or to the Android app without a server. Pictures and files aren't in it; Full Backup has those. From the Android app without a server they are in it, and another phone gets them back. **If you kept a JSON export as a backup, make a new one after updating.**
- **An email address waiting to be confirmed is in the Full Backup.** After a restore, an address someone had just changed and not confirmed yet counted as confirmed. It now waits for confirmation as it did before.
- **Restoring an earlier version of a checklist keeps its due dates in the Android app without a server.** They were lost, with their repeats.
- **A picture that's no longer on the server is reported as missing.** The server answered with the app's own page, which a phone could keep as if it were the picture.
- **Undoing a deleted item keeps the order you dragged.** The list went back to its earlier order on screen until you reopened the note.
- **PDFs open on older browsers and Android phones.** Where the browser or Android's web view was a few versions behind, a PDF had no preview picture, couldn't be searched, and the viewer said it couldn't be shown.
- **The microphone on the Capture a thought bar starts recording right away.** It opened the recorder and waited for a second click on Record.
- **Back right after first setup no longer reopens the setup screens.**
- **Update notices no longer cover the title of an open note.** They wait underneath until you close it.
- **Phone backups reach Documents on Android 10.** The app couldn't write there, so scheduled backups were never saved. Android asks once for access to files.
- **Backups made on the phone hold everything.** In the Android app without a server, a backup now includes your settings and profile, and no longer writes API keys, passwords or tokens into the file. The phone you restore on keeps its own keys, app lock and backup schedule.
- **Restoring a phone backup works fully or changes nothing.** A damaged file or full storage could leave half of your notes and still say the backup was restored. Pictures also show after restoring on another phone, and the app says so when a file couldn't be included in a backup.
- **Export JSON on a connected phone includes changes not sent yet**, and works while the server can't be reached.
- **A server restore refuses a file that isn't a NoteTrace backup.** It wiped everything instead. A backup from an older version with single sign-on set up restores again, and a restore that fails leaves your data as it was. If single items can't be restored, it brings back the rest and says how many.
- **Full Backup holds your pictures and files on a server without `UPLOADS_PATH` set.** It looked in the wrong folder and left them out without saying so. The setup in the README sets it, and those backups were fine. If yours doesn't, make a new backup after updating.
- **Clear All Data clears everything it says.** Labels, checklist items, attachments, public links, shares, earlier versions and Trace's chat were left behind. In the Android app without a server it deleted nothing, and on a connected phone, unsent notes came back.
- **Clear All Settings also stops what it cleared.** A push service or CookTrace link you had cleared kept working.
- **Settings search finds every setting by its full name, in your language.** Typing "Accent Color" or "Keyboard Shortcuts" found nothing. It also scrolls to more of the settings it finds.
- **The notes you choose for your watch are the ones it shows.** With the phone connected to a server, the watch could show other notes or none. If yours are wrong, choose them again in Settings > Notes.
- **Push All sends pictures and files too.** A server that had lost its data got the notes back without their attachments listed.

### Security

- **Usernames and email addresses are always shown as plain text** on the Forgot Password, Reset Password and Accept Invite pages. One written as HTML could change the page.
- **Dependency updates:** `glob` 15.0.21, `minimatch` 11.0.33 and `tar` 8.2.4, tools used only while building the app (the server and the Android apps don't include them). `npm audit` reports 0 for the app and the server.
- **Signing out ends that session on the server too.** Sign Out used to clear the session on your device only, so a copy of it kept working until it ran out. The server now refuses a signed-out session right away, from the web app, the Android app and Disconnect alike.

---

## [1.2.1] - 2027-01-01

Patch release with security fixes only: problems reported privately for NutriTrace, which shares this code, and one more found while fixing them. Update as soon as you can if your server has single sign-on set up, or runs without a `JWT_SECRET` of its own.

> **Upgrade note.** A server without its own `JWT_SECRET` (unset, or a value copied from an example) makes its own secret the first time it starts and keeps it in `session-secret.key` next to the database, so everyone signs in once more. Keep that file with your data. If your server ran that way, look over User Management once for accounts or admins you don't recognize. If your `RECOVERY_TOKEN` is a value copied from an example, Locked Out? stops working until you set your own. Servers with their own values change nothing. The Android and watch apps need no update for these fixes.

### Security

- **The app's single sign-on link is only shown again to the browser that started the sign-in.** Since 1.2.0 the link back to the Android app was offered a second time to anyone who knew that sign-in's address, so a person who got someone to open a sign-in they had started could end up with that person's session. Servers with single sign-on set up were affected. Thanks @Cosmess for the report.
- **Sessions are never signed with a value anyone can read.** A server started without `JWT_SECRET`, or with the placeholder from the examples, signed sessions with a public value, so anyone could sign in as an administrator. Such a server now makes its own secret the first time it starts and keeps it in `session-secret.key` next to the database; everyone signs in once more. Keys and tokens it had stored under the public value (single sign-on client secrets and AI keys) are locked again with its own secret at the next start. Servers with their own `JWT_SECRET` were not affected and change nothing. The example values once shown for `RECOVERY_TOKEN` and `TOKEN_ENC_KEY` are treated the same way: a `RECOVERY_TOKEN` copied from an example no longer works for Locked Out? until you set your own. Thanks @furkan-arslan-sec for the report.
- **Single sign-on never links itself to an account by an email the account set itself.** Confirming a changed email with your password proved the account was yours, not the address, so an account could name someone else's address and receive that person's first single sign-on. The same goes for an account made at first single sign-on with an email the provider didn't mark as verified. To use single sign-on with an email you added or changed yourself, link the provider in Profile > Linked Accounts. An email an account set and confirmed before this update can't be told apart from one it was given, so admins with single sign-on may want to look over the emails in User Management once. Thanks @zachariah-mithani, @abdelrahmanwesamgad, @Cosmess and @danielmarinhom for the reports.
- **An invite only works while the admin who made it is still an admin.** An invite link kept working for its 7 days after the admin who made it was demoted or removed, so a former admin could come back through a link made earlier, as an admin if the invite said so. Invites from someone who is no longer an admin are refused and removed. A password reset link also stops working once the password is changed another way, and does nothing while password sign-in is turned off. Thanks @danielmarinhom for the report.
- **Sharing a note by email reaches the account that was given the address.** When two accounts name the same email, a share goes to the one an admin, an invite or single sign-on gave it to, not to one that typed it in itself. A username is matched first.
- **A Full Backup keeps which emails an account set itself**, so single sign-on doesn't link by one after a restore either.

---

## [1.2.0] - 2026-12-25

Minor release. Big themes: a demo you can try in the browser, tables and Read Only notes, more ways for Trace to help while you write, two-step sign-in, a public API for adding notes, a watch app that works without a server, an Android app that connects over plain HTTP at home, and a long round of sync, sign-in and security fixes.

> **Upgrade note.** Pull the new server image and update both the phone and the watch app. Most installs need nothing else. Four things to know:
>
> - **NoteTrace inside a dashboard** (Homarr, Organizr, Home Assistant) shows blank until you set `FRAME_ANCESTORS` to the dashboard's address.
> - **If saving fails with "This change came from a page on another address"**, set `PUBLIC_URL` to the address you open NoteTrace at. See [If changes are refused](https://traceapps.github.io/docs/getting-started/reverse-proxy/#cross-site-refused).
> - **Behind a sign-in proxy** (Authelia, an Authentik outpost, VoidAuth, Cloudflare Access), let `/api/` through for the Android app. See [The Android app behind a sign-in proxy](https://traceapps.github.io/docs/getting-started/reverse-proxy/#android-behind-a-login).
> - **Running from source** now needs Node 24.

### Added

- **A demo in your browser.** Try NoteTrace with sample notes at [traceapps.github.io/notetrace](https://traceapps.github.io/notetrace/), no install or account needed. Your changes stay in that browser. Sharing, sync, Trace and server settings aren't included.
- **Tables in text notes** ([#26](https://github.com/TraceApps/notetrace/issues/26)). Add one from the formatting bar or with `/table`; Tab moves between cells, and the bar adds and deletes rows and columns. They're saved as Markdown, and a note that already had a table no longer loses it on the next edit. Thanks @harikiran-lab for the request.
- **Read Only notes** ([#30](https://github.com/TraceApps/notetrace/issues/30)). Turn it on in More Options and a note opens for reading: you can still copy, follow links and tick items, and Edit unlocks it for one visit. Trace and MCP agents leave it alone. Thanks @harikiran-lab for the request.
- **Expand and Custom Instruction in Ask Trace** ([#23](https://github.com/TraceApps/notetrace/issues/23)). Expand turns short notes into full sentences, and Custom Instruction does what you type ("Translate to Spanish"). You see the result first, and the old text stays in version history. Thanks @harikiran-lab for the request.
- **Two-step sign-in.** Settings > Profile can ask for a code from an authenticator app after your password, in the browser and the Android app, with ten recovery codes for a lost phone. [Guide](https://traceapps.github.io/docs/auth/two-step/)
- **A public API for adding notes and tasks** ([#42](https://github.com/TraceApps/notetrace/issues/42)). A token with the new `notes:create` scope lets another app, such as an email client or an automation, add a note or a task and do nothing else. Thanks @harikiran-lab for the proposal. [Guide](https://traceapps.github.io/docs/notetrace/public-api/)
- **The watch works without a server.** With the phone in Local mode, the watch reads your notes and reminders from the phone and saves ticks, spoken notes and finished reminders there. It also updates itself to the phone's release while charging. Thanks @wretchedxx for the idea in LiftTrace.
- **The Android app connects over plain HTTP to a server on your own network.** Enter an address such as `http://192.168.1.20:3004`, read the warning that the connection isn't encrypted, and choose Connect Anyway. A server elsewhere still needs HTTPS. Thanks @systems-monitor for the request in NutriTrace. [Guide](https://traceapps.github.io/docs/getting-started/lan-http/#the-android-apps)
- **Paste a picture to start a note** ([#49](https://github.com/TraceApps/notetrace/issues/49)). Press Ctrl+V (⌘V on a Mac) on the notes page and a new note opens with the picture attached; you can paste one into Trace's message box too. Thanks @DavidPerezIngeniero for the request, and @librarian for the Trace part.
- **Right-to-left writing** ([#21](https://github.com/TraceApps/notetrace/issues/21)). Arabic and Hebrew lines, and lines mixing them with English, read the right way in notes, checklists, cards, public links, printing and Trace's chat. Thanks @mmBesar for the request.
- **Defaults for Everyone.** An admin can pick the language, date format and time format that anyone who hasn't chosen their own starts with, in Settings > Users or with `DEFAULT_*` environment variables. Without one, each device's region decides. Thanks @stupleb for the idea.

### Changed

- **Trace's model lists are current.** Claude Sonnet 5.6, Opus 5.6 and Fable 5.2 are added. GPT-4o and GPT-4o mini leave the list: OpenAI shuts them down on January 14, 2027, so anyone still on one is moved to GPT-6 Luna, the replacement OpenAI names. Any other model you already chose keeps working.
- **Trace shows what it did.** Each reply lists the steps it took, with how many items each one touched and any that failed. A step the model only wrote out as text is no longer shown as if it were the answer. Thanks @Neliel999 for the report in CookTrace.
- **Creating an API token asks for your password**, and new tokens can expire: 30 days, 90 days (the default), 1 year or No Expiry. Tokens you already have keep working.

### Fixed

- **Sync keeps the newest edit of each part of a note, not of the whole note.** Renaming a note on the web and ticking something on the phone before it synced used to put the old name back, and an offline edit could be dropped entirely. Titles, text, labels, checklist items and settings now each keep their own newest change, on the web, Android and the watch.
- **A server that stops answering counts as no connection within seconds.** On hotel Wi-Fi or a weak signal, the web app could sit on an empty page for minutes and lose the note you were writing. It now opens with your notes, and new edits wait to be sent.
- **Restoring a backup restores the phones too.** Notes, labels and items made after the backup stayed on connected phones; now they go.
- **Scheduled backups run in your time zone and are named in it** ([#44](https://github.com/TraceApps/notetrace/issues/44)). Thanks @marinierb for the report.
- **Tasks Due notifications work on Android** ([#46](https://github.com/TraceApps/notetrace/pull/46)). They arrive at the time you set, and tapping one opens Tasks. Thanks @khivus for the fix.
- **Back in the Android app does what you expect.** It goes one step inside a tab, then to Notes, then offers to exit, instead of walking through every tab you had opened. Thanks @sreich for the report in CookTrace.
- **The Android app stays clear of the system bars and the keyboard.** On newer Android versions the top of each screen could sit under the clock and the keyboard could cover what you were typing; the clock and battery icons also stay readable when the theme changes.
- **Home screen shortcuts open in the running app** instead of restarting it, so nothing waiting to save is lost.
- **Single sign-on works in more setups.**
  - Providers that sign with ES256 or EdDSA, such as Kanidm ([#47](https://github.com/TraceApps/notetrace/issues/47), thanks @bonsairobo).
  - The Android app with Brave, and with an older Android System WebView.
  - The Android app behind a sign-in proxy, which now says what's in the way ([#36](https://github.com/TraceApps/notetrace/issues/36), thanks @harikiran-lab).
- **NoteTrace installs and updates behind a sign-in proxy** ([#37](https://github.com/TraceApps/notetrace/pull/37)). A reload after an update brings the new version at once, and an ended proxy session opens its sign-in page. Thanks @harikiran-lab for the fix.
- **The Android app says when a reverse proxy blocks it** ([#48](https://github.com/TraceApps/notetrace/issues/48)). Some proxies, Cosmos Cloud by default, remove headers the app needs, and signing in looped. The app now says what to change, and the sign-in page has **Use a different server**. Thanks @Sinnertje for the report.
- **Trace gives fuller, more dependable answers.**
  - It can go through all your notes instead of stopping at "Too many tool call rounds" ([#34](https://github.com/TraceApps/notetrace/issues/34)), and long replies are no longer cut off ([#32](https://github.com/TraceApps/notetrace/pull/32)). Thanks @harikiran-lab.
  - An empty reply, a model stuck on one lookup, a reply stopped by the provider's safety check, or a wrong server key each says so. Thanks @jsapede for two of the reports.
  - Newer Claude models that think before they answer work through long requests, and in reading the text in a picture.
  - Models that answer in content blocks, such as Mistral 5 Flash, show their text. Thanks @knew3be for the report in NutriTrace and @BalderSKY for the fix.
  - It connects the first time its settings are filled in, with or without `/v1` in the address ([#18](https://github.com/TraceApps/notetrace/issues/18), thanks @harikiran-lab).
  - Ask Trace keeps its answer when you click elsewhere ([#35](https://github.com/TraceApps/notetrace/issues/35), thanks @harikiran-lab).
- **Popups open on top, and Escape closes one at a time** ([#39](https://github.com/TraceApps/notetrace/pull/39)). The reminder's calendar used to open underneath it. Titles on page banners are also readable on every accent and theme. Thanks @harikiran-lab for the fix.
- **On a phone, the line you're typing stays in view** instead of going behind the toolbar.
- **Pasting cells from a spreadsheet pastes the text**, not a picture of it as well.
- **Evernote exports and Blinko backups can be picked in the Android app.** Thanks @sreich for the report in CookTrace.
- **A site that closes the connection early no longer restarts the server.** Thanks @devoid1 for the report in CookTrace.
- **Settings > Email can be edited again once the SMTP variables are removed.** Thanks @stupleb for the fix.

### Translations

- **NoteTrace can now be translated in the browser on [Weblate](https://hosted.weblate.org/projects/notetrace/)**, no coding needed. Spanish and Estonian are under way, thanks to David Pérez Carmona and Priit Jõerüüt.

### Security

- **Other sites can no longer act through your browser.** The server refuses changes that come from a page on another address, only accepts its own exact address instead of any that contained its name, and can't be shown inside another site's frame. A link from another site can no longer save a note or start a recording by itself.
- **Tokens and keys saved in Settings are stored encrypted**, and the ones only the server uses never reach the app. Thanks @stupleb for raising it.
- **Changing your password signs out your other devices**, and Settings > Profile has a new **Sign Out Everywhere**. Linking a sign-in provider now asks for your password first.
- **Someone you share a note with can't rewrite links in your other notes.** Renaming a shared note could change link text in notes that were never shared with them.
- **Exports and backups opened in a browser tab are no longer kept by the installed app**, where the next account on that browser could have opened them.
- **The server log hides keys and passwords** in the addresses it writes down.
- **The Docker image runs on Node 24.** Node 20 no longer gets security fixes. Thanks @mahfuz-rahman007 for the report.
- **Dependency updates.** On the server, undici 8.12.4, multer 2.5.0, body-parser 2.4.0, zod 4.6.7 and cross-spawn 7.1.2 close high-severity advisories, and nodemailer 10.5.0, hono 4.13.28, fast-uri 3.1.9 and ip-address 10.7.6 close moderate and low ones. vite 7.3.8 (critical, only for a development server open to the network) and tar (high) are build tools that never run in the server or the apps. `npm audit` reports 0 vulnerabilities in what the app and the server run; two moderate ones, in glob and minimatch, are left in tools used only to build it, until the package that brings them in moves to the fixed versions.

---

## [1.2.0-dev04] - 2026-12-23 (pre-release)

A dev pre-release of the 1.2.0 minor: paste a picture straight into a new note, defaults for everyone, and a long round of Android fixes: Tasks Due notifications, Back, Brave single sign-on, pictures over plain HTTP, and a clear message when a reverse proxy blocks the app.

### Added

- **Paste a picture on the notes page to start a note with it** ([#49](https://github.com/TraceApps/notetrace/issues/49), thanks @DavidPerezIngeniero). With no note open, Ctrl+V (⌘V on a Mac) opens a new note with the copied picture attached. With a note open, the picture goes into it. [Guide](https://traceapps.github.io/docs/notetrace/features/#images)
- **Defaults for everyone** (from [nutritrace#326](https://github.com/TraceApps/nutritrace/issues/326), thanks @stupleb). An admin can pick the language, date format and time format that anyone who hasn't chosen their own starts with, in Settings > Users > Defaults for Everyone, or set them with `DEFAULT_*` environment variables, which lock them there. Without one, each device's own region decides: a British browser starts with day-first dates and the 24-hour clock. A person's own choice always wins, and nothing is written into their settings, so a later change reaches everyone who still hasn't chosen. An account that never picked a date or time format now follows its device's region instead of the US format.

### Fixed

- **A wrong server AI key says so** (found with [cooktrace#117](https://github.com/TraceApps/cooktrace/issues/117)). With Trace set by environment variables and a wrong `AI_API_KEY`, it said "Not signed in. Sign in again to use Trace." It now says the provider refused the server's key, with the provider's own words. Reaching the limit of requests a minute, or sending too much at once, also says so instead of only an error number.
- **A picture can be pasted into a note as soon as it's open** (from [#49](https://github.com/TraceApps/notetrace/issues/49)). After opening an existing note, or one started from an image, Ctrl+V did nothing until you clicked into the text.
- **A sign-in provider's logo shows on the Android app's setup screen and in Settings, Server Connection.** When the logo is a file on your server (`/uploads/...`), these screens looked for it on the app itself, because no server is saved yet when they show; the logo stayed blank. They now load it from the server you entered.
- **Trace reads replies made of content blocks** (from [nutritrace#372](https://github.com/TraceApps/nutritrace/issues/372), fix by @BalderSKY). Mistral 5 Flash and some other models answer with a list of blocks (their thinking, then the text) instead of plain text, which showed as "[object Object]" or as an empty answer. Trace now reads the text and leaves the thinking out, and so does reading the text in a picture.
- **Pictures, avatars and videos from a plain-HTTP server show in the Android app** (from [nutritrace#194](https://github.com/TraceApps/nutritrace/issues/194)). With the server entered by IP address, such as `http://192.168.1.20:3004`, Android's web view refused every picture, voice note, video and link preview from it, and the app's logo too; only pictures already saved on the phone showed. The app now fetches them from your confirmed server itself, and the logo comes from the app. [Guide](https://traceapps.github.io/docs/getting-started/lan-http/#the-android-apps)
- **Single sign-on from the Android app works with Brave.** Brave didn't follow the server's redirect back to the app and loaded the sign-in's last step a second time, which said "Invalid or expired state", so the app never signed in. That second load now shows a page with an **Open NoteTrace** button holding the same link; tapping it finishes signing in (from [nutritrace#364](https://github.com/TraceApps/nutritrace/issues/364)). Nothing changes in browsers that open the app by themselves.
- **No app menus on the signed-out pages.** Forgot Password, Reset Password and Accept Invite, opened signed out from an email or a link, showed the bottom tab bar (and on wider screens the side menu) with the app's tabs; they're now plain pages like the sign-in screen (from [nutritrace#368](https://github.com/TraceApps/nutritrace/issues/368)).
- **The Android app says when a reverse proxy blocks it, and the sign-in page can switch servers** ([#48](https://github.com/TraceApps/notetrace/issues/48), thanks @Sinnertje). Behind a proxy that removes NoteTrace's CORS headers (Cosmos Cloud does by default), signing in from the app's first run worked, then the app went back to the sign-in page every time, and only clearing its data let you enter another server. The app now checks this when you enter the server's address, in first-run setup and in Settings > Server Connection, and says what to change instead of going on; the sign-in page says it too, and an app already signed in says it once instead of looking offline. The sign-in page also has **Use a different server**, which does what Disconnect in Settings does. [Reverse proxy](https://traceapps.github.io/docs/getting-started/reverse-proxy/#android-cors)
- **Single sign-on works with providers that sign with ES256 or EdDSA** ([#47](https://github.com/TraceApps/notetrace/issues/47), thanks @bonsairobo). Signing in through a provider such as Kanidm, which signs its ID tokens with ES256, failed on the way back to NoteTrace, because NoteTrace only accepted RS256. It still uses RS256 when the provider offers it; a provider that doesn't list RS256 now gets its own algorithm, the first it lists (one signed with a key pair before one signed with the client secret). Providers already set up and backups need no change. `OIDC_ID_TOKEN_SIGNED_RESPONSE_ALG` (or `OIDC_PROVIDER_N_ID_TOKEN_SIGNED_RESPONSE_ALG`) picks one for a provider that lists several; a name the server doesn't know is ignored with a warning in the log. [Single sign-on](https://traceapps.github.io/docs/auth/oidc/#signing-algorithm)
- **The watch asks for its update permission itself.** The first watch update needs Install unknown apps, and Android's own screen for it sent a Pixel Watch to the top of Settings, where nothing showed where it is. NoteTrace now shows Allow Updates: tap it and you land on NoteTrace's own page, where Install unknown apps then OK is all it takes, and the update installs as you come back. [Updates](https://traceapps.github.io/docs/notetrace/wear/#updates)
- **Tasks Due notifications work on Android** ([#46](https://github.com/TraceApps/notetrace/pull/46), thanks @khivus). They appear at the configured time, and tapping one opens Tasks.
- **Trace shows what it did, and never passes off a written-out tool step as an answer** (from [cooktrace#115](https://github.com/TraceApps/cooktrace/issues/115), thanks @Neliel999). Trace showed a tool call some models write out as text (like `search_notes()`) as if it were the answer, though nothing ran, and never said which tools a reply used. Each reply now lists the steps it took under it, with how many items each touched and any that failed. A step the model only wrote out is taken out of the reply, and a reply that was nothing else says nothing was done and to pick a model that supports tools. A reply that fails partway still shows the steps it already took. Replies also show light markdown (bold, lists) instead of raw asterisks.
- **Back leaves the Android app instead of walking through every tab** (from [cooktrace#99](https://github.com/TraceApps/cooktrace/issues/99), thanks @sreich). Each tab you opened was added to the back history, so back went through all of them before the app offered to exit. Now back goes one step inside a tab, from any other tab to Notes, and from Notes it offers to exit; pages left open in a tab you switched away from no longer come back. The installed web app works the same way, except that it closes from Notes without asking; a browser tab keeps the browser's usual history.
- **Evernote exports and Blinko backups can be picked in the Android app** (the same bug as [cooktrace#98](https://github.com/TraceApps/cooktrace/issues/98), thanks @sreich). The file picker in Settings > Import & Export greyed out `.enex` and `.bko` files. It now shows every file, and one that isn't an Evernote export or a Blinko backup gets a message saying what to pick.

### Security

- **Someone a note is shared with can't rewrite links in your other notes** (an access audit after [cooktrace#110](https://github.com/TraceApps/cooktrace/issues/110)). When someone you share a note with renames it, links to it change only in your notes they can edit too; before, they could have any link text rewritten across all your notes, ones never shared with them included.
- **cross-spawn** 7.1.2 closes [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m). It only affects Windows, and only the MCP library brings it in, so NoteTrace in Docker was never exposed.
- **hono** 4.13.28 and **semver** 7.8.6 on the server close [GHSA-fchq-xxfc-3c5m](https://github.com/advisories/GHSA-fchq-xxfc-3c5m) and [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6). The first only affects servers on AWS Lambda, which NoteTrace isn't.
- **Build tools updated**: vite 7.3.8 closes [GHSA-p4f5-76q4-ffq7](https://github.com/advisories/GHSA-p4f5-76q4-ffq7), which only affects a development server open to the network, and terser, tar and others are on patched versions. None of them run in the server or the apps, where `npm audit` reports 0 vulnerabilities.

---

## [1.2.0-dev03] - 2026-11-14 (pre-release)

A dev pre-release of the 1.2.0 minor. The watch works with the phone in Local mode, two-step sign-in, plain HTTP to a server on your own network, sync that keeps the newer edit of each part of a note, 1.1 backups restoring again, and a round of security fixes.

### Added

- **The watch works with the phone in Local mode** (from [lifttrace#156](https://github.com/TraceApps/lifttrace/issues/156), thanks @wretchedxx). With no server, the watch now reads your notes and reminders from the phone and saves what you do there: ticks, spoken notes and items, and reminders done. The phone's screens, reminders and widget follow at once, and a tick that waited counts from when you made it, as with a server. CookTrace's shopping list needs a server, so it isn't on the watch in Local mode. NoteTrace has to be running on the phone: when you leave the app with your watch connected, a quiet notification keeps Android from freezing it, until 30 minutes pass with nothing from the watch. If the app was closed or the phone is out of reach, the watch keeps what you did, says so, and sends it once it can. Both the phone and the watch need this release. [Local mode](https://traceapps.github.io/docs/notetrace/wear/#local-mode)
- **Paste a picture into Trace** (from [nutritrace#304](https://github.com/TraceApps/nutritrace/pull/304), thanks @librarian). Paste a screenshot or a copied image into Trace's message box to attach it, like the image button. Copied text that comes with a picture of itself, such as cells from a spreadsheet or a passage from Word, still pastes as text.
- **Two-step sign-in.** Settings > Profile > Two-Step Sign-In asks for a code from an authenticator app after your password: scan the QR code (or type the key), enter a code to turn it on, and save ten one-time recovery codes. It works in the browser and the Android app. Lost your phone? Sign in with a recovery code; an admin can reset it from Settings > Users; the owner can reset one account with the RECOVERY_TOKEN under Locked Out?, or with `docker exec notetrace npm run reset-2fa -- <username>`. Admins can require it for everyone, and a password reset link never skips the code. Single sign-on, API tokens and saved sign-ins are unchanged. (from [nutritrace#222](https://github.com/TraceApps/nutritrace/issues/222), thanks @fatman00)
- **The Android app connects over plain HTTP to a server on your own network** (from [nutritrace#194](https://github.com/TraceApps/nutritrace/issues/194)). Enter an `http://` address such as `http://192.168.1.20:3004` or `http://notetrace.local:3004`, read the warning that the connection isn't encrypted, and choose Connect Anyway; the answer is kept for that server, and Settings > Server Connection shows Not Encrypted. Only private, Tailscale, loopback and link-local addresses, one-word names, and names ending in `.local`, `.home.arpa`, `.internal` or `.lan` qualify; any other `http://` address is refused before anything is sent. HTTPS works as before. The watch uses plain HTTP only to the server the phone confirmed, once both the phone and the watch app are updated and the phone app has opened. Coming from a debug build that used plain HTTP, the app asks before it contacts the server. Debug builds now follow the same rule. Everything else the app reaches directly (update checks, ntfy, Gotify, Apprise, AI providers, pictures from elsewhere) is still HTTPS-only, as before. [Guide](https://traceapps.github.io/docs/getting-started/lan-http/)

### Fixed

- **A site that closes the connection early no longer restarts the server** (from [cooktrace#96](https://github.com/TraceApps/cooktrace/issues/96), thanks @devoid1). When a site closed the connection before NoteTrace had read the whole reply (a link preview, a picture, CookTrace, a notification service, an AI provider), the web library behind it (undici, also the one built into Node) crashed the server. The server now fetches everything with undici 8.12.4, which has the fix.
- **Pasting cells from a spreadsheet into a note pastes the text, not a picture of it.** Spreadsheets and word processors copy text together with a picture of it, and the note editor attached the picture: in the body you got the text plus a picture to delete, and in the title only the picture. Copied text now pastes as text; a screenshot or any other copied file still attaches.
- **Settings > Email can be edited again once the SMTP variables are removed** (from [nutritrace#324](https://github.com/TraceApps/nutritrace/pull/324), thanks @stupleb). Once an SMTP variable had been set, Settings > Email stayed read-only after it was removed, and saving one failed with "SMTP is configured via environment variables". An `SMTP_HOST` left empty also locked them and blanked the saved server. The lock now follows `SMTP_HOST` on every start, the same as in LiftTrace, and an empty variable no longer overwrites a saved value.
- **A backup from 1.1 restores again, and phones drop what a restore took away.** On 1.2.0-dev01 and dev02, restoring a backup made by NoteTrace 1.1 failed. After restoring a full backup, notes, labels, list items, attachments and label links made after the backup also stayed on phones, and a note shared with you after the backup stayed on yours. They now leave, and the public link of a note made after the backup no longer opens it. An invite made after the backup also stayed after the restore when the backup had none.
- **Locked Out? says what disabling user management deletes.** It said your food and diary data would be kept; it deletes every account and its notes. The words now say so.
- **Sync keeps the newer edit of each part of a note, not of the whole note.** An edit made on one device could undo a newer edit made elsewhere to a different part of the same note, checklist item, picture or label: renaming a note on the web and then ticking something on the phone before it synced put the old name back, and an edit made offline before a change elsewhere was dropped entirely. Now each field keeps its newest edit, and parts that go together (a note's text and its type, a reminder's time and repeat, an item's tick and when) stay together. A title or text that loses is still kept in version history. A delete made before a later edit no longer wins, and a setting changed earlier on the phone no longer undoes a later change. The note editor on the web now saves only the title or text you changed. Edits from an earlier Android app still count as changing everything they send.
- **Closing a note no longer puts back a rename made elsewhere.** Closing the editor sent the note's title again so links to it followed the rename, which undid a rename made on another device since your last change. Now closing only updates the links, to the note's title as it is now.
- **Picking another note beside the list closes the one open the way Done does.** In the List layout on a wide screen, tablet or unfolded phone, picking another note (by click, arrow keys or a reminder) swapped it without closing: a rename never reached the [[links]] to the note, a note you emptied stayed as a blank card, and the sidebar and lists weren't updated. The same went for switching to the grid layout and folding the phone with a note open. Leaving the page with a note open also dropped what you had typed in the last moment. An empty note you only look at while moving through the list stays.
- **Changing a note's labels keeps a label put on elsewhere.** Changing labels sent the whole set you saw, so a label put on (or taken off) on another device since was undone. Now only the labels you put on or took off change. On the web and in the Android app.
- **A tick or a reminder marked done on the watch with no connection no longer undoes a later change.** The watch sends it with when you made it, so a change made elsewhere after it stays. This needs the updated watch app and server.
- **An offline change in the Android app made before this update and one made after keep their own times.** The two went up as one change made at the later time, so the earlier one could undo a change made elsewhere in between.
- **Ticking an item no longer makes its note look newer than an offline edit of it.** On a note from before the update, a tick counted as a change of the whole note, so an edit made offline before the tick lost every field. Settings > Export no longer includes when each field last changed.
- **Choosing Light or Dark sticks when your system switches themes.** The app went light or dark with your device until it was reopened, and with System the browser bar lost your accent color.
- **Uploading an Android app's notes to a server no longer sends a webhook for each note.** When an Android app used without a server connected to one, every note it uploaded sent `note.created` as if written just then, and a reminder that had come due in the last two hours came again from the server. The Upload now sends none, as importing never did, and those reminders don't come twice. The same goes for a backup restored into the connected app. This needs the updated app too; an earlier app's Upload still sends them.
- **A server that stops answering counts as no connection within seconds.** When the connection stays up but nothing answers (a hotel or airport Wi-Fi sign-in, a weak signal, a server gone quiet behind a VPN), the installed web app waited on the browser, often for minutes: an empty page, and a note you wrote never saved. Now, with your account kept in this browser, it opens in a few seconds and shows your notes, new edits wait to be sent as they do offline, and everything goes up once the server answers again. Your whole notes list gets up to 10 seconds on a slow server, and a server that answers again is used again at once. A link's preview, Trace and update checks wait as long as they take, as before.
- **NoteTrace installs and updates behind a sign-in proxy** ([#37](https://github.com/TraceApps/notetrace/pull/37), thanks @harikiran-lab). The browser now sends the proxy's cookie when it reads the app's manifest, which a proxy such as VoidAuth, Authelia or Authentik used to turn away. From now on, a reload after an update brings the new version at once, and when the proxy's own session has ended, the installed app opens its sign-in page instead of the saved copy you couldn't sign back in from. Offline, with the server down behind the proxy, or with no answer within 3 seconds, the saved copy opens as before. Under `BASE_URL`, SSO sign-in in an installed browser app reaches the server.
- **An export or a backup opened in a browser tab no longer stays in the installed app.** The service worker kept every page load of the API and uploads, so the next account on the same browser could open them, offline too. The old copies are deleted when the app updates.
- **Trace no longer shows a blank answer when the model sends back nothing** (found with [nutritrace#286](https://github.com/TraceApps/nutritrace/issues/286), thanks @jsapede). A model that answered with no words and no tool call left "(no response)" in the chat and saved it to the conversation. Trace now asks the model once more, and if the answer is still empty, says so instead.
- **Trace stops when a model keeps repeating the same lookup** (found with [nutritrace#287](https://github.com/TraceApps/nutritrace/issues/287), thanks @jsapede). A model that kept asking for the same lookup used up every step of the answer on it. Trace now gives it the result it already has the second time, and the third time asks for an answer right away, naming the lookup it got stuck on. Anything that logs or changes something still runs every time it's asked.
- **A reminder's calendar opens on top, and Escape closes one thing at a time** ([#39](https://github.com/TraceApps/notetrace/pull/39), thanks @harikiran-lab). Pick Date & Time opened its calendar underneath the reminder, where a tap on a date closed the reminder instead; and Escape in the calendar or the time picker closed the reminder with it. Now a popup, sheet or picker opened from another one shows above it, and Escape closes only the newest, as Android's back does.
- **Page banner titles are readable on every accent and theme** (found with [#39](https://github.com/TraceApps/notetrace/pull/39), thanks @harikiran-lab). The title and buttons on a Gradient or Animated banner were always white, about 2:1 on the light theme and on light accents. They stay white where white reads well and turn near-black where it doesn't.
- **Tapping a home screen shortcut opens it in the running app instead of restarting it, so nothing waiting to save is lost** (from [nutritrace#278](https://github.com/TraceApps/nutritrace/issues/278)). Android started the app over for Voice Note, New Note or New List and reloaded the page; the shortcut now opens in the app as it is, and opens one new note when it starts the app. Reopening the app from Recents no longer opens the shortcut, widget or tile a second time, and signing out or restoring a backup no longer opens another new note.
- **The connection banner in Settings follows your language.** Connected, Not connected, Test and Testing were always in English.
- **A pushed note with no time of its own no longer brings back one deleted elsewhere.** A third-party client re-sending a note, item, picture or label through `POST /api/sync/push` with no readable `updated_at` (none, or one that isn't a time) brought it back after it was deleted. It now stays deleted, as an older change would, and a change made after the delete still brings it back.
- **A setting changed in the Android app after Clear All Settings shows everywhere.** After Settings > Clear All Settings on the web, a setting changed on the phone reached the server but stayed hidden, so the web and your other devices kept the default. It now counts.
- **A setting changed on another device applies in the Android app at its next sync**, such as your date format, start page or Trace settings. It used to show only after the app was restarted. Clear All Settings on the web now resets the Android app too, each setting going back to its default at the next sync. A setting you change on the phone after the reset stays as you set it and reaches your other devices; one changed on the phone before it is reset too.

### Security

- **Tokens and keys saved in Settings are stored encrypted, and the ones only the server uses never reach the app** (from [cooktrace#92](https://github.com/TraceApps/cooktrace/issues/92), thanks @stupleb). The ntfy and Gotify tokens stay on the server: Settings shows a saved one as dots, saving the dots keeps it, and typing a new one replaces it. The AI key still goes to your own signed-in app, which uses them itself. All of them are stored encrypted with `TOKEN_ENC_KEY`, so the database, a backup or an export never holds them in plain text; ones saved before are encrypted when the server starts. Changing `TOKEN_ENC_KEY`, or `JWT_SECRET` when it isn't set, means entering them again.
- **Linking a sign-in provider asks for your password first.** Profile > Linked Accounts > Link now asks for your password, and your two-step code when that's on, before it starts; the server checks it, not just the page. Before, anyone holding a signed-in session could link their own single sign-on account and keep signing in with it, even after a password change. An account that only signs in through single sign-on can link another provider, or set a first password, within 15 minutes of signing in. The link has to finish in the browser it started in. A changed email waits too: Profile asks you to confirm it with your password, and until then single sign-on doesn't link to your account by it and a password reset goes to your previous email. (from [nutritrace#222](https://github.com/TraceApps/nutritrace/issues/222))
- **Changing your password signs out your other devices** (found with [nutritrace#222](https://github.com/TraceApps/nutritrace/issues/222)). A password change (in Profile, by an emailed reset link, or by an admin), turning two-step sign-in on or off, or resetting it now signs out every other browser, phone and watch; the one you used stays signed in. Settings > Profile has a new Sign Out Everywhere. Before, a sign-in that was copied or stolen kept working for up to a year, password change or not. Signed-out devices say so on the sign-in page, and anything saved offline waits there for the next sign-in. A paired watch signs in again with your phone, keeping what it logged. A changed role holds at once too. API and MCP tokens are separate and keep working.
- **Older Android apps' single sign-on is said in the log, and can be turned off** (found with [nutritrace#222](https://github.com/TraceApps/nutritrace/issues/222)). The Android app gets its sign-in only by swapping a one-time code, and the server no longer keeps a copy of that sign-in while it waits. Android builds from before the code still get their sign-in in the link back to the app, which another app could catch: the server log now says each time, and `OIDC_APP_LINK_TOKEN=off` refuses them. The app itself now refuses a sign-in link it didn't ask for, which another app could have sent to switch it to that app's account.
- **Creating an API token asks for your password** (found with [nutritrace#222](https://github.com/TraceApps/nutritrace/issues/222)), and your two-step code when that's on (an account that only signs in through single sign-on: a sign-in in the last 15 minutes). Before, any signed-in session could make a token that writes notes and never expires. New tokens also get an expiry: 30 days, 90 days, 1 year or No Expiry (90 days unless you choose). Tokens you already have keep working.
- **The server log no longer shows a key or password from an address when a lookup fails.** The server logged the full address of a failed lookup through its proxy, a USDA key included. Keys, tokens, passwords and a `user:password@` part in it are now shown as `***`.
- **The Docker image runs on Node 24** (found with [nutritrace#302](https://github.com/TraceApps/nutritrace/issues/302), thanks @mahfuz-rahman007). Node 20 is past end of life and misses the October 2026 Node security release (CVE-2026-111497 in the Brotli decoder, plus TLS hostname check bypasses), so the image now builds on the newest Node 24 LTS (24.22.1 or later) and the SQLite driver moves to better-sqlite3 13. Running from source instead of Docker? You need Node 24, plus Python 3, make and a C++ compiler for the server's `npm install` (better-sqlite3 13 runs node-gyp there).
- **hono** 4.13.18 on the server closes [GHSA-4m76-xfj5-7975](https://github.com/advisories/GHSA-4m76-xfj5-7975), [GHSA-h7mg-cq63-vhpq](https://github.com/advisories/GHSA-h7mg-cq63-vhpq), [GHSA-3gg2-335m-rxc6](https://github.com/advisories/GHSA-3gg2-335m-rxc6), [GHSA-46wx-v44x-9hh2](https://github.com/advisories/GHSA-46wx-v44x-9hh2) and [GHSA-4h7h-rv7c-7m2v](https://github.com/advisories/GHSA-4h7h-rv7c-7m2v). Only the MCP server uses it.
- **Server dependencies updated** (body-parser, multer, zod and others): `npm audit` reports 0 vulnerabilities for the server.

---

## [1.2.0-dev02] - 2026-10-22 (pre-release)

A dev pre-release of the 1.2.0 minor. A public API for adding notes and tasks, backups on your own clock, and a round of security fixes.

> **Upgrade note.** Pull the new server image. If you show NoteTrace inside a dashboard (Homarr, Organizr, Home Assistant), set `FRAME_ANCESTORS` to the dashboard's address or it shows blank. If saving anything fails with "This change came from a page on another address", set `PUBLIC_URL`: see [If changes are refused](https://traceapps.github.io/docs/getting-started/reverse-proxy/#cross-site-refused).

### Added

- **A public API for adding notes and tasks** ([#42](https://github.com/TraceApps/notetrace/issues/42), proposed by @harikiran-lab). Any account can make a token with the new `notes:create` scope (Settings > API Tokens, now under Integrations) that lets another app, such as an email client or an automation, add a note or a task with `POST /api/v1/notes`, and nothing else. Tasks can carry due dates and a reminder, a source link is written into the note, and an `Idempotency-Key` makes retries safe. See [Public REST API](https://traceapps.github.io/docs/notetrace/public-api/).

### Fixed

- **Scheduled backups run at the time you picked, in your time zone, and are named in it** ([#44](https://github.com/TraceApps/notetrace/issues/44), thanks @marinierb). The schedule keeps the zone of the browser that set it and shows it next to the time; an older schedule runs as before, with **Use My Time Zone** to switch. Files are named in local time with the offset (`notetrace-backup-2026-10-21T22-00-00-0400.zip`).
- **Reminder times that don't exist are refused**, such as February 30 or 25:00, in Trace and MCP alike.
- **An API token's expiry always counts.** An expiry the server couldn't read used to mean the token never ran out.
- **Trace with Gemini takes any answer a tool gives** (found with [lifttrace#147](https://github.com/TraceApps/lifttrace/issues/147), thanks @wretchedxx). Nothing failed in NoteTrace, but it's ready if a tool ever answers with a list.

### Security

- **Pages on lookalike addresses can no longer use your sign-in.** The server trusted any page whose address contained its own name (`notes.example.com.attacker.example`, a subdomain, another port). Only the app's own addresses and `PUBLIC_URL` count now, compared exactly.
- **Other sites can no longer make changes through your browser.** On a server without accounts, a page anywhere could restore its own backup over yours and become admin. The server now refuses changes that come from another address. The apps, MCP, the API and scripts work as before.
- **Another site can no longer save notes or files in your account, or start a recording.** A link or a web share now opens an unsaved draft: tap **Keep** or change it to save. A voice note from a link waits for you to tap **Record**. Android sharing, shortcuts and the widget work as before.
- **Other sites can no longer show NoteTrace inside a frame.** Set `FRAME_ANCESTORS` for a dashboard that embeds it.
- **vite** 7.3.7, for [GHSA-587h-7wmj-h5pm](https://github.com/advisories/GHSA-587h-7wmj-h5pm), [GHSA-698v-4r3x-3vcv](https://github.com/advisories/GHSA-698v-4r3x-3vcv) and [GHSA-r825-w8mm-5pxw](https://github.com/advisories/GHSA-r825-w8mm-5pxw), all in the development server only; installs never include it. `npm audit` reports 0 vulnerabilities for the app and the server.

---

## [1.2.0-dev01] - 2026-10-20 (pre-release)

A dev pre-release of the 1.2.0 minor. Tables, Read Only notes, two new Ask Trace actions, right-to-left writing, and Trace that can go through all your notes.

> **Upgrade note.** Two APKs as before: the phone app and the watch app. From this release the watch updates itself when the phone does; the first time, it asks you to allow NoteTrace to install apps. Pull the new server image too. If NoteTrace sits behind a sign-in proxy (Authelia, an Authentik outpost, VoidAuth, Cloudflare Access), let `/api/` through for the Android app: see [The Android app behind a sign-in proxy](https://traceapps.github.io/docs/getting-started/reverse-proxy/#android-behind-a-login).

### Added

- **Tables in text notes** ([#26](https://github.com/TraceApps/notetrace/issues/26), requested by @harikiran-lab). Add one from the formatting bar or `/table`; Tab moves between cells, and the bar adds and deletes rows and columns. Saved as Markdown tables, so they read the same in Obsidian.
- **Read Only notes** ([#30](https://github.com/TraceApps/notetrace/issues/30), requested by @harikiran-lab). Turn it on in More Options and a note opens for reading: you can still copy, follow links and tick items. Edit unlocks it for one visit. Trace and MCP agents leave it alone.
- **Expand and Custom Instruction in Ask Trace** ([#23](https://github.com/TraceApps/notetrace/issues/23), requested by @harikiran-lab). Expand turns short notes into full sentences; Custom Instruction does what you type ("Translate to Spanish"). You see the result first, and the old text stays in version history.
- **Right-to-left writing** ([#21](https://github.com/TraceApps/notetrace/issues/21), requested by @mmBesar). Arabic and Hebrew lines, and lines mixing them with English, read the right way in notes, checklists, cards, public links, printing and Trace's chat.
- **NoteTrace can be translated on [Weblate](https://hosted.weblate.org/projects/notetrace/)**, in the browser. Settings > Support > Help Translate goes straight there.
- **The watch app updates itself** to the phone's release, while it's on its charger.

### Fixed

- **Trace can go through all your notes** ([#34](https://github.com/TraceApps/notetrace/issues/34), thanks @harikiran-lab). "List every license key in my notes" no longer ends in "Too many tool call rounds": search pages through every match, Trace reads notes in batches and takes up to 12 rounds, and if that isn't enough it says what's left.
- **The Android app shows SSO sign-in behind a sign-in proxy, or says what's in the way** ([#36](https://github.com/TraceApps/notetrace/issues/36), thanks @harikiran-lab). Settings > Server Connection offers SSO too, so a phone that started in local mode can connect to an SSO-only server.
- **Ask Trace keeps its answer when you click elsewhere** ([#35](https://github.com/TraceApps/notetrace/issues/35), thanks @harikiran-lab). Cancel, Esc or back stops the request, and closing with an answer waiting asks first. Selecting text and letting go outside no longer closes the note (found and first fixed by @harikiran-lab).
- **Signed out with the server out of reach, NoteTrace opens the sign-in page saying why**, with Retry, instead of an empty app. A server without accounts, and an offline browser with your account, open as before.
- **Trace's replies are no longer cut off at 4,096 tokens, and one that stops short says so** ([#23](https://github.com/TraceApps/notetrace/issues/23), thanks @harikiran-lab for the diagnosis and [#32](https://github.com/TraceApps/notetrace/pull/32)). Trace asks for up to 16,384 tokens, falling back to 4,096 where a server won't take that many.
- **Trace connects the first time its settings are filled in** ([#18](https://github.com/TraceApps/notetrace/issues/18), thanks @harikiran-lab). Test Connection has its own row, OpenAI Compatible takes a Base URL with or without `/v1` and works without an API key, and "Failed to fetch" now says what to check.
- **The round Trace button no longer sits dimmed behind an open note** on a computer; Ask Trace in the note's bar takes its place.
- **A note with a Markdown table keeps it.** One from an import, the API or Trace lost its table on the next edit.
- **Turning on user accounts keeps the admin's email, and saving your Profile works in the Android app with a server** (found with [nutritrace#269](https://github.com/TraceApps/nutritrace/issues/269), thanks @jsapede).
- **SSO sign-in finishes on phones with an older Android System WebView** (seen on 124).
- **A checklist opened from Reminders on the watch shows its items.**

### Security

- **hono 4.13.13** (via the MCP library), for GHSA-5r4p-p66f-jhc7. NoteTrace doesn't use the affected `serveStatic`, so it wasn't exploitable here. `npm audit --omit=dev` reports 0 vulnerabilities for the app and the server.

---

## [1.1.2] - 2026-10-14

Patch release: public note links open behind a reverse proxy that has its own login.

### Fixed

- **A public link opens when NoteTrace sits behind a reverse proxy with its own login** ([#22](https://github.com/TraceApps/notetrace/issues/22)). The page fetched the note without the browser's proxy login, so the proxy refused it and the page said it couldn't load the note. For people without that login to open your links, leave `/n/`, `/api/n/` and the app's files open in the proxy ([Public links behind a login](https://traceapps.github.io/docs/getting-started/reverse-proxy/#public-links-behind-a-login)). Thanks @harikiran-lab for the report.

### Security

- No security fixes this cycle. `npm audit` reports 0 vulnerabilities for the app and the server.

---

## [1.1.1] - 2026-10-12

Patch release: public note links open again in browsers where NoteTrace has been used.

### Fixed

- **A public link no longer opens a blank page** ([#22](https://github.com/TraceApps/notetrace/issues/22)). In a browser where NoteTrace had been used, the app's cached copy answered the link instead of your server: always for a link with a query after it (like the `?fbclid=` chat apps add), and for any link while the browser still ran an older version's copy. A mistyped or cut-off link now says the link isn't available, instead of opening the sign-in page. Thanks @harikiran-lab for the report.

### Security

- No security fixes this cycle. `npm audit` reports 0 vulnerabilities for the app and the server.

---

## [1.1.0] - 2026-10-11

Minor release. Big themes: public links for notes, clearing a checklist in one tap, pictures and settings that work with no connection, foldable layouts that use the crease, a round of Android sync and account fixes, SSO fixes, and security hardening.

> **Upgrade note.** Nothing to change for most installs. Three things to know:
>
> - **Set `PUBLIC_URL`** if people get password reset or invite emails. Those links now use it, or else an address an admin has opened the app at; until an admin has opened the app once, no reset email goes out.
> - **SSO with an unverified email.** If your provider doesn't mark emails verified (Authentik's default since 2025.10), a sign-in that would have matched an existing account by email is refused. Link the provider from **Profile** once.
> - **Update the Android app too.** Most sync and account fixes, and the critical Capacitor fix, are in the app.

### Added

- **Public links for notes** ([#15](https://github.com/TraceApps/notetrace/issues/15)). From the Share dialog, the owner can make a read-only link for people without an account. It shows the note, its checklist and its pictures, never who owns it or who else it's shared with, and chat apps show a preview of it. Removing the link stops it at once. Thanks @Firnin for the idea.
- **Clear a checklist in one tap** ([#7](https://github.com/TraceApps/notetrace/issues/7)). The checked-items bar offers **Uncheck All** and **Delete Checked**, each with a single undo. Both work offline, and Uncheck All is on the watch too. Thanks @bonsairobo for the request.
- **Pictures work offline.** A picture or drawing added with no connection saves with the note and becomes a file on your server when the queue goes up. Photos are scaled so your server accepts them and keep their transparency, and a format the browser can only read (an iPhone's HEIC, say) is converted. Other files still need a connection.
- **Settings and your profile work offline**, picture included, and go up with everything else.
- **Settings has a Support page**, next to About: Ko-fi and GitHub Sponsors, plus free ways to help (star the repo, report a bug, translate).

### Changed

- **Foldables use the crease instead of reaching across it.** Half open like a book:
  - Notes are dealt into columns either side of the fold.
  - Settings puts its section list on one side and the section itself on the other, at any width.
  - Menus and pickers slide clear of the crease, while drawing keeps the whole screen.
  - Trace takes a panel of its own. In laptop posture it sits on the flat half, leaving your notes readable on the half standing up.
  - Settings, Diagnostics reports what the hinge is doing, open flat included, so you can tell whether your phone reports one at all.
- **Trace's attach button offers Camera or Gallery** on phones and in the Android app, the same as the other Trace apps.
- **Trace's model lists are current.** Claude Haiku 5.5 is the new default; Claude Sonnet 5.5 and Opus 5.5, GPT-6 Luna, GPT-5.6 Sol, and Gemini 3.8 Flash and 3.1 Flash Lite are added; Gemini 3.1 Pro is listed as the preview it is; and Gemini 2.5 leaves the list (open to existing Google users only). A model you already chose keeps working, and shut-down Gemini models switch to the default.
- **The in-app updater reuses an update it already downloaded.** Coming back to Updates goes straight to installing, and the button says Install. Older downloads are cleared.
- **Send to CookTrace reaches a CookTrace on your own network without `ALLOW_PRIVATE_COOKTRACE_URLS`**, which is no longer used. It only ever calls CookTrace's shopping API.
- **About links to the TraceApps family** instead of naming the other apps.

### Fixed

- **SSO no longer creates a second account for an email that already has one.** When the provider doesn't mark the email verified, the sign-in is refused with a pointer to link the provider from your profile.
- **SSO works with Authelia 4.39 and later out of the box.** Email, username and groups are read from the provider's userinfo when the ID token leaves them out.
- **The SSO callback works without the provider number, and at `/api/oidc/callback`**, the address older docs gave. Both ended on a blank page.
- **`OIDC_ENABLE_EMAIL_PASSWORD_LOGIN` works for providers added in Settings.** It was ignored unless a provider was also set through env vars.
- **Signing in on a plain-HTTP address explains what's wrong instead of looping.** The sign-in and setup screens link to the fix (HTTPS, or `INSECURE_COOKIES=1`), the server log says so too, and every doc explains `INSECURE_COOKIES` the same way.
- **A connection problem says what kind it was** ([#11](https://github.com/TraceApps/notetrace/issues/11)). The diagnostic log records whether it was a timeout, an address that wouldn't resolve, a refused connection or a rejected certificate, where all of them used to read "Failed to fetch". Thanks @mmBesar for the report.
- **A fresh install opens on setup**, not a welcome screen saying it's offline, and the app no longer loads behind the sign-in screen asking for data it would be refused.
- **The Android app says when a server isn't set up yet**, instead of saying it can't be reached. `/api/health` answers before setup too, so a container healthcheck passes from the first start.
- **The installed app works when NoteTrace is served from a subpath** (`BASE_URL`). Thanks @kgenerozov for the fix in LiftTrace and NutriTrace.
- **Accents no longer hide what you're looking for.** Labels, the [[link]] picker and Settings search ignore them like note search already did, so "Mañana" turns up when you type "manana".
- **Trace works with models that can't use tools** ([nutritrace#259](https://github.com/TraceApps/nutritrace/issues/259)), and **with OpenAI-compatible endpoints that stream unless told not to** ([nutritrace#258](https://github.com/TraceApps/nutritrace/issues/258)). With a model without tool support it answers without them and says once that it can't search or change your notes. Thanks @jsapede for both reports.
- **Trace shows your newest messages when you open it**, not the oldest 100.
- **The Trace button no longer covers sheets and dialogs.**
- **"Update Ready" on the web reloads**, instead of using the Android wording with a button that could do nothing, and a tab left open all day notices new versions again.
- **The updater can no longer offer a phone the watch build.**
- **Settings pages line up with the section list, and the list keeps its place**, on desktop and foldables.
- **Popovers stay on the screen when their contents load late**, and long pop-up messages wrap instead of running off it.
- **Sharing works in the Android app connected to a server.** The Share dialog could show the wrong people or none.
- **The Android app stores each note once.** The first sync stored every note twice, a note written offline could go up twice, and reconnecting to the same account uploaded a second copy of every note.
- **The Android app syncs half as often, and does less when nothing changed.** One sync runs while the app is on screen, instead of two with one still running in the background.
- **A note made offline in the Android app keeps the date it was made**, instead of the time it reached the server.
- **Settings changed in the Android app reach the server intact.** A change made before it synced is no longer lost or set back, and note templates and other list settings no longer come back broken.
- **Reminders stop when you sign out of the Android app**, and another account's don't fire for you.
- **Signing out of the Android app with no connection goes to the sign-in screen**, and closing "Is This the Same Server?" without choosing no longer clears the phone's data.
- **A note edited in the Android app after it was deleted elsewhere comes back with your edit on every device.** An edit made before the delete is dropped, and the app says so.
- **Restoring a backup in the Android app while connected to a server keeps notes in step**, without copies, and pull to refresh gets what changed while a sync was already running.
- **Trace chat stays in step between the Android app and the server.** Chat cleared on the server is cleared on the phone too, found while fixing the same bug in LiftTrace ([lifttrace#139](https://github.com/TraceApps/lifttrace/issues/139)); thanks @surfingbytes for the report.
- **Debug builds of the Android app no longer write your notes to the device log.**
- **The web app keeps what you did offline.** Something deleted while online stays deleted when the connection goes, the copy the browser keeps has a ceiling and makes way for unsent work, every way of signing out sends the queue first and asks before discarding it, and a change your server refuses says why in Settings, Diagnostics.

### Security

- **Update checks are off until you turn them on, and your server does the asking.** Every browser and phone used to ask GitHub directly every 4 hours. Setup now asks, so a new install contacts nothing on its own; existing installs keep checking, and `UPDATE_CHECK=off` overrides the setting. Reported on r/selfhosted.
- **Fonts are served by your own instance**, so Google no longer sees the address of everyone who opens the app. Reported on r/selfhosted.
- **Password reset and invite emails can no longer be pointed at someone else's site.** Their links took the address from the request, so a forged host could send someone's reset token elsewhere. They now use `PUBLIC_URL`, or an address an admin uses, and keep the `BASE_URL` subpath.
- **Names in emails can no longer carry markup.** A name or shared title went into invite and SMTP test emails as-is.
- **The image proxy passes images only**, and an image can't act as a page. Before sign-in it passed on whatever its image hosts sent back, a web page included.
- **Link previews, Send to CookTrace and push notifications connect only to the address they checked**, never to cloud-metadata addresses. A failed push test no longer shows the other server's raw reply, push follows a redirect only on the same server, and `/api/proxy` checks every redirect.
- **The Android app's SSO sign-in no longer passes the session token through the `notetrace://` link**, which another app could intercept. It carries a single-use code that only the app that started the sign-in can redeem.
- **The server answers as the account a request's token names, never as a leftover sign-in cookie.** After switching accounts in the Android app, some requests could be answered, and saved, as the previous account.
- **Signing in to another account in the Android app shows only that account's notes, and downloads all of them.** The previous account's notes stayed on the phone and its unsynced changes went into the new account. If any are left unsynced, the app asks first. Settings are kept per account and per server.
- **The diagnostic log never holds a secret.** It recorded sign-in codes and, in diagnostic mode, setting values, AI API keys included.
- **Uploaded files get unguessable names.** Their random part came from `Math.random()`, which can be predicted from its own output.
- **Dependency updates:**
  - **@capacitor/android** 8.3.0 and **@capacitor/core** 8.4.0 to 8.5.3, closes [GHSA-rvm3-566m-v7fv](https://github.com/advisories/GHSA-rvm3-566m-v7fv) (critical: a tapped link could load another site's page inside the app, with your sign-in and the app's phone features). The Android app was exposed through a link in a note shared with you as view-only. **@capacitor/ios** moves with them; NoteTrace has no iOS app.
  - **nodemailer** 9.1.1 to 10.0.12 on the server (and out of the web app, where nothing used it), closes [GHSA-v53p-9fqp-m79j](https://github.com/advisories/GHSA-v53p-9fqp-m79j) and [GHSA-prgh-xp8r-p3m5](https://github.com/advisories/GHSA-prgh-xp8r-p3m5) (high: slow parsing of crafted addresses), [GHSA-8vvx-rff5-p5rq](https://github.com/advisories/GHSA-8vvx-rff5-p5rq), [GHSA-g57g-f23g-4646](https://github.com/advisories/GHSA-g57g-f23g-4646) and [GHSA-6vj9-mwq6-2f5v](https://github.com/advisories/GHSA-6vj9-mwq6-2f5v) (moderate). NoteTrace mails only addresses saved on accounts or typed by an admin, so these needed a signed-in account.
  - **multer** 2.3.0 to 2.4.0, closes [GHSA-3pph-fpjx-jg34](https://github.com/advisories/GHSA-3pph-fpjx-jg34) (moderate: an upload cut off at the wrong moment could leave its file on disk). Uploads require signing in.
  - **proxy-addr** 2.0.7 to 2.0.8, closes [GHSA-jqcg-44mw-7w3h](https://github.com/advisories/GHSA-jqcg-44mw-7w3h) (critical). NoteTrace sets no trusted proxy, so it wasn't exposed.
  - **@modelcontextprotocol/sdk** 1.30.0 to 1.32.1, closes [GHSA-6qxp-vccf-f47h](https://github.com/advisories/GHSA-6qxp-vccf-f47h) (high), with **ip-address** 10.7.0 to 10.7.3 and **fast-uri** 3.1.7 to 3.1.8, closes [GHSA-j6r3-76f7-8jcv](https://github.com/advisories/GHSA-j6r3-76f7-8jcv), [GHSA-h3mg-xc3c-68pw](https://github.com/advisories/GHSA-h3mg-xc3c-68pw) and [GHSA-hrr3-gc8f-f4qj](https://github.com/advisories/GHSA-hrr3-gc8f-f4qj) (moderate). They sit in parts of the SDK NoteTrace doesn't use, so it wasn't exposed.
  - **devalue** 5.9.2 to 5.9.4, closes [GHSA-j22f-vq7h-c4qm](https://github.com/advisories/GHSA-j22f-vq7h-c4qm), [GHSA-mcm9-63f2-9j32](https://github.com/advisories/GHSA-mcm9-63f2-9j32), [GHSA-x5rw-q4pp-hg5g](https://github.com/advisories/GHSA-x5rw-q4pp-hg5g), [GHSA-hx4r-w6wj-j8fg](https://github.com/advisories/GHSA-hx4r-w6wj-j8fg), [GHSA-4q55-j62x-fr9h](https://github.com/advisories/GHSA-4q55-j62x-fr9h) and [GHSA-wf3x-273g-mvxv](https://github.com/advisories/GHSA-wf3x-273g-mvxv) (high). Only Svelte's server-side rendering uses it, which NoteTrace doesn't.
  - **brace-expansion** (5.0.9 to 5.0.12, 2.1.4 to 2.1.7), **source-map-js** 1.2.1 to 1.2.2 and **fast-uri** 3.1.7 to 3.1.8 in the build tools, closes [GHSA-q2hr-2g5m-vwhr](https://github.com/advisories/GHSA-q2hr-2g5m-vwhr), [GHSA-qhr7-859c-m2p7](https://github.com/advisories/GHSA-qhr7-859c-m2p7), [GHSA-6j4f-fj2g-mc7p](https://github.com/advisories/GHSA-6j4f-fj2g-mc7p) and [GHSA-68fv-2mgg-jv7q](https://github.com/advisories/GHSA-68fv-2mgg-jv7q) (high: slow or crashing input). They only run while building NoteTrace.
- `npm audit` reports 0 vulnerabilities for the app and the server.

---

## [1.1.0-dev04] - 2026-10-09 (pre-release)

A dev pre-release of the 1.1.0 minor. Public links for notes, SSO fixes, a round of Android sync fixes, and security updates.

### Added

- **Public links for notes** (#15). From the Share dialog, the owner can make a read-only link for people without an account. It shows the note, its checklist and its pictures, never who owns it or who else it's shared with, and chat apps show a preview of it. Removing the link stops it at once.

### Changed

- **Trace's attach button offers Camera or Gallery** on phones and in the Android app, the same as the other Trace apps.
- **Send to CookTrace reaches a CookTrace on your own network without `ALLOW_PRIVATE_COOKTRACE_URLS`**, which is no longer used. It only ever calls CookTrace's shopping API.

### Fixed

- **SSO no longer creates a second account for an email that already has one.** When the provider doesn't mark the email verified (Authentik's default since 2025.10), the sign-in is refused with a pointer to link the provider from your profile.
- **SSO works with Authelia 4.39 and later out of the box.** Email, username and groups are read from the provider's userinfo when the ID token leaves them out.
- **The SSO callback works without the provider number, and at `/api/oidc/callback`**, the address older docs gave. Both ended on a blank page.
- **`OIDC_ENABLE_EMAIL_PASSWORD_LOGIN` works for providers added in Settings.** It was ignored unless a provider was also set through env vars.
- **Signing in on a plain-HTTP address explains what's wrong instead of looping.** The sign-in and setup screens link to the fix (HTTPS, or `INSECURE_COOKIES=1`), and the server log says so too.
- **The app no longer loads behind the sign-in screen**, where it asked the server for your data and was refused.
- **The installed app works when NoteTrace is served from a subpath** (`BASE_URL`). Thanks @kgenerozov for the fix in LiftTrace and NutriTrace.
- **Trace works with OpenAI-compatible endpoints that stream unless told not to** ([nutritrace#258](https://github.com/TraceApps/nutritrace/issues/258), reported by @jsapede). Chat and reading pictures failed with "Unexpected non-whitespace character after JSON".
- **Trace shows your newest messages when you open it**, not the oldest 100.
- **Popovers stay on the screen when their contents load late.** The Share dialog opened near the bottom of a note ran off the screen.
- **Sharing works in the Android app connected to a server.** The Share dialog could show the wrong people or none.
- **The Android app stores each note once.** The first sync stored every note twice, a note written offline could go up twice, and reconnecting to the same account uploaded a second copy of every note.
- **A note made offline in the Android app keeps the date it was made**, instead of the time it reached the server.
- **Debug builds of the Android app no longer write your notes to the device log.**
- **Signing out of the Android app with no connection goes to the sign-in screen**, not the app with nobody signed in.
- **Settings changed in the Android app reach the server intact.** A change made before it synced is no longer lost or set back, and note templates and other list settings no longer come back broken.
- **Reminders stop when you sign out of the Android app**, and another account's don't fire for you. Yours come back when you sign back in.
- **Closing "Is This the Same Server?" without choosing no longer clears the phone's data.** The app asks again the next time you sign in.
- **Pull to refresh gets what changed on the server while a sync was already running.**
- **A note edited in the Android app after it was deleted elsewhere comes back with your edit on every device**, checklist items included. An edit made before the delete is dropped, and the app says so.
- **Restoring a backup in the Android app while connected to a server keeps notes in step.** A backup of the same account catches up without copies; one from another account, server or version goes up once as new notes.
- **Trace chat stays in step between the Android app and the server.** Chat cleared on the server is cleared on the phone and in its backups too, found while fixing the same bug in LiftTrace ([lifttrace#139](https://github.com/TraceApps/lifttrace/issues/139), reported by @surfingbytes). Chat from the phone reaches the server instead of being sent again with every sync.

### Security

- **The image proxy passes images only**, and an image can't act as a page. Before sign-in it passed on whatever its image hosts sent back, a web page included, from the app's own address.
- **Password reset and invite emails can no longer be pointed at someone else's site.** Their links took the address from the request, so a forged host could send someone's reset token elsewhere. They now use `PUBLIC_URL` when it's set, or an address an admin uses, and keep the `BASE_URL` subpath.
- **Names in emails can no longer carry markup.** A name or shared title went into invite and SMTP test emails as-is.
- **Link previews, Send to CookTrace and push notifications connect only to the address they checked**, never to cloud-metadata addresses. A failed push test no longer shows the other server's raw reply, push follows a redirect only on the same server, and `/api/proxy` checks every redirect.
- **The Android app's SSO sign-in no longer passes the session token through the `notetrace://` link**, which another app could intercept. It carries a single-use code that only the app that started the sign-in can redeem.
- **The server answers as the account a request's token names, never as a leftover sign-in cookie.** After switching accounts in the Android app, some requests could be answered, and saved, as the previous account.
- **Signing in to another account in the Android app shows only that account's notes, and downloads all of them.** The previous account's notes stayed on the phone and its unsynced changes went into the new account. If any are left unsynced, the app asks first. Settings are kept per account and per server.
- **The diagnostic log never holds a secret.** It recorded sign-in codes and, in diagnostic mode, setting values, AI API keys included.
- **Uploaded files get unguessable names.** Their random part came from `Math.random()`, which can be predicted from its own output.
- **@capacitor/android** bumped 8.3.0 to 8.5.3 and **@capacitor/core** 8.4.0 to 8.5.3, closes [GHSA-rvm3-566m-v7fv](https://github.com/advisories/GHSA-rvm3-566m-v7fv) (critical: a tapped link could load another site's page inside the app, with your sign-in and the app's phone features). A link in a note shared with you as view-only could do this. **@capacitor/ios** moves to 8.5.3 with them; NoteTrace has no iOS app.
- **proxy-addr** bumped 2.0.7 to 2.0.8 on the server, closes [GHSA-jqcg-44mw-7w3h](https://github.com/advisories/GHSA-jqcg-44mw-7w3h) (critical: some IPv6-style trusted-proxy ranges trusted every client). NoteTrace sets no trusted proxy, so it wasn't exposed.
- **@modelcontextprotocol/sdk** bumped 1.30.0 to 1.32.1 on the server, closes [GHSA-6qxp-vccf-f47h](https://github.com/advisories/GHSA-6qxp-vccf-f47h) (high: its OAuth client could send credentials to a server the other side picked). NoteTrace uses only its MCP server, so it wasn't exposed.
- **ip-address** bumped 10.7.0 to 10.7.3 and **fast-uri** 3.1.7 to 3.1.8 on the server, closes [GHSA-j6r3-76f7-8jcv](https://github.com/advisories/GHSA-j6r3-76f7-8jcv), [GHSA-h3mg-xc3c-68pw](https://github.com/advisories/GHSA-h3mg-xc3c-68pw) and [GHSA-hrr3-gc8f-f4qj](https://github.com/advisories/GHSA-hrr3-gc8f-f4qj) (moderate). Both come in with the MCP SDK, for parts NoteTrace doesn't use, so it wasn't exposed.
- **devalue** bumped 5.9.2 to 5.9.4, closes [GHSA-j22f-vq7h-c4qm](https://github.com/advisories/GHSA-j22f-vq7h-c4qm), [GHSA-mcm9-63f2-9j32](https://github.com/advisories/GHSA-mcm9-63f2-9j32), [GHSA-x5rw-q4pp-hg5g](https://github.com/advisories/GHSA-x5rw-q4pp-hg5g), [GHSA-hx4r-w6wj-j8fg](https://github.com/advisories/GHSA-hx4r-w6wj-j8fg), [GHSA-4q55-j62x-fr9h](https://github.com/advisories/GHSA-4q55-j62x-fr9h) and [GHSA-wf3x-273g-mvxv](https://github.com/advisories/GHSA-wf3x-273g-mvxv) (high). Only Svelte's server-side rendering uses it, which NoteTrace doesn't, so it wasn't exposed.
- **brace-expansion** (5.0.9 to 5.0.12, 2.1.4 to 2.1.7), **source-map-js** 1.2.1 to 1.2.2 and **fast-uri** 3.1.7 to 3.1.8 in the build tools, closes [GHSA-q2hr-2g5m-vwhr](https://github.com/advisories/GHSA-q2hr-2g5m-vwhr), [GHSA-qhr7-859c-m2p7](https://github.com/advisories/GHSA-qhr7-859c-m2p7), [GHSA-6j4f-fj2g-mc7p](https://github.com/advisories/GHSA-6j4f-fj2g-mc7p), [GHSA-68fv-2mgg-jv7q](https://github.com/advisories/GHSA-68fv-2mgg-jv7q) and [GHSA-hrr3-gc8f-f4qj](https://github.com/advisories/GHSA-hrr3-gc8f-f4qj) (high: slow or crashing input). They only run while building NoteTrace, never in the app or server.
- `npm audit` reports 0 vulnerabilities for the app and the server.

---

## [1.1.0-dev03] - 2026-09-29 (pre-release)

A dev pre-release of the 1.1.0 minor. A Support page in Settings, two Settings layout fixes, and security updates.

### Added

- **Settings has a Support page**, next to About: Ko-fi and GitHub Sponsors, plus free ways to help (star the repo, report a bug, translate). It replaces the support row that used to sit in About.

### Changed

- **The in-app updater reuses an update it already downloaded.** Coming back to Updates goes straight to installing instead of downloading the whole APK again, and the button says Install. Older downloads are cleared so they stop piling up on the phone.
- **About links to the TraceApps family** instead of naming the other apps.

### Fixed

- **Settings pages line up with the section list** on desktop and foldables. Every page started 12px below the list beside it.
- **The Settings section list keeps its place** on desktop and foldables. Every click in it scrolled the list back to Profile.

### Security

- **multer** bumped 2.3.0 to 2.4.0, closes [GHSA-3pph-fpjx-jg34](https://github.com/advisories/GHSA-3pph-fpjx-jg34) (moderate: an upload cut off at just the wrong moment could leave its file behind on disk). Uploads and backup restore require signing in.
- **nodemailer** bumped 9.1.1 to 10.0.12 on the server, closes [GHSA-6vj9-mwq6-2f5v](https://github.com/advisories/GHSA-6vj9-mwq6-2f5v) (moderate: separate mail transports could share one TLS server name). Removed from the web app's own dependencies, where nothing used it.
- `npm audit` reports 0 vulnerabilities for the app and the server.

---

## [1.1.0-dev02] - 2026-09-27 (pre-release)

A dev pre-release of the 1.1.0 minor. A first pass at foldables, and search that no longer cares about accents.

### Added

- **Preliminary foldable support.** Half open like a book, the crease becomes a divider rather than something content sits across:
  - Notes are dealt into columns either side of the fold.
  - Settings puts its section list on one side and the section itself on the other.
  - Menus and pickers slide clear instead of being split by it.
  - Trace takes the panel beside the crease. In laptop posture it sits on the flat half, leaving your notes readable on the half standing up.
  - Drawing keeps the whole screen, since an opened foldable is a bigger sheet to draw on.
  - Settings, Diagnostics reports what the hinge is doing, so you can tell whether your phone reports one at all.

### Fixed

- **Accents no longer hide what you were looking for.** Searching notes already ignored them; labels, the [[link]] picker and Settings search did not, so a label called "Mañana" or a note titled "Répétition" went missing unless you typed the accent. They all ignore accents now, the match is highlighted in the result, and local mode on Android answers the same as the server. Text without accents matches exactly as before.
- **A connection problem says what kind it was.** When the app cannot reach your server, the diagnostic log now records the kind of failure and how long it waited. A timeout, an address that would not resolve, a refused connection and a rejected certificate all used to read "Failed to fetch".

### Security

- No dependency changes. `npm audit --omit=dev` reports 0 vulnerabilities for the app and the server.

---

## [1.1.0-dev01] - 2026-09-24 (pre-release)

A dev pre-release of the 1.1.0 minor. Pictures, settings and your profile now work without a connection, a checklist can be cleared in one tap either way, and update checks are off until you ask for them.

### Added

- **Clear a checklist in one tap.** The checked-items bar now offers **Uncheck All** and **Delete Checked**, each with a single undo. Both work offline, and Uncheck All is on the watch too. ([#7](https://github.com/TraceApps/notetrace/issues/7), requested by @bonsairobo)
- **Pictures work offline.** A picture or drawing added with no connection saves with the note and becomes a file on your server when the queue goes up. One too large to keep says so. Other files still need a connection.
- **Settings changed offline are kept** and go up with everything else, rather than being applied here and forgotten.
- **Your profile works offline, picture included**, the same as in NutriTrace, LiftTrace and CookTrace.

### Fixed

- **The updater can no longer offer a phone the watch build.** Both APKs ship in one release under the same package id, and the updater took whichever was listed first. It now picks the phone's build by name.
- **"A New Version Is Available" on the web says what it means, and Reload works.** It used the Android wording, and the button could do nothing at all. It now says "Update Ready", reloads either way, and a tab left open all day notices new versions again. Same fix in all four Trace apps.
- **The Trace button no longer covers sheets and dialogs.** It stays above the page and below anything opened on top of it. Same fix as NutriTrace [#233](https://github.com/TraceApps/nutritrace/issues/233).
- **Something deleted while online stays deleted when the connection goes.** A stale copy from before sign-in could bring it back.
- **Photos kept offline survive the trip.** They are scaled so your server accepts them, they keep their transparency, and a format this browser can only read (an iPhone's HEIC, say) is converted rather than refused in silence. One that cannot be read at all says it needs a connection.
- **Adding a photo offline works in the installed app.** The code for it was fetched on demand, which is the one moment there is nothing to fetch from.
- **The copy this browser keeps has a ceiling**, and if storage runs out, your unsent work is kept and the copy makes way for it.
- **Nothing waiting is lost at sign-out.** Every way of signing out sends the queue first and asks before discarding it, and the queue is no longer stranded under a name nothing reads after an offline reload.
- **Your profile saves to your account** rather than to local settings when you save it before the app has finished checking your server.
- **Something your server refuses says why** in Settings, Diagnostics, instead of only flashing past.

### Security

- **Update checks are off until you turn them on, and your server does the asking.** Every browser and phone used to ask GitHub directly every 4 hours. Setup now asks, and skipping the question leaves checks off, so a new install contacts nothing on its own. Nothing about you or your instance is sent either way. Existing installs keep checking as before, and `UPDATE_CHECK=off` overrides the setting. Reported on r/selfhosted.
- **Fonts are served by your own instance**, so Google no longer sees the address of everyone who opens the app. They are still split by script, so a page downloads only the alphabets it needs. Medium-weight text also renders correctly in the Android app for the first time. Reported on r/selfhosted.
- No dependency changes. `npm audit --omit=dev` reports 0 vulnerabilities for the app and the server.

---

## [1.0.1] - 2026-09-20

A fix-only release. One editor fix for everyone, three for the Android app.

### Fixed

- **A label no longer sits on top of a long note's text.** In a note long enough to scroll, the text ran past the bottom of its box, so the labels underneath it (and a reminder or share chip) were drawn over the middle of the note. Reported by [@bonsairobo](https://github.com/bonsairobo) in [#8](https://github.com/TraceApps/notetrace/issues/8).
- **Reordering tasks no longer refreshes the page.** In the Android app connected to a server, dragging a reorder handle downward on the Tasks page while it was scrolled to the top was treated as pull-to-refresh and synced. The same applied to checklist and label handles, the voice note scrubber and the list width resizer. Dragging those no longer counts as a pull; pulling down anywhere else still refreshes as before.
- **The Android back button closes what's open first.** Back only closed a drawing, a file or an image before going back a page, so with a note, sheet, dialog or menu open it left the page underneath and took the layer with it. Back now closes the newest layer first, one at a time, the same as its own close button: an open note saves and closes, a menu or picker closes, a dialog closes as Cancel, and the camera stops. In a drawing, back first closes the palette, then clears the selection, then finishes, like Escape, and it no longer leaves the note while a drawing is still saving. The sync merge questions still need an answer, and the app lock can't be dismissed, so back leaves them open. It also closes the slide-out sidebar if that's showing. With nothing open, back goes back a page and then offers to exit, as before.
- **Sheets stay below the status bar.** The shared sheet used across the app and the keyboard shortcuts list. The Android app draws under the status bar, and these were capped only at a share of the screen, so one that filled its cap (a tall one, or any with the keyboard up) could start under the status bar. They now always stop below it and scroll their content instead. Nothing changes where there's room, or on a computer. Same fix as NutriTrace [#228](https://github.com/TraceApps/nutritrace/issues/228).

### Security

- No dependency changes. `npm audit --omit=dev` reports 0 vulnerabilities for the app and the server.

---

## [1.0.0] - 2026-09-19

First stable release. NoteTrace is a self-hosted home for everyday notes: notes, checklists and reminders in a card grid, on your own server, with a web app that works offline, an Android app, and a Wear OS app. It's built to replace Google Keep, the everyday half of Evernote, Apple Notes and the like, and it takes your notes in and gives them back out in open formats.

- **Notes and checklists.** A card grid with pins, colors, nested labels in the order you choose, archive, trash, version history, and full-text search across text, checklist items, voice transcripts and text in images. See [Notes, checklists and labels](https://traceapps.github.io/docs/notetrace/notes/).
- **A real editor.** Markdown underneath, formatting by tap or keyboard, checkboxes inside text notes, links between notes, templates, and print or save as PDF. See the [feature tour](https://traceapps.github.io/docs/notetrace/features/).
- **Reminders and Tasks.** One-off or repeating reminders that keep their local time, exact alarms on Android, and a Tasks view that gathers every item with a due date. See [Reminders](https://traceapps.github.io/docs/notetrace/reminders/).
- **Offline everywhere.** The installed web app keeps working with no connection and syncs when you're back; the Android app runs fully offline or synced with your server; so does the watch. See [Android](https://traceapps.github.io/docs/notetrace/android/).
- **Wear OS.** Your notes, checklists, shopping list and reminders on the watch, with voice capture that turns "tomorrow at nine" into a reminder, a tile, a watch face complication, and full offline use. It pairs itself from the phone and talks to your server directly. See [Wear OS](https://traceapps.github.io/docs/notetrace/wear/).
- **Voice notes and drawings.** Record with the screen off, read a transcript you can tap to jump to that moment, and draw on any note with a pen, marker or highlighter. See [Voice notes](https://traceapps.github.io/docs/notetrace/voice-notes/).
- **Sharing.** Share a note or list with other people on your server, with view or edit access, while pins, labels and reminders stay your own. See [Sharing](https://traceapps.github.io/docs/notetrace/sharing/).
- **Bring your notes with you.** Import from Google Keep, Evernote, Memos, Blinko and Markdown vaults like Obsidian and Joplin (Apple Notes and OneNote through Markdown), and export everything as Markdown with images. See [Import and export](https://traceapps.github.io/docs/notetrace/import-export/).
- **Trace, the optional AI assistant.** Tidy up or summarise a note, turn one into a checklist, or ask Trace to find and change notes for you, with Claude, OpenAI, Gemini or any OpenAI-compatible model. See [Trace in NoteTrace](https://traceapps.github.io/docs/notetrace/trace/).
- **Part of the Trace family.** Your CookTrace shopping list inside NoteTrace, home screen widgets, single sign-on, scheduled backups, webhooks, and an API and MCP endpoint for your own tools. See the [Settings reference](https://traceapps.github.io/docs/notetrace/settings/).

### Security

- `npm audit --omit=dev` reports 0 vulnerabilities for the app and the server. Tokens for linked apps are stored encrypted and never reach the browser, outbound links and webhooks go through an SSRF guard, and uploads are stored under their real type and served with a sandboxing policy.

---

## [1.0.0-dev02] - 2026-09-18 (pre-release)

Second dev pre-release of the 1.0.0 major. Adds the Wear OS app: your notes, checklists, the CookTrace shopping list and reminders on the wrist, with voice capture, a tile, a watch face complication and full offline use. Also fixes the Trace panel running off the top of the screen in phone browsers.

> **Upgrade note.** This release has two APKs: the phone app and, new, the watch app. Install both; the watch pairs itself the next time you open NoteTrace on the phone. Pull the new server image as well, since the watch relies on a new, lighter notes endpoint. The watch still works against an older server, just with bigger downloads and no note previews.

### Added

- **NoteTrace on Wear OS.** A watch app for Wear OS 3 and up, tested on a Pixel Watch 4. It talks to your server directly over Wi-Fi or LTE, so it keeps working with the phone in another room. Your notes and checklists are listed with pinned ones first, the CookTrace shopping list is grouped by aisle, and upcoming reminders are shown soonest first. Tap a checklist to tick items off, or a note to read it. Ticked items drop to the bottom under a heading that counts them, dimmed and struck through, so you can see what you just did and undo a mis-tap. Every screen scrolls with the crown, and ticking gives a small buzz.
- **No typing to set it up.** The watch pairs itself when you sign in on the phone: the phone hands over your server address and a token through the standard Wear data connection. Signing out on the phone removes them from the watch. If the token later expires or is revoked, the watch asks you to pair again instead of showing errors, and keeps anything it had queued.
- **Speak to the watch.** Speak a note from the main screen, add an item from inside a checklist, or add something to buy from the shopping list. The watch's own speech recognition does the work, so nothing is recorded or uploaded, and it uses whatever language the watch is set to. Say a time and it becomes the reminder instead of part of the text: "call the plumber tomorrow at nine" makes a note reading "call the plumber", due at nine tomorrow. It understands the everyday phrasings (in twenty minutes, tonight, tomorrow at nine, Friday at eight, at 6:30 pm) and reads a time already past today as tomorrow. This is worked out on the watch, so it works without a connection.
- **Reminders on the wrist.** A Reminders row appears when anything is scheduled, with times such as "Today 6:30 PM", "Tomorrow" or "Overdue" in red, and repeating ones marked. Tap a reminder to open its note, or tick it to mark it done. When a reminder fires, the phone's notification appears on the watch with Done and Snooze.
- **A tile and a watch face complication.** The tile, one swipe from the watch face, shows what's due or what's left to buy. The complication puts the same count on the watch face itself ("3 Due", "7 Buy"). Both use the watch's saved copy, so they cost no battery or data and still show something useful offline.
- **Works without a connection.** The watch keeps the last lists it loaded, so it opens and works in a shop with no signal. Ticks, spoken notes, added items and finished reminders wait in a queue and are sent when the connection returns. Each action confirms itself ("Note saved", "Reminder set", "Added") and says when it's waiting for a connection. Ticking the same item twice sends once; saying two items adds two.
- **Choose which notes go on the watch.** On the phone, Settings, Notes, On Your Watch. The default is Everything, so nothing changes unless you pick. Choose "Only what I pick" and each note and checklist gets a switch. Clearing every pick shows everything again, so the watch can't end up empty by accident. The setting syncs across your devices, and reminders and the shopping list are never hidden.
- **A lighter notes list for small screens.** `GET /api/notes?slim=1` returns titles, checklist items, a short plain-text preview of each text note, and reminder times, without bodies, attachments or link previews. Add `watch=1` to limit it to the notes picked for the watch. The watch app uses this endpoint, and it suits any small client of your own.

### Changed

- **Reminder notifications show icons on Done and Snooze.** Without icons, a watch shows the notification's buttons as empty circles.

### Fixed

- **The Trace panel fits the screen in phone browsers.** It was sized in `vh`, which on a phone browser measures the viewport without the address bar and toolbar, so the panel's header was pushed off the top. It now uses the visible viewport. The same fix applies to the Send to CookTrace popover, image viewer, Trace actions, version history, image picker and setup wizard. The Android app was not affected.

### Security

- No new dependencies in the web app or server. `npm audit --omit=dev` reports 0 vulnerabilities for both. The watch app adds its own Android libraries (OkHttp, Wear Compose, Tiles, Wear Complications and Play services Wearable). It stores its server address and token in the watch's private app storage, never logs the token, and deletes both when you sign out on the phone.

**Watch testers:** the watch app has had one wrist on it so far. If something feels slow or awkward, or a phrase you say doesn't set the time you meant, open an issue with the watch model and, for a spoken time, what you said.

