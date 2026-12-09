import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';

import * as AccountStore from '../lib/accountStore.js';
import { clearPassword } from '../lib/secrets.js';
import { buildAccountGroup } from './accountRow.js';

/**
 * @param {Gio.Settings} settings
 * @returns {Adw.PreferencesPage}
 */
export function buildAccountsPage(settings) {
    const page = new Adw.PreferencesPage({ title: 'Accounts', icon_name: 'mail-unread-symbolic' });
    const groupsByAccountId = new Map();

    const introGroup = new Adw.PreferencesGroup({ title: 'Accounts' });
    const addButton = new Gtk.Button({ label: 'Add account', valign: Gtk.Align.CENTER });
    introGroup.set_header_suffix(addButton);
    page.add(introGroup);

    function persist(accounts) {
        AccountStore.saveAccounts(settings, accounts);
    }

    function addGroupFor(account) {
        const group = buildAccountGroup(settings, account, {
            onChanged(updatedAccount) {
                const accounts = AccountStore.loadAccounts(settings);
                const index = accounts.findIndex(a => a.id === updatedAccount.id);
                if (index !== -1) {
                    accounts[index] = updatedAccount;
                    persist(accounts);
                }
            },
            async onDeleted(accountId) {
                try {
                    await clearPassword(accountId);
                } catch (e) {
                    logError(e, 'imap-mail-checker: failed to clear stored password');
                }
                persist(AccountStore.loadAccounts(settings).filter(a => a.id !== accountId));
                page.remove(group);
                groupsByAccountId.delete(accountId);
            },
        });
        groupsByAccountId.set(account.id, group);
        page.add(group);
    }

    addButton.connect('clicked', () => {
        const accounts = AccountStore.loadAccounts(settings);
        const newAccount = {
            id: AccountStore.createAccountId(),
            label: 'New account',
            host: '',
            port: 993,
            username: '',
            folder: 'INBOX',
            pollIntervalSeconds: null,
            notificationsEnabled: null,
            acceptInvalidCert: false,
            webmailUrl: '',
            enabled: true,
        };
        accounts.push(newAccount);
        persist(accounts);
        addGroupFor(newAccount);
    });

    for (const account of AccountStore.loadAccounts(settings))
        addGroupFor(account);

    return page;
}
