import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import { pollAccount, ImapAuthError } from './imapClient.js';
import * as AccountStore from './accountStore.js';
import { lookupPassword } from './secrets.js';
import { notifyNewMail } from './notify.js';
import { Indicator } from './indicator.js';

const CACHE_FILE_PATH = GLib.build_filenamev(
    [GLib.get_user_cache_dir(), 'imap-mail-checker', 'state.json']);

Gio._promisify(Gio.File.prototype, 'load_contents_async', 'load_contents_finish');
Gio._promisify(Gio.File.prototype, 'replace_contents_bytes_async', 'replace_contents_finish');

/**
 * Owns one GLib timer per enabled account, the indicator, and the baseline
 * cache used to tell "new mail arrived" apart from "nothing changed".
 * One instance per enable()/disable() cycle; nothing here outlives disable().
 */
export class Poller {
    constructor(extension) {
        this._extension = extension;
        this._settings = extension.getSettings();
        this._indicator = null;
        /** @type {Map<string, object>} accountId -> per-account runtime state */
        this._state = new Map();
        /** @type {Map<string, {unseen: number, uidNext: number|null, uidValidity: number|null}>} */
        this._baseline = new Map();
        this._settingsChangedIds = [];
        this._networkMonitor = null;
        this._networkChangedId = 0;
    }

    start() {
        this._loadBaseline();

        this._indicator = new Indicator(this);
        Main.panel.addToStatusArea('imap-mail-checker-indicator', this._indicator);

        this._settingsChangedIds = [
            this._settings.connect('changed::accounts', () => this._rebuild()),
            this._settings.connect('changed::global-poll-interval', () => this._rebuild()),
            this._settings.connect('changed::global-notifications-enabled', () => this._render()),
            this._settings.connect('changed::show-zero-counts-in-panel', () => this._render()),
        ];

        this._networkMonitor = Gio.NetworkMonitor.get_default();
        this._networkAvailable = this._networkMonitor.get_network_available();
        this._networkChangedId = this._networkMonitor.connect('network-changed', (_m, available) => {
            const cameBackOnline = available && !this._networkAvailable;
            this._networkAvailable = available;
            if (cameBackOnline)
                this.refreshAll();
        });

        this._rebuild();
    }

    stop() {
        for (const id of this._settingsChangedIds)
            this._settings.disconnect(id);
        this._settingsChangedIds = [];

        if (this._networkMonitor && this._networkChangedId)
            this._networkMonitor.disconnect(this._networkChangedId);
        this._networkMonitor = null;
        this._networkChangedId = 0;

        for (const state of this._state.values())
            this._cancelPending(state);
        this._state.clear();

        if (this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
        }
    }

    openPreferences() {
        this._extension.openPreferences();
    }

    /**
     * Bypasses backoff/suspension for one immediate manual retry per account.
     * An account that is already being polled right now is left alone rather
     * than cancelled-and-restarted, so a second overlapping run can never be
     * started against the same mutable per-account state.
     */
    refreshAll() {
        for (const state of this._state.values()) {
            if (!state.account.enabled)
                continue;
            state.suspended = false;
            state.backoffSeconds = AccountStore.effectivePollIntervalSeconds(state.account, this._settings);
            if (state.cancellable !== null)
                continue;
            if (state.timerId !== null) {
                GLib.source_remove(state.timerId);
                state.timerId = null;
            }
            this._triggerPollNow(state);
        }
    }

    getAccountStates() {
        return Array.from(this._state.values()).map(state => ({
            id: state.account.id,
            label: state.account.label,
            enabled: state.account.enabled,
            unseen: state.unseen,
            error: state.lastError,
            suspended: state.suspended,
            webmailUrl: state.account.webmailUrl,
        }));
    }

    getShowZeroCounts() {
        return this._settings.get_boolean('show-zero-counts-in-panel');
    }

    _rebuild() {
        const accounts = AccountStore.loadAccounts(this._settings);
        const seenIds = new Set();

        for (const account of accounts) {
            seenIds.add(account.id);
            let state = this._state.get(account.id);
            if (!state) {
                state = this._createAccountState(account);
                this._state.set(account.id, state);
            } else {
                state.account = account;
            }

            if (!account.enabled)
                this._cancelPending(state);
            else if (state.timerId === null && state.cancellable === null)
                this._scheduleNextPoll(state, 0);
        }

        for (const [id, state] of this._state) {
            if (seenIds.has(id))
                continue;
            this._cancelPending(state);
            this._state.delete(id);
            this._baseline.delete(id);
        }

        this._saveBaseline();
        this._render();
    }

    _createAccountState(account) {
        return {
            account,
            timerId: null,
            cancellable: null,
            suspended: false,
            backoffSeconds: AccountStore.effectivePollIntervalSeconds(account, this._settings),
            lastError: null,
            unseen: 0,
        };
    }

    _cancelPending(state) {
        if (state.timerId !== null) {
            GLib.source_remove(state.timerId);
            state.timerId = null;
        }
        if (state.cancellable !== null) {
            state.cancellable.cancel();
            state.cancellable = null;
        }
    }

    _scheduleNextPoll(state, delaySeconds) {
        if (state.timerId !== null)
            return;
        state.timerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, delaySeconds, () => {
            state.timerId = null;
            this._triggerPollNow(state);
            return GLib.SOURCE_REMOVE;
        });
    }

    _triggerPollNow(state) {
        if (!this._state.has(state.account.id))
            return;
        if (!state.account.enabled || state.suspended || state.cancellable !== null)
            return;

        if (!state.account.host || !state.account.username) {
            state.lastError = 'Account is not fully configured yet';
            this._render();
            return;
        }

        if (this._networkMonitor && !this._networkMonitor.get_network_available()) {
            this._scheduleNextPoll(
                state, AccountStore.effectivePollIntervalSeconds(state.account, this._settings));
            return;
        }

        state.cancellable = new Gio.Cancellable();
        this._runPoll(state).catch(e => logError(e, 'imap-mail-checker: unexpected poller failure'));
    }

    async _runPoll(state) {
        const account = state.account;
        try {
            const password = await lookupPassword(account.id);
            if (password === null) {
                state.lastError = 'No password stored for this account';
                state.suspended = true;
                return;
            }

            const result = await pollAccount(account, password, state.cancellable);
            state.lastError = null;
            state.backoffSeconds = AccountStore.effectivePollIntervalSeconds(account, this._settings);
            this._handlePollResult(state, result);
        } catch (e) {
            if (e instanceof ImapAuthError) {
                state.suspended = true;
                state.lastError = 'Login failed - check username and password';
            } else {
                state.lastError = e.message || String(e);
                const base = AccountStore.effectivePollIntervalSeconds(account, this._settings);
                state.backoffSeconds = Math.min(state.backoffSeconds * 2, base * 10);
            }
        } finally {
            // state.cancellable is only null here already if disable()/_rebuild()
            // cancelled and tore this account down while the poll was in flight;
            // in that case the account must not be rescheduled.
            const wasTornDownExternally = state.cancellable === null;
            state.cancellable = null;
            this._render();
            if (!wasTornDownExternally && this._state.has(account.id)
                && account.enabled && !state.suspended)
                this._scheduleNextPoll(state, state.backoffSeconds);
        }
    }

    _handlePollResult(state, result) {
        const account = state.account;
        state.unseen = result.unseen;

        const previous = this._baseline.get(account.id);
        this._baseline.set(account.id, result);
        this._saveBaseline();

        if (!previous || previous.uidValidity !== result.uidValidity)
            return;

        let arrivedCount = null;
        if (result.uidNext !== null && previous.uidNext !== null)
            arrivedCount = Math.max(0, result.uidNext - previous.uidNext);
        else if (result.unseen > previous.unseen)
            arrivedCount = result.unseen - previous.unseen;

        if (arrivedCount)
            notifyNewMail(account, this._settings, arrivedCount);
    }

    _render() {
        if (this._indicator)
            this._indicator.refresh();
    }

    async _loadBaseline() {
        try {
            const file = Gio.File.new_for_path(CACHE_FILE_PATH);
            const [contents] = await file.load_contents_async(null);
            const parsed = JSON.parse(new TextDecoder().decode(contents));
            for (const [id, value] of Object.entries(parsed))
                this._baseline.set(id, value);
        } catch {
            // no cache yet, or it is corrupt - start with an empty baseline
        }
    }

    async _saveBaseline() {
        try {
            // Directory creation is a cheap metadata-only syscall, not file
            // content IO, so this stays synchronous; the actual read/write
            // of the (small but unbounded-ish) JSON blob below is async.
            GLib.mkdir_with_parents(GLib.path_get_dirname(CACHE_FILE_PATH), 0o700);
            const file = Gio.File.new_for_path(CACHE_FILE_PATH);
            const bytes = GLib.Bytes.new(
                new TextEncoder().encode(JSON.stringify(Object.fromEntries(this._baseline))));
            await file.replace_contents_bytes_async(bytes, null, false, Gio.FileCreateFlags.NONE, null);
        } catch (e) {
            logError(e, 'imap-mail-checker: failed to persist baseline cache');
        }
    }
}
