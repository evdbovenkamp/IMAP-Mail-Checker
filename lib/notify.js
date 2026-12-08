import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { effectiveNotificationsEnabled } from './accountStore.js';

// The standard freedesktop.org sound-naming-spec event for new mail. Played
// via global.display.get_sound_player(), the same Meta/Mutter API GNOME
// Shell's own notifications use internally - no extra library to install,
// and it follows the user's current system sound theme/volume.
const NEW_MAIL_SOUND_THEME_EVENT = 'message-new-email';

/**
 * Plays the system's short "new mail" sound, independent of whether a
 * desktop notification popup is also shown.
 * @param {Gio.Settings} settings
 */
function playPingSound(settings) {
    if (!settings.get_boolean('play-sound-on-new-mail'))
        return;
    try {
        global.display.get_sound_player().play_from_theme(
            NEW_MAIL_SOUND_THEME_EVENT, 'New mail', null);
    } catch (e) {
        logError(e, 'imap-mail-checker: failed to play the new-mail sound');
    }
}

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
    playPingSound(settings);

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
