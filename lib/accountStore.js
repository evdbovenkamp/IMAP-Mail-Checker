import GLib from 'gi://GLib';

/**
 * @returns {string}
 */
export function createAccountId() {
    return GLib.uuid_string_random();
}

/**
 * @param {any} raw
 * @returns {{id: string, label: string, host: string, port: number, username: string,
 *            folder: string, pollIntervalSeconds: number|null,
 *            notificationsEnabled: boolean|null, acceptInvalidCert: boolean,
 *            webmailUrl: string, enabled: boolean}|null}
 *   null when the entry is missing a required field and cannot be repaired.
 */
function normalizeAccount(raw) {
    if (!raw || typeof raw !== 'object')
        return null;

    // host/username are intentionally allowed to be empty here: a freshly
    // added account starts blank and is persisted immediately so its id is
    // stable while the user fills in the rest. The poller treats a blank
    // host/username as "not configured yet" rather than attempting to poll.
    const host = typeof raw.host === 'string' ? raw.host.trim() : '';
    const username = typeof raw.username === 'string' ? raw.username.trim() : '';
    const label = typeof raw.label === 'string' && raw.label.trim().length > 0
        ? raw.label.trim() : (username && host ? `${username}@${host}` : 'New account');

    const port = Number.isInteger(raw.port) && raw.port > 0 && raw.port <= 65535 ? raw.port : 993;
    const folder = typeof raw.folder === 'string' && raw.folder.trim().length > 0
        ? raw.folder.trim() : 'INBOX';

    // A bare domain/host typed into the webmail field (no "scheme://") would
    // make launch_default_for_uri() fail silently, so default it to https.
    let webmailUrl = typeof raw.webmailUrl === 'string' ? raw.webmailUrl.trim() : '';
    if (webmailUrl.length > 0 && !webmailUrl.includes('://'))
        webmailUrl = `https://${webmailUrl}`;

    return {
        id: typeof raw.id === 'string' && raw.id.length > 0 ? raw.id : createAccountId(),
        label,
        host,
        port,
        username,
        folder,
        pollIntervalSeconds: Number.isInteger(raw.pollIntervalSeconds) && raw.pollIntervalSeconds > 0
            ? raw.pollIntervalSeconds : null,
        notificationsEnabled: typeof raw.notificationsEnabled === 'boolean'
            ? raw.notificationsEnabled : null,
        acceptInvalidCert: raw.acceptInvalidCert === true,
        webmailUrl,
        enabled: raw.enabled !== false,
    };
}

/**
 * @param {Gio.Settings} settings
 * @returns {Array<ReturnType<typeof normalizeAccount>>}
 */
export function loadAccounts(settings) {
    const raw = settings.get_string('accounts');
    let parsed;
    try {
        parsed = JSON.parse(raw);
    } catch (e) {
        logError(e, 'imap-mail-checker: malformed accounts JSON, ignoring');
        return [];
    }

    if (!Array.isArray(parsed))
        return [];

    return parsed.map(normalizeAccount).filter(account => account !== null);
}

/**
 * @param {Gio.Settings} settings
 * @param {Array<object>} accounts
 */
export function saveAccounts(settings, accounts) {
    settings.set_string('accounts', JSON.stringify(accounts));
}

/**
 * @param {object} account
 * @param {Gio.Settings} settings
 * @returns {number}
 */
export function effectivePollIntervalSeconds(account, settings) {
    return account.pollIntervalSeconds ?? settings.get_uint('global-poll-interval');
}

/**
 * @param {object} account
 * @param {Gio.Settings} settings
 * @returns {boolean}
 */
export function effectiveNotificationsEnabled(account, settings) {
    return account.notificationsEnabled ?? settings.get_boolean('global-notifications-enabled');
}
