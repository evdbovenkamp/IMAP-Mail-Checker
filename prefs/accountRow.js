import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';

import { storePassword } from '../lib/secrets.js';

const NOTIFICATION_OPTIONS = ['Use global default', 'On', 'Off'];

function notificationOptionIndex(value) {
    if (value === true)
        return 1;
    if (value === false)
        return 2;
    return 0;
}

function notificationOptionValue(index) {
    return index === 1 ? true : index === 2 ? false : null;
}

/**
 * Builds one Adw.PreferencesGroup for a single account. Nothing is written
 * to GSettings or the keyring while the user is still typing: each field
 * only commits on explicit "apply" (Adw.EntryRow's apply button/Enter) or on
 * a toggle/spin change, never on every keystroke - that would rebuild the
 * poller's timers and could re-arm a login-suspended account mid-edit.
 *
 * @param {Gio.Settings} settings
 * @param {object} account
 * @param {{onChanged: (account: object) => void, onDeleted: (accountId: string) => void}} callbacks
 * @returns {Adw.PreferencesGroup}
 */
export function buildAccountGroup(settings, account, { onChanged, onDeleted }) {
    const draft = { ...account };
    const group = new Adw.PreferencesGroup({ title: draft.label || draft.host || 'Account' });

    const save = () => onChanged({ ...draft });

    const deleteButton = new Gtk.Button({
        icon_name: 'user-trash-symbolic',
        valign: Gtk.Align.CENTER,
        css_classes: ['flat', 'destructive-action'],
        tooltip_text: 'Remove this account',
    });
    deleteButton.connect('clicked', () => onDeleted(draft.id));
    group.set_header_suffix(deleteButton);

    const labelRow = new Adw.EntryRow({ title: 'Label', text: draft.label, show_apply_button: true });
    labelRow.connect('apply', () => {
        draft.label = labelRow.text.trim() || draft.label;
        group.title = draft.label;
        save();
    });
    group.add(labelRow);

    const hostRow = new Adw.EntryRow({ title: 'Host', text: draft.host, show_apply_button: true });
    hostRow.connect('apply', () => {
        const value = hostRow.text.trim();
        if (value.length === 0) {
            hostRow.text = draft.host;
            return;
        }
        draft.host = value;
        save();
    });
    group.add(hostRow);

    const portRow = new Adw.SpinRow({
        title: 'Port',
        adjustment: new Gtk.Adjustment({ lower: 1, upper: 65535, step_increment: 1 }),
        value: draft.port,
    });
    portRow.connect('notify::value', () => {
        draft.port = Math.round(portRow.value);
        save();
    });
    group.add(portRow);

    const usernameRow = new Adw.EntryRow({ title: 'Username', text: draft.username, show_apply_button: true });
    usernameRow.connect('apply', () => {
        const value = usernameRow.text.trim();
        if (value.length === 0) {
            usernameRow.text = draft.username;
            return;
        }
        draft.username = value;
        save();
    });
    group.add(usernameRow);

    const passwordRow = new Adw.PasswordEntryRow({
        title: 'Password',
        text: '',
        tooltip_text: 'Leave blank to keep the current password',
    });
    passwordRow.connect('apply', () => {
        const typed = passwordRow.text;
        if (typed.length === 0)
            return;
        storePassword(draft.id, draft.label, typed)
            .then(() => { passwordRow.text = ''; })
            .catch(e => logError(e, 'imap-mail-checker: failed to store password'));
    });
    group.add(passwordRow);

    const folderRow = new Adw.EntryRow({ title: 'Folder', text: draft.folder, show_apply_button: true });
    folderRow.connect('apply', () => {
        draft.folder = folderRow.text.trim() || 'INBOX';
        save();
    });
    group.add(folderRow);

    const enabledRow = new Adw.SwitchRow({ title: 'Enabled', active: draft.enabled });
    enabledRow.connect('notify::active', () => {
        draft.enabled = enabledRow.active;
        save();
    });
    group.add(enabledRow);

    const customIntervalRow = new Adw.SwitchRow({
        title: 'Custom poll interval',
        subtitle: 'Otherwise the global interval is used',
        active: draft.pollIntervalSeconds !== null,
    });
    group.add(customIntervalRow);

    const intervalRow = new Adw.SpinRow({
        title: 'Poll interval (seconds)',
        adjustment: new Gtk.Adjustment({ lower: 15, upper: 3600, step_increment: 15 }),
        value: draft.pollIntervalSeconds ?? settings.get_uint('global-poll-interval'),
        sensitive: draft.pollIntervalSeconds !== null,
    });
    group.add(intervalRow);

    customIntervalRow.connect('notify::active', () => {
        intervalRow.sensitive = customIntervalRow.active;
        draft.pollIntervalSeconds = customIntervalRow.active ? Math.round(intervalRow.value) : null;
        save();
    });
    intervalRow.connect('notify::value', () => {
        if (!customIntervalRow.active)
            return;
        draft.pollIntervalSeconds = Math.round(intervalRow.value);
        save();
    });

    const notificationsRow = new Adw.ComboRow({
        title: 'Notifications for this account',
        model: Gtk.StringList.new(NOTIFICATION_OPTIONS),
        selected: notificationOptionIndex(draft.notificationsEnabled),
    });
    notificationsRow.connect('notify::selected', () => {
        draft.notificationsEnabled = notificationOptionValue(notificationsRow.selected);
        save();
    });
    group.add(notificationsRow);

    const acceptInvalidCertRow = new Adw.SwitchRow({
        title: 'Accept invalid/self-signed certificate',
        subtitle: 'Only enable this if you trust this specific server and understand ' +
            'this disables certificate validation for this account',
        active: draft.acceptInvalidCert,
    });
    acceptInvalidCertRow.connect('notify::active', () => {
        draft.acceptInvalidCert = acceptInvalidCertRow.active;
        save();
    });
    group.add(acceptInvalidCertRow);

    return group;
}
