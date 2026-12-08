import Gio from 'gi://Gio';
import Secret from 'gi://Secret?version=1';

Gio._promisify(Secret, 'password_lookup', 'password_lookup_finish');
Gio._promisify(Secret, 'password_store', 'password_store_finish');
Gio._promisify(Secret, 'password_clear', 'password_clear_finish');

const ACCOUNT_SCHEMA = new Secret.Schema(
    'org.gnome.shell.extensions.imap-mail-checker.Account',
    Secret.SchemaFlags.NONE,
    { 'account-id': Secret.SchemaAttributeType.STRING });

/**
 * @param {string} accountId
 * @param {Gio.Cancellable|null} cancellable
 * @returns {Promise<string|null>}
 */
export function lookupPassword(accountId, cancellable = null) {
    return Secret.password_lookup(ACCOUNT_SCHEMA, { 'account-id': accountId }, cancellable);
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
        ACCOUNT_SCHEMA, { 'account-id': accountId }, Secret.COLLECTION_DEFAULT,
        label, password, cancellable);
}

/**
 * @param {string} accountId
 * @param {Gio.Cancellable|null} cancellable
 * @returns {Promise<boolean>}
 */
export function clearPassword(accountId, cancellable = null) {
    return Secret.password_clear(ACCOUNT_SCHEMA, { 'account-id': accountId }, cancellable);
}
