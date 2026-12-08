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
 * Builds one Adw.PreferencesGroup for a single account. Every field only
 * edits an in-memory draft; nothing reaches GSettings or the keyring until
 * the group's own "Save" button is clicked. That single, explicit action is
 * what a user expects from a form, and it also means a half-typed host or a
 * password keystroke never rebuilds the poller's timers or re-arms a
 * login-suspended account on its own.
 *
 * @param {Gio.Settings} settings
 * @param {object} account
 * @param {{onChanged: (account: object) => void, onDeleted: (accountId: string) => void}} callbacks
 * @returns {Adw.PreferencesGroup}
 */
export function buildAccountGroup(settings, account, { onChanged, onDeleted }) {
    const draft = { ...account };
    const group = new Adw.PreferencesGroup({ title: draft.label || draft.host || 'Account' });

    const headerBox = new Gtk.Box({ spacing: 6, valign: Gtk.Align.CENTER });

    const saveButton = new Gtk.Button({
        label: 'Save',
        valign: Gtk.Align.CENTER,
        css_classes: ['suggested-action'],
    });
    headerBox.append(saveButton);

    const deleteButton = new Gtk.Button({
        icon_name: 'user-trash-symbolic',
        valign: Gtk.Align.CENTER,
        css_classes: ['flat', 'destructive-action'],
        tooltip_text: 'Remove this account',
    });
    headerBox.append(deleteButton);

    group.set_header_suffix(headerBox);
    deleteButton.connect('clicked', () => onDeleted(draft.id));

    const labelRow = new Adw.EntryRow({ title: 'Label', text: draft.label, show_apply_button: true });
    const applyLabel = () => { draft.label = labelRow.text.trim() || draft.label; };
    labelRow.connect('apply', applyLabel);
    group.add(labelRow);

    const hostRow = new Adw.EntryRow({ title: 'Host', text: draft.host, show_apply_button: true });
    const applyHost = () => { draft.host = hostRow.text.trim(); };
    hostRow.connect('apply', applyHost);
    group.add(hostRow);

    const portRow = new Adw.SpinRow({
        title: 'Port',
        adjustment: new Gtk.Adjustment({ lower: 1, upper: 65535, step_increment: 1 }),
        value: draft.port,
    });
    group.add(portRow);

    const usernameRow = new Adw.EntryRow({ title: 'Username', text: draft.username, show_apply_button: true });
    const applyUsername = () => { draft.username = usernameRow.text.trim(); };
    usernameRow.connect('apply', applyUsername);
    group.add(usernameRow);

    const passwordRow = new Adw.PasswordEntryRow({
        title: 'Password',
        text: '',
        tooltip_text: 'Leave blank to keep the current password',
    });
    group.add(passwordRow);

    const folderRow = new Adw.EntryRow({ title: 'Folder', text: draft.folder, show_apply_button: true });
    const applyFolder = () => { draft.folder = folderRow.text.trim() || 'INBOX'; };
    folderRow.connect('apply', applyFolder);
    group.add(folderRow);

    const enabledRow = new Adw.SwitchRow({ title: 'Enabled', active: draft.enabled });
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
    });

    const notificationsRow = new Adw.ComboRow({
        title: 'Notifications for this account',
        model: Gtk.StringList.new(NOTIFICATION_OPTIONS),
        selected: notificationOptionIndex(draft.notificationsEnabled),
    });
    group.add(notificationsRow);

    const acceptInvalidCertRow = new Adw.SwitchRow({
        title: 'Accept invalid/self-signed certificate',
        subtitle: 'Only enable this if you trust this specific server and understand ' +
            'this disables certificate validation for this account',
        active: draft.acceptInvalidCert,
    });
    group.add(acceptInvalidCertRow);

    const webmailUrlRow = new Adw.EntryRow({
        title: 'Webmail URL (optional)',
        text: draft.webmailUrl,
        show_apply_button: true,
    });
    webmailUrlRow.set_tooltip_text('Clicking this account in the menu opens this address in your browser');
    const applyWebmailUrl = () => { draft.webmailUrl = webmailUrlRow.text.trim(); };
    webmailUrlRow.connect('apply', applyWebmailUrl);
    group.add(webmailUrlRow);

    saveButton.connect('clicked', () => {
        // Entry rows only update the draft on "apply" (Enter/checkmark); make
        // sure whatever is currently typed is captured even if the user
        // clicked Save without leaving the field first.
        applyLabel();
        applyHost();
        applyUsername();
        applyFolder();
        applyWebmailUrl();

        draft.port = Math.round(portRow.value);
        draft.enabled = enabledRow.active;
        draft.pollIntervalSeconds = customIntervalRow.active ? Math.round(intervalRow.value) : null;
        draft.notificationsEnabled = notificationOptionValue(notificationsRow.selected);
        draft.acceptInvalidCert = acceptInvalidCertRow.active;

        group.title = draft.label || draft.host || 'Account';

        const typedPassword = passwordRow.text;
        if (typedPassword.length === 0) {
            onChanged({ ...draft });
            return;
        }

        saveButton.sensitive = false;
        storePassword(draft.id, draft.label, typedPassword)
            .then(() => {
                passwordRow.text = '';
                onChanged({ ...draft });
            })
            .catch(e => logError(e, 'imap-mail-checker: failed to store password, account metadata not saved'))
            .finally(() => { saveButton.sensitive = true; });
    });

    return group;
}
