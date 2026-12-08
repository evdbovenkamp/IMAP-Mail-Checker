import GObject from 'gi://GObject';
import Gio from 'gi://Gio';
import St from 'gi://St';
import Clutter from 'gi://Clutter';

import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

export const Indicator = GObject.registerClass(
class ImapMailCheckerIndicator extends PanelMenu.Button {
    _init(poller) {
        super._init(0.0, 'IMAP Mail Checker', false);
        this._poller = poller;

        const box = new St.BoxLayout({ style_class: 'panel-status-menu-box' });
        this._icon = new St.Icon({
            icon_name: 'mail-unread-symbolic',
            style_class: 'system-status-icon imap-mail-checker-icon',
        });
        this._countLabel = new St.Label({
            text: '',
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'imap-mail-checker-count-label',
        });
        box.add_child(this._icon);
        box.add_child(this._countLabel);
        this.add_child(box);

        this._accountsSection = new PopupMenu.PopupMenuSection();
        this.menu.addMenuItem(this._accountsSection);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        this._refreshItem = new PopupMenu.PopupMenuItem('Refresh now');
        this._refreshItem.connect('activate', () => this._poller.refreshAll());
        this.menu.addMenuItem(this._refreshItem);

        const prefsItem = new PopupMenu.PopupMenuItem('Preferences');
        prefsItem.connect('activate', () => this._poller.openPreferences());
        this.menu.addMenuItem(prefsItem);

        this.refresh();
    }

    refresh() {
        const states = this._poller.getAccountStates();

        this._accountsSection.removeAll();
        if (states.length === 0) {
            const item = new PopupMenu.PopupMenuItem('No accounts configured', { reactive: false });
            this._accountsSection.addMenuItem(item);
        } else {
            for (const state of states) {
                const text = state.error
                    ? `${state.label}: ${state.error}`
                    : `${state.label}: ${state.unseen} unread`;
                const canOpenWebmail = Boolean(state.webmailUrl);
                const item = new PopupMenu.PopupMenuItem(text, { reactive: canOpenWebmail });
                if (state.error)
                    item.label.add_style_class_name('imap-mail-checker-error-text');
                if (canOpenWebmail) {
                    item.connect('activate', () => this._openWebmail(state.webmailUrl));
                }
                this._accountsSection.addMenuItem(item);
            }
        }

        const totalUnseen = states.reduce((sum, s) => sum + (s.error ? 0 : s.unseen), 0);
        const hasError = states.some(s => Boolean(s.error));
        const showZero = this._poller.getShowZeroCounts();

        this._icon.icon_name = hasError ? 'dialog-warning-symbolic' : 'mail-unread-symbolic';
        this._icon.remove_style_class_name('imap-mail-checker-icon-unread');
        this._icon.remove_style_class_name('imap-mail-checker-icon-error');
        if (hasError)
            this._icon.add_style_class_name('imap-mail-checker-icon-error');
        else if (totalUnseen > 0)
            this._icon.add_style_class_name('imap-mail-checker-icon-unread');

        if (totalUnseen > 0 || showZero)
            this._countLabel.text = `${totalUnseen}`;
        else
            this._countLabel.text = '';
    }

    _openWebmail(url) {
        try {
            Gio.AppInfo.launch_default_for_uri(url, global.create_app_launch_context(0, -1));
        } catch (e) {
            logError(e, 'imap-mail-checker: failed to open webmail URL');
        }
    }
});
