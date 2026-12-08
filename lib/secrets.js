import Gio from 'gi://Gio';
import Secret from 'gi://Secret?version=1';

Gio._promisify(Secret, 'password_lookup', 'password_lookup_finish');
Gio._promisify(Secret, 'password_store', 'password_store_finish');
Gio._promisify(Secret, 'password_clear', 'password_clear_finish');

// Built lazily on first use rather than at module scope: extensions must not
// create GObject instances before enable() runs, since modules can be
// imported before that point.
let accountSchema = null;
function getAccountSchema() {
    if (accountSchema === null) {
        accountSchema = new Secret.Schema(
            'org.gnome.shell.extensions.imap-mail-checker.Account',
            Secret.SchemaFlags.NONE,
            { 'account-id': Secret.SchemaAttributeType.STRING });
    }
    return accountSchema;
}

/**
 * @param {string} accountId
 * @param {Gio.Cancellable|null} cancellable
 * @returns {Promise<string|null>}
 */
export function lookupPassword(accountId, cancellable = null) {
    return Secret.password_lookup(getAccountSchema(), { 'account-id': accountId }, cancellable);
}

/**
 * @param {string} accountId
 * @param {string} label
 * @param {string} password
 * @param {Gio.Cancellable|null} cancellable
 * @returns {Promise<boolean>}
 */
export function storePassword(accountId, label, password, cancellable = null) {
    return Secret.password_store(
        getAccountSchema(), { 'account-id': accountId }, Secret.COLLECTION_DEFAULT,
        label, password, cancellable);
}

/**
 * @param {string} accountId
 * @param {Gio.Cancellable|null} cancellable
 * @returns {Promise<boolean>}
 */
export function clearPassword(accountId, cancellable = null) {
    return Secret.password_clear(getAccountSchema(), { 'account-id': accountId }, cancellable);
}
