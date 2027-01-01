<!--
  SettingsServerConnection — native-only settings card for the
  local-vs-server toggle. Shown under Settings → Server Connection
  when `isNative` is true. On PWA the section is hidden entirely
  (the PWA always talks to its origin server).

  States:
    • Local mode  — shows "Local Only" status + a form to connect to a
      server (URL, username, password). On submit we authenticate and
      then ask the user how to reconcile local data with the server
      (upload / download / merge), mirroring NutriTrace's flow.
    • Server mode — shows the connected URL, last-sync timestamp,
      Sync Now, Push All, and Disconnect.
-->
<script>
  import { closeOnBack } from '../../lib/back-stack.js';
  import { fade } from 'svelte/transition';
  import { onMount, onDestroy } from 'svelte';
  import {
    isNative, getNativeMode, getServerUrl, setNativeMode, setServerUrl,
    setAuthToken, getAuthToken, explainConnectError, forgetServerCookies, healthNeedsSetup,
  } from '../../lib/platform.js';
  import { _ } from 'svelte-i18n';
  import { showError, showSuccess } from '../../stores/toast.js';
  import { NativeHttp } from '../../lib/native-http.js';
  import { serverAddressCheck, confirmPlainHttp } from '../../lib/plain-http.js';
  import { providerLogo } from '../../lib/provider-logo.js';
  import { classifyServerAddress } from '../../lib/local-address.js';
  import { askPlainHttp } from '../../stores/plainHttp.js';
  import TwoStepChallenge from '../two-step/TwoStepChallenge.svelte';
  import { fullSync, pushAllFromDevice, syncState } from '../../lib/sync.js';
  import { confirmDialog } from '../../stores/confirmDialog.js';
  import { portal } from '../../lib/portal.js';
  import { relativeTime } from '../../lib/relative-time.js';
  import { logout } from '../../stores/auth.js';
  import {
    checkHealth, checkPagesCanRead, discoverSignIn, passwordSignIn, accountFor, ssoSignInUrl, createSignInOptions,
    rememberSsoConnect, forgetSsoConnect, ssoConnectResult, keepSsoLogoutHint, leaveServer, endServerSession,
  } from '../../lib/server-signin.js';

  // Local form state.
  let mode = isNative ? (getNativeMode() || 'local') : 'web';
  let connectedUrl = getServerUrl() || '';
  // On plain http:// (from TraceApps/nutritrace#194): shown under the server's address.
  $: plainHttp = classifyServerAddress(connectedUrl) === 'local';
  let serverUrl = '';
  let username = '';
  let password = '';
  let showPw = false;
  let busy = false;
  let lastSyncDisplay = '';

  // The server's sign-in options, read as soon as its address is in
  // (#36): SSO buttons, and the password fields only when it takes one.
  // Typing clears them; a half-typed host isn't an error (lib/server-signin.js).
  //   optionsState: '' (no address yet) | 'checking' | 'ok' | 'failed'
  // Nothing is sent to a plain-http address before its warning
  // (TraceApps/nutritrace#194): while typing it isn't looked up.
  const _lookupAllowed = (url) => !isNative || ['https', 'confirmed'].includes(serverAddressCheck(url));
  // The app's pages must read the server too (#48): a proxy that strips
  // CORS is said with the options, before anyone signs in.
  async function _discover(url) {
    if (!_lookupAllowed(url)) throw new Error('not asked yet');
    const found = await discoverSignIn(url);
    await checkPagesCanRead(url);
    return found;
  }
  const signInOptions = createSignInOptions({ discover: _discover });
  onDestroy(() => signInOptions.stop());
  let providers = [], passwordLoginEnabled = true, optionsState = '', optionsError = '', optionsFor = '';
  $: ({ state: optionsState, providers, passwordLoginEnabled, error: optionsError, url: optionsFor } = $signInOptions);
  let _pendingLogoutHint = null;   // SSO: lets Log Out end the IdP session too

  // Merge dialog state — mirrors NT's flow.
  //   null            — no dialog
  //   'ask-settings'  — prompt user to pick upload / download / merge
  //   'syncing'       — running the chosen path, show progress
  //   'summary'       — show per-table success/error counts
  let mergeStep = null;
  let mergeProgress = '';
  let mergeProgressPct = 0;
  let mergeStage = '';
  let _pendingServerUrl = '';
  let _pendingUser = null;
  let _pendingMode = null;
  let _sameAccount = false;
  let localCounts = null;
  let migrationSummary = null;

  // Tick once a minute so the relative-time "5 mins ago" stays current
  // without the user reopening the panel.
  let _nowTick = 0;
  const _tick = setInterval(() => _nowTick++, 60_000);
  onDestroy(() => clearInterval(_tick));

  $: lastSyncDisplay = (_nowTick, $syncState.lastSync)
    ? relativeTime($syncState.lastSync)
    : 'Never';
  $: lastSyncTitle = $syncState.lastSync
    ? new Date($syncState.lastSync).toLocaleString()
    : '';

  // ── Connect flow ─────────────────────────────────────────────────────
  const _cleanUrl = () => serverUrl.trim().replace(/\/$/, '');

  // Plain http:// (from TraceApps/nutritrace#194): refused unless the server
  // is on your own network, and then only after the warning. Nothing is sent
  // before this.
  async function _plainHttpOk(url) {
    if (!isNative) return true;
    const plain = serverAddressCheck(url);
    if (plain === 'invalid') { showError($_('plain_http.invalid_address')); return false; }
    if (plain === 'refuse') { await askPlainHttp(url, { kind: 'refuse' }); return false; }
    if (plain === 'ask') {
      if (!(await _askOnce(url))) return false;
      confirmPlainHttp(url);
    }
    return true;
  }

  // Leaving the field asks first, so a tap on Connect right after (the field
  // loses focus to it) waits for that same answer instead of a second sheet.
  let _asking = null;
  function _askOnce(url) {
    if (_asking?.url !== url) {
      const pending = { url, answer: askPlainHttp(url) };
      _asking = pending;
      pending.answer.finally(() => { if (_asking === pending) _asking = null; });
    }
    return _asking.answer;
  }

  // Leaving the address field: a local plain-http address is asked about
  // first (its warning), then its sign-in options are read.
  async function addressLeft() {
    const url = _cleanUrl();
    if (isNative && serverAddressCheck(url) === 'ask') {
      if (!(await _askOnce(url))) return;
      confirmPlainHttp(url);
    }
    if (!_lookupAllowed(url)) return; // a refused or half-typed address: Connect says why
    signInOptions.left(serverUrl);
  }

  // The server is there, set up, and is NoteTrace (not a sign-in proxy's
  // page). False when it said it needs setting up (already said).
  async function _serverReady(url) {
    const health = await NativeHttp.get({ url: `${url}/api/health` });
    if (healthNeedsSetup(health)) { showError($_('native_setup_ct.toast.server_needs_setup')); return false; }
    checkHealth(health); // a sign-in proxy's web page isn't the server (#36)
    await checkPagesCanRead(url); // a proxy that strips CORS (#48)
    return true;
  }

  // Two-step sign-in's second step (nutritrace#222): { kind, pendingToken, url } while open.
  let twoStepChallengeOpen = null;
  async function twoStepDone(e) {
    const { url } = twoStepChallengeOpen;
    const loginData = e.detail || {};
    twoStepChallengeOpen = null;
    busy = true;
    try {
      _pendingLogoutHint = null;
      forgetSsoConnect();
      await _afterSignIn(url, loginData.token, loginData.user || null);
    } catch (err) {
      showError(explainConnectError(err, url, $_));
    } finally {
      busy = false;
    }
  }
  function twoStepRestart(e) {
    twoStepChallengeOpen = null;
    password = '';
    if (e.detail?.message) showError(e.detail.message);
  }

  async function connect() {
    if (!serverUrl.trim()) { showError($_('settings_server_conn.toast.enter_url')); return; }
    if (!username.trim() || !password.trim()) { showError($_('settings_server_conn.toast.enter_credentials')); return; }
    const url = _cleanUrl();
    if (!(await _plainHttpOk(url))) return;
    busy = true;
    try {
      if (!(await _serverReady(url))) return;
      const body = await passwordSignIn(url, username.trim(), password);
      _pendingLogoutHint = null;
      forgetSsoConnect(); // an SSO sign-in left open in the browser is over
      await _afterSignIn(url, body.token, body.user || null);
    } catch (e) {
      // Two-step sign-in (nutritrace#222): the code, or its setup, comes next.
      if (e?.twoStep) { twoStepChallengeOpen = { ...e.twoStep, url }; return; }
      showError(explainConnectError(e, url, $_));
    } finally {
      busy = false;
    }
  }

  // SSO: the sign-in page opens in the browser; the deep link brings the
  // token back here (App.svelte, lib/server-signin.js), and the phone's
  // notes move over as they do after a password sign-in.
  async function connectWithSso(providerId) {
    // One sign-in at a time: a second tap would open another browser and
    // replace the code's secret, so the first one's hand-off would fail.
    if (busy) return;
    const url = _cleanUrl();
    if (!(await _plainHttpOk(url))) return;
    busy = true;
    try {
      if (!(await _serverReady(url))) return;
      rememberSsoConnect(url);
      const { Browser } = await import('@capacitor/browser');
      await Browser.open({ url: await ssoSignInUrl(url, providerId), presentationStyle: 'popover' });
    } catch (e) {
      forgetSsoConnect();
      showError(explainConnectError(e, url, $_));
    } finally {
      busy = false;
    }
  }

  async function _finishSso({ url, token, idTokenHint, providerId }) {
    busy = true;
    try {
      const user = await accountFor(url, token);
      _pendingLogoutHint = idTokenHint && providerId ? { providerId, idTokenHint } : null;
      await _afterSignIn(url, token, user);
    } catch (e) {
      showError(explainConnectError(e, url, $_));
    } finally {
      busy = false;
    }
  }
  onDestroy(ssoConnectResult.subscribe((r) => {
    if (!r) return;
    ssoConnectResult.set(null);
    _finishSso(r);
  }));

  // Signed in, by password or SSO: move the phone's data over the same way.
  async function _afterSignIn(url, token, user) {
    _pendingServerUrl = url;
    _pendingUser = user;
    // The phone's data came from this very account (Disconnect, then
    // Connect again): what it already has isn't sent again.
    try {
      const { cameFromThisAccount } = await import('../../lib/local-account.js');
      _sameAccount = await cameFromThisAccount(url, _pendingUser);
    } catch { _sameAccount = false; }
    // "Is This the Same Server?" closed without an answer: nothing goes
    // up and nothing changes; connecting again asks again.
    if (_sameAccount == null) { await cancelMerge(); return; }
    if (token) setAuthToken(token);
    await forgetServerCookies(url);

    // Count local data so the merge dialog can show what's about to
    // move. On a fresh install this is all zeros and we skip the
    // dialog entirely.
    const { countLocalData } = await import('../../lib/migrate.js');
    localCounts = await countLocalData();

    if (localCounts.total > 0) {
      mergeStep = 'ask-settings';
    } else {
      _finalizeConnect();
    }
  }

  // Apply the user's choice from the merge dialog. Three modes:
  //   upload   — push every local row to the server. Server stays as-is.
  //   download — wipe local first, then let the post-reload sync pull
  //              the server's authoritative state.
  //   merge:    upload local, then pull on reload. May duplicate notes
  //             because they don't have a natural unique key.
  async function _mergeAndConnect(modeChoice) {
    _pendingMode = modeChoice;
    mergeStep = 'syncing';
    mergeProgress = '';
    mergeProgressPct = 0;
    mergeStage = '';
    migrationSummary = null;

    const url = _pendingServerUrl;
    const token = getAuthToken();

    try {
      if (modeChoice === 'download') {
        const { wipeLocalData } = await import('../../lib/migrate.js');
        mergeStage = 'local data';
        mergeProgress = 'Clearing local data…';
        mergeProgressPct = 50;
        await wipeLocalData();
        mergeProgressPct = 100;
      }
      if (modeChoice === 'upload' || modeChoice === 'merge') {
        const { uploadLocalToServer } = await import('../../lib/migrate.js');
        const stageLabels = {
          notes:           'notes',
          labels:          'labels',
          checklist_items: 'checklist items',
          note_labels:     'note labels',
          settings:        'settings',
        };
        migrationSummary = await uploadLocalToServer({
          serverUrl: url,
          authToken: token,
          keepIds: _sameAccount,
          onProgress: (stage, current, total) => {
            mergeStage = stageLabels[stage] || stage;
            mergeProgress = `Uploading ${mergeStage} (${Math.min(current + 1, total)} / ${total})`;
            mergeProgressPct = total > 0 ? Math.round(((current + 1) / total) * 100) : 0;
          },
        });
      }

      // Show the summary so the user can see what landed (and any
      // errors). On download / no-op, finalize directly.
      if (migrationSummary && (migrationSummary.errors.length > 0 || migrationSummary.totalSuccess > 0)) {
        mergeStep = 'summary';
      } else {
        _finalizeConnect();
      }
    } catch (e) {
      mergeStep = null;
      showError($_('settings_server_conn.toast.sync_failed', { values: { reason: e.message || $_('settings_server_conn.toast.sync_unknown') } }));
    }
  }

  async function _finalizeConnect() {
    // The phone's data is this account's now (the choice above decided
    // what of it goes up), and fills from it from the start
    // (lib/local-account.js).
    if (_pendingUser?.id != null) {
      try {
        const { claimForServer } = await import('../../lib/local-account.js');
        await claimForServer(_pendingServerUrl, _pendingUser.id, { created: _pendingUser.created_at || null, clear: _pendingMode === 'download', sameAccount: _sameAccount });
      } catch (e) { console.warn('[connect] claim failed:', e?.message); }
      // The account the app opens with after the reload: this one, never
      // one cached from an earlier server (the same id there is someone
      // else).
      try {
        localStorage.setItem('note:cachedUser', JSON.stringify(_pendingUser));
        localStorage.setItem('wl:userId', String(_pendingUser.id));
      } catch { /* storage unavailable */ }
    }
    // Signed in by SSO: Log Out can end the IdP session too (as App.svelte
    // keeps it for a sign-in from the setup screen). By password: no hint,
    // so one from an earlier SSO never goes to this server.
    keepSsoLogoutHint(_pendingLogoutHint);
    setServerUrl(_pendingServerUrl);
    setNativeMode('server');
    mode = 'server';
    mergeStep = null;
    showSuccess($_('settings_server_conn.toast.connected_reloading'));
    setTimeout(() => window.location.reload(), 600);
  }

  async function cancelMerge() {
    // Cancelling here keeps the auth token (already set) but doesn't
    // flip the mode, so the user can retry without re-entering creds.
    // If they really want to bail entirely they can hit Disconnect once
    // in server mode.
    const pending = _pendingServerUrl;
    // The sign-in just made is given up: it ends at the server too, not
    // waited for (lib/server-signin.js, best effort).
    endServerSession(pending, getAuthToken());
    mergeStep = null;
    _pendingServerUrl = '';
    _pendingLogoutHint = null;
    localCounts = null;
    migrationSummary = null;
    setAuthToken(null);
    await forgetServerCookies(pending);
  }

  // ── Server-mode actions ─────────────────────────────────────────────
  async function syncNow() {
    busy = true;
    try {
      const r = await fullSync(false);
      if (r?.ok === false && r.error) showError(r.error);
      else if (r?.ok) showSuccess($_('settings_server_conn.toast.synced'));
    } finally { busy = false; }
  }

  async function pushAll() {
    const ok = await confirmDialog({
      title: 'Push all local data?',
      message: 'Marks every note as pending and sends it to the server. Use this once when first connecting a server to an existing local-mode library.',
      confirmText: 'Push All',
    });
    if (!ok) return;
    busy = true;
    try {
      const r = await pushAllFromDevice();
      if (r?.ok === false && r.error) showError(r.error);
      else showSuccess($_('settings_server_conn.toast.pushed_all'));
    } finally { busy = false; }
  }

  // Sign out of the server account but KEEP the server URL + native
  // mode. After reload the user lands on the Login gate ready to sign
  // back in (matches NutriTrace's "Log Out" semantics for shared phones
  // or multi-user installs).
  async function logOut() {
    const ok = await confirmDialog({
      title: 'Log out of server?',
      message: 'Signs you out of the server account. Your phone stays connected to the same server — sign back in next time you open the app.',
      confirmText: 'Log Out',
    });
    if (!ok) return;
    busy = true;
    try {
      // logout() answers false when it asked about unsent edits and the
      // answer was no. Saying "logged out" and reloading then would be a lie.
      if (await logout() === false) return;
      showSuccess($_('settings_server_conn.toast.logged_out_reloading'));
      setTimeout(() => window.location.reload(), 300);
    } finally { busy = false; }
  }

  // Disconnect entirely: clear server URL + auth + flip mode back to
  // local. Reloads into local-only experience.
  async function disconnect() {
    const ok = await confirmDialog({
      title: 'Disconnect and use locally?',
      message: 'Stops syncing with this server. Your phone keeps everything it has now; future changes stay on this device until you reconnect.',
      confirmText: 'Disconnect',
      dangerous: true,
    });
    if (!ok) return;
    // What's on the phone is its own from now on (lib/server-signin.js).
    await leaveServer();
    showSuccess($_('settings_server_conn.toast.disconnected_reloading'));
    setTimeout(() => window.location.reload(), 300);
  }
</script>

{#if isNative}
  <div class="card settings-card sv-conn">
    {#if mode === 'server' && connectedUrl}
      <!-- ── Connected state ───────────────────────────────────────── -->
      <div class="row state-row">
        <span class="material-symbols-rounded state-icon ok">cloud_done</span>
        <div class="state-body">
          <div class="state-title">{$_('settings_server_conn.state_connected')}</div>
          <div class="state-sub">{connectedUrl}</div>
          {#if plainHttp}
            <div class="not-encrypted"><span class="material-symbols-rounded" aria-hidden="true">lock_open</span>{$_('plain_http.not_encrypted')}</div>
          {/if}
        </div>
      </div>

      <div class="row sync-row" title={lastSyncTitle}>
        <div class="state-body">
          <div class="row-label">{$_('settings_server_conn.last_synced')}</div>
          <div class="row-value">{lastSyncDisplay}{$syncState.syncing ? ' · syncing…' : ''}</div>
          {#if $syncState.error}<div class="state-error">{$syncState.error}</div>{/if}
        </div>
        <button class="btn btn-secondary small" on:click={syncNow} disabled={busy || $syncState.syncing}>
          <span class="material-symbols-rounded" class:spin={$syncState.syncing}>{$syncState.syncing ? 'autorenew' : 'sync'}</span>
          {$syncState.syncing ? 'Syncing…' : 'Sync now'}
        </button>
      </div>

      <div class="row actions">
        <button class="btn btn-secondary" on:click={pushAll} disabled={busy}>
          <span class="material-symbols-rounded">upload</span>
          Push All
        </button>
        <button class="btn btn-secondary" on:click={logOut} disabled={busy}>
          <span class="material-symbols-rounded">logout</span>
          Log Out
        </button>
        <button class="btn btn-secondary danger" on:click={disconnect} disabled={busy}>
          <span class="material-symbols-rounded">link_off</span>
          Disconnect &amp; Use Locally
        </button>
      </div>
    {:else}
      <!-- ── Local-only state ─────────────────────────────────────── -->
      <div class="row state-row">
        <span class="material-symbols-rounded state-icon">smartphone</span>
        <div class="state-body">
          <div class="state-title">{$_('settings_server_conn.state_local')}</div>
          <div class="state-sub">All data stays on this device. Connect to a NoteTrace server below to sync.</div>
        </div>
      </div>

      <div class="form">
        <label class="form-group">
          <span class="form-label">{$_('settings_server_conn.server_url')}</span>
          <input class="input" type="url"
            placeholder="https://notetrace.example.com"
            bind:value={serverUrl}
            on:input={() => signInOptions.typed(serverUrl)}
            on:blur={addressLeft}
            autocapitalize="off" autocorrect="off" />
        </label>

        <!-- The server's sign-in options (#36): SSO first, and a failure to
             read them said with Retry, never a quietly password-only form. -->
        {#if optionsState === 'checking'}
          <div class="options-note">{$_('server_signin.checking')}</div>
        {:else if optionsState === 'failed'}
          <div class="options-note failed" role="alert">
            <span>{optionsError}</span>
            <button class="btn btn-secondary small" type="button" on:click={() => signInOptions.retry()} disabled={busy}>{$_('server_signin.retry')}</button>
          </div>
        {/if}
        {#if providers.length}
          <div class="sso-list">
            {#each providers as p (p.id)}
              <button class="btn btn-secondary sso-btn" type="button" on:click={() => connectWithSso(p.id)} disabled={busy}>
                {#if p.logo_url}
                  <img src={providerLogo(optionsFor, p.logo_url)} alt="" class="sso-logo" on:error={(e) => e.currentTarget.style.display = 'none'} />
                {:else}
                  <span class="material-symbols-rounded">login</span>
                {/if}
                <span>{$_('login.sso_sign_in_with', { values: { provider: p.display_name || p.name || 'SSO' } })}</span>
              </button>
            {/each}
          </div>
          {#if passwordLoginEnabled}
            <div class="sso-divider"><span>{$_('login.sso_or')}</span></div>
          {/if}
        {/if}

        {#if passwordLoginEnabled}
        <label class="form-group">
          <span class="form-label">{$_('settings_server_conn.username')}</span>
          <input class="input" type="text"
            placeholder={$_('settings_server_conn.username_ph')}
            bind:value={username}
            autocapitalize="off" autocorrect="off" />
        </label>
        <label class="form-group">
          <span class="form-label">{$_('settings_server_conn.password')}</span>
          <div class="pw-wrap">
            {#if showPw}
              <input class="input" type="text" placeholder={$_('settings_server_conn.password_ph')} bind:value={password} />
            {:else}
              <input class="input" type="password" placeholder={$_('settings_server_conn.password_ph')} bind:value={password} />
            {/if}
            <button type="button" class="pw-toggle" on:click={() => showPw = !showPw} aria-label={showPw ? 'Hide password' : 'Show password'}>
              <span class="material-symbols-rounded">{showPw ? 'visibility_off' : 'visibility'}</span>
            </button>
          </div>
        </label>
        <div class="form-actions">
          <button class="btn btn-primary" on:click={connect} disabled={busy}>
            {busy ? 'Connecting…' : 'Connect to Server'}
          </button>
        </div>
        {/if}
      </div>
    {/if}
  </div>
{/if}

{#if twoStepChallengeOpen}
  <div class="merge-overlay" use:portal transition:fade={{ duration: 150 }} use:closeOnBack={() => { twoStepChallengeOpen = null; }}>
    <div class="merge-dialog">
      <TwoStepChallenge challenge={twoStepChallengeOpen} serverUrl={twoStepChallengeOpen.url} account={username.trim()}
        on:done={twoStepDone} on:restart={twoStepRestart} />
    </div>
  </div>
{/if}

<!-- ── Merge dialog ───────────────────────────────────────────────── -->
{#if mergeStep === 'ask-settings'}
  <div class="merge-overlay" use:portal use:closeOnBack={() => {}} transition:fade={{ duration: 150 }}>
    <div class="merge-dialog">
      <h3 class="merge-title">{$_('settings_server_conn.sync_options')}</h3>
      <p class="merge-sub">
        You have data on this phone. How should it be handled when connecting?
      </p>
      {#if localCounts && localCounts.total > 0}
        <div class="merge-counts">
          <div class="merge-counts-title">On this phone:</div>
          <div class="merge-counts-grid">
            {#if localCounts.notes    > 0}<div><strong>{localCounts.notes}</strong> {localCounts.notes === 1 ? 'note' : 'notes'}</div>{/if}
            {#if localCounts.settings > 0}<div><strong>{localCounts.settings}</strong> settings</div>{/if}
          </div>
        </div>
      {/if}
      <div class="merge-options">
        <button class="merge-option" on:click={() => _mergeAndConnect('upload')}>
          <span class="material-symbols-rounded merge-icon">cloud_upload</span>
          <div>
            <div class="merge-option-title">{$_('settings_server_conn.upload_phone_to_server')}</div>
            <div class="merge-option-desc">Send this phone's data to the server. Existing server data stays.</div>
          </div>
        </button>
        <button class="merge-option" on:click={() => _mergeAndConnect('download')}>
          <span class="material-symbols-rounded merge-icon">cloud_download</span>
          <div>
            <div class="merge-option-title">{$_('settings_server_conn.download_server_to_phone')}</div>
            <div class="merge-option-desc">Replace this phone's data with everything from the server. Local data is discarded.</div>
          </div>
        </button>
        <button class="merge-option" on:click={() => _mergeAndConnect('merge')}>
          <span class="material-symbols-rounded merge-icon">sync</span>
          <div>
            <div class="merge-option-title">{$_('settings_server_conn.merge_both')}</div>
            <div class="merge-option-desc">Upload phone data AND pull server data. Nothing is lost, but duplicates are possible.</div>
          </div>
        </button>
        <button class="btn btn-secondary merge-cancel" on:click={cancelMerge}>{$_('settings_server_conn.cancel')}</button>
      </div>
    </div>
  </div>
{:else if mergeStep === 'syncing'}
  <div class="merge-overlay" use:portal use:closeOnBack={() => {}} transition:fade={{ duration: 150 }}>
    <div class="merge-dialog merge-syncing">
      <span class="material-symbols-rounded sync-spin">sync</span>
      <p class="syncing-title">Syncing…</p>
      <p class="syncing-sub">{mergeProgress || 'Preparing…'}</p>
      {#if mergeProgressPct > 0}
        <div class="merge-progress-bar">
          <div class="merge-progress-fill" style="width:{mergeProgressPct}%"></div>
        </div>
      {/if}
    </div>
  </div>
{:else if mergeStep === 'summary' && migrationSummary}
  <div class="merge-overlay" use:portal use:closeOnBack={() => {}} transition:fade={{ duration: 150 }}>
    <div class="merge-dialog">
      <h3 class="merge-title">
        {migrationSummary.errors.length === 0 ? 'Upload complete' : 'Upload finished with issues'}
      </h3>
      <p class="merge-sub">
        {migrationSummary.totalSuccess} of {migrationSummary.total} {migrationSummary.total === 1 ? 'item' : 'items'} uploaded successfully.
      </p>
      <div class="merge-counts">
        <div class="merge-counts-title">Uploaded to server:</div>
        <div class="merge-counts-grid">
          {#if migrationSummary.success.notes    > 0}<div><strong>{migrationSummary.success.notes}</strong> {migrationSummary.success.notes === 1 ? 'note' : 'notes'}</div>{/if}
          {#if migrationSummary.success.settings > 0}<div><strong>{migrationSummary.success.settings}</strong> settings</div>{/if}
        </div>
      </div>
      {#if migrationSummary.errors.length > 0}
        <div class="merge-errors">
          <div class="merge-counts-title err">
            {migrationSummary.errors.length} {migrationSummary.errors.length === 1 ? 'error' : 'errors'}
            {#if migrationSummary.errors.length > 5}(showing first 5){/if}
          </div>
          <ul class="merge-errors-list">
            {#each migrationSummary.errors.slice(0, 5) as err}
              <li><strong>{err.stage}</strong> · {err.name}: {err.message}</li>
            {/each}
          </ul>
        </div>
      {/if}
      <button class="btn btn-primary w-full" on:click={_finalizeConnect}>{$_('settings_server_conn.continue')}</button>
    </div>
  </div>
{/if}

<style>
  .not-encrypted {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin-top: 4px;
    font-size: 12px;
    font-weight: 600;
    color: var(--warning, #f59e0b);
  }
  .not-encrypted .material-symbols-rounded { font-size: 15px; }
  .sv-conn { display: flex; flex-direction: column; gap: 14px; padding: 14px; }
  .row { display: flex; align-items: center; gap: 12px; }
  .state-row .state-icon {
    font-size: 32px; color: var(--text-3);
    background: var(--surface-2);
    width: 48px; height: 48px;
    border-radius: 50%;
    display: flex; align-items: center; justify-content: center;
    flex-shrink: 0;
  }
  .state-row .state-icon.ok { color: var(--accent); background: color-mix(in srgb, var(--accent) 14%, transparent); }
  .state-body { flex: 1; min-width: 0; }
  .state-title { font-weight: 700; font-size: 15px; color: var(--text-1); }
  .state-sub { font-size: 12px; color: var(--text-3); margin-top: 2px; word-break: break-all; }
  .state-error { font-size: 12px; color: var(--danger); margin-top: 4px; }
  .sync-row { justify-content: space-between; gap: 12px; }
  .sync-row .row-label { font-size: 13px; font-weight: 600; color: var(--text-1); }
  .sync-row .row-value { font-size: 12px; color: var(--text-3); margin-top: 2px; }
  .btn.small { height: 32px; font-size: 12px; padding: 0 12px; display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; }
  .btn.small .material-symbols-rounded { font-size: 16px; }
  .spin { animation: spin 1.1s linear infinite; }
  @keyframes spin { from { transform: rotate(0); } to { transform: rotate(360deg); } }

  .actions { flex-wrap: wrap; gap: 8px; }
  .actions .btn { display: inline-flex; align-items: center; gap: 6px; }
  .actions .btn .material-symbols-rounded { font-size: 16px; }
  .btn.danger {
    color: var(--danger);
    border-color: color-mix(in srgb, var(--danger) 30%, var(--border));
  }
  .btn.danger:hover {
    background: color-mix(in srgb, var(--danger) 14%, transparent);
  }

  .form { display: flex; flex-direction: column; gap: 12px; margin-top: 4px; }
  .form-group { display: flex; flex-direction: column; gap: 4px; }
  .form-label { font-size: 12px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--text-3); }
  .pw-wrap { position: relative; }
  .pw-toggle {
    position: absolute; right: 6px; top: 50%;
    transform: translateY(-50%);
    background: none; border: none; cursor: pointer;
    color: var(--text-3); padding: 4px;
  }
  .pw-toggle .material-symbols-rounded { font-size: 18px; }
  .pw-wrap .input { padding-right: 40px; }
  .form-actions { display: flex; justify-content: flex-end; }
  .options-note { font-size: 13px; color: var(--text-3); }
  .options-note.failed {
    display: flex; flex-direction: column; align-items: flex-start; gap: 8px;
    padding: 10px 12px; border-radius: 8px; color: var(--text-2);
    background: color-mix(in srgb, var(--danger) 8%, transparent);
  }
  .sso-list { display: flex; flex-direction: column; gap: 8px; }
  .sso-btn { display: flex; align-items: center; justify-content: center; gap: 10px; width: 100%; }
  .sso-btn .material-symbols-rounded { font-size: 18px; }
  .sso-logo { width: 18px; height: 18px; object-fit: contain; }
  .sso-divider { display: flex; align-items: center; gap: 10px; font-size: 12px; color: var(--text-3); }
  .sso-divider::before, .sso-divider::after { content: ''; flex: 1; height: 1px; background: var(--border); }

  /* ── Merge dialog ──────────────────────────────────────────────── */
  .merge-overlay {
    position: fixed; inset: 0;
    background: var(--overlay, rgba(0, 0, 0, 0.55));
    -webkit-backdrop-filter: blur(8px);
    backdrop-filter: var(--backdrop-blur, blur(8px));
    z-index: 200;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
  }
  .merge-dialog {
    background: var(--surface-1);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 20px;
    max-width: 440px;
    width: 100%;
    box-shadow: 0 24px 64px rgba(0,0,0,0.45);
    color: var(--text-1);
  }
  .merge-title { margin: 0 0 6px; font-size: 18px; color: var(--text-1); }
  .merge-sub   { margin: 0 0 14px; font-size: 13px; color: var(--text-3); line-height: 1.5; }
  .merge-counts {
    background: var(--surface-2);
    border-radius: var(--radius-md);
    padding: 10px 12px;
    margin: 0 0 14px;
  }
  .merge-counts-title { font-size: 12px; font-weight: 700; color: var(--text-2); margin-bottom: 6px; }
  .merge-counts-title.err { color: var(--danger); }
  .merge-counts-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 12px; font-size: 13px; color: var(--text-2); }
  .merge-counts-grid strong { color: var(--accent); }
  .merge-options { display: flex; flex-direction: column; gap: 8px; }
  .merge-option {
    display: flex; align-items: flex-start; gap: 12px;
    padding: 12px;
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    cursor: pointer;
    text-align: left;
    color: var(--text-1);
  }
  .merge-option:hover { background: color-mix(in srgb, var(--accent) 8%, var(--surface-2)); border-color: color-mix(in srgb, var(--accent) 30%, var(--border)); }
  .merge-option-title { font-weight: 700; font-size: 14px; }
  .merge-option-desc  { font-size: 12px; color: var(--text-3); margin-top: 2px; line-height: 1.4; }
  .merge-icon { font-size: 22px; color: var(--accent); flex-shrink: 0; margin-top: 2px; }
  .merge-cancel { margin-top: 4px; }

  .merge-syncing { text-align: center; }
  .sync-spin { font-size: 36px; color: var(--accent); animation: spin 1.2s linear infinite; }
  @keyframes spin { from { transform: rotate(0); } to { transform: rotate(360deg); } }
  .syncing-title { font-size: 15px; color: var(--text-1); margin: 12px 0 4px; font-weight: 600; }
  .syncing-sub   { font-size: 13px; color: var(--text-3); margin: 0; }
  .merge-progress-bar {
    margin-top: 14px;
    width: 100%; height: 6px;
    background: var(--surface-2);
    border-radius: 999px;
    overflow: hidden;
  }
  .merge-progress-fill {
    height: 100%;
    background: var(--accent);
    transition: width 180ms ease;
  }
  .merge-errors { margin: 0 0 14px; }
  .merge-errors-list { font-size: 12px; color: var(--text-3); padding-left: 18px; margin: 6px 0 0; line-height: 1.5; }
  .w-full { width: 100%; }
</style>
