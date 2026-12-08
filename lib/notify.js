import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { effectiveNotificationsEnabled } from './accountStore.js';

/**
 * Thin wrapper around Main.notify(), chosen over building a dedicated
 * MessageTray.Source/Notification pair because Main.notify() is the one
 * notification entry point that stayed unchanged across GNOME Shell 45-50,
 * and it avoids owning a Source's lifecycle across enable()/disable().
 *
 * @param {object} account
 * @param {Gio.Settings} settings
 * @param {number} newMessageCount
 */
export function notifyNewMail(account, settings, newMessageCount) {
    if (!effectiveNotificationsEnabled(account, settings))
        return;

    const body = newMessageCount === 1
        ? `1 new message in ${account.folder}`
        : `${newMessageCount} new messages in ${account.folder}`;

    try {
        Main.notify(account.label, body);
    } catch (e) {
        logError(e, 'imap-mail-checker: failed to show a notification');
    }
}
