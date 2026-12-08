import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import Adw from 'gi://Adw';

import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import { buildAccountsPage } from './prefs/accountsPage.js';

export default class ImapMailCheckerPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        const generalPage = new Adw.PreferencesPage({
            title: 'General',
            icon_name: 'preferences-system-symbolic',
        });
        const generalGroup = new Adw.PreferencesGroup();
        generalPage.add(generalGroup);

        const notificationsRow = new Adw.SwitchRow({
            title: 'Notifications',
            subtitle: 'Show a desktop notification when new mail arrives',
        });
        settings.bind('global-notifications-enabled', notificationsRow, 'active',
            Gio.SettingsBindFlags.DEFAULT);
        generalGroup.add(notificationsRow);

        const soundRow = new Adw.SwitchRow({
            title: 'Play a sound',
            subtitle: 'Play a short sound when new mail arrives, independent of notifications',
        });
        settings.bind('play-sound-on-new-mail', soundRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        generalGroup.add(soundRow);

        const intervalRow = new Adw.SpinRow({
            title: 'Poll interval (seconds)',
            subtitle: 'Used by accounts that do not set their own interval',
            adjustment: new Gtk.Adjustment({ lower: 15, upper: 3600, step_increment: 15 }),
        });
        settings.bind('global-poll-interval', intervalRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        generalGroup.add(intervalRow);

        const showZeroRow = new Adw.SwitchRow({
            title: 'Show "0" in the top bar',
            subtitle: 'Otherwise the count is hidden while there is no unread mail',
        });
        settings.bind('show-zero-counts-in-panel', showZeroRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        generalGroup.add(showZeroRow);

        window.add(generalPage);
        window.add(buildAccountsPage(settings));
    }
}
