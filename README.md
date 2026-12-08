# IMAP Mail Checker

A fast, lightweight GNOME Shell extension that checks multiple IMAP mailboxes
for unread mail and shows the totals in the top bar.

## Features

- Multiple IMAP accounts, each with its own host, port, folder and poll interval.
- Only secure connections: IMAPS (TLS) from the first byte. Plaintext IMAP
  (port 143) is not supported.
- Shows unread counts only - no message previews, no IMAP IDLE, just a small,
  periodic `STATUS` check per account.
- Optional desktop notifications when new mail arrives, on a global or
  per-account basis.
- Optional short "ping" sound on new mail (the system's own
  `message-new-email` sound-theme event), independent of notifications.
- Per-account option to accept an invalid/self-signed TLS certificate, for
  self-hosted mail servers - off by default.
- Optional per-account webmail URL: clicking that account in the menu opens
  it in your browser.
- Passwords are stored in the system keyring (libsecret/Secret Service), never
  in plain settings.
- No build step, no bundler, no subprocess: plain GJS/GLib/Gio modules only.
- Targets GNOME Shell 45 through 50.

## Known limitation

Login uses a plain username/password `LOGIN` command. Providers that require
OAuth2 for IMAP (Gmail, Outlook.com/Microsoft 365) will not accept your normal
account password - use an app-specific password for those accounts instead.

## Installing from source

```sh
git clone https://github.com/evdbovenkamp/IMAP-Mail-Checker.git
ln -s "$(pwd)/IMAP-Mail-Checker" \
    ~/.local/share/gnome-shell/extensions/imap-mail-checker@evdbovenkamp.github.io
glib-compile-schemas ~/.local/share/gnome-shell/extensions/imap-mail-checker@evdbovenkamp.github.io/schemas
```

Then log out and back in, and enable "IMAP Mail Checker" in the Extensions app.

## Dependencies

Everything this extension uses - GJS, GLib, Gio, GTK4, libadwaita - ships with
a standard GNOME desktop. The one package that is occasionally missing on a
minimal install is the `Secret-1` GObject-introspection typelib (libsecret),
used for storing passwords in the system keyring. It is already present on
most GNOME desktops (it backs GNOME Online Accounts and most browsers), but if
preferences fail to open, install your distribution's `libsecret` /
`gir1.2-secret` package.

## License

GPL-2.0-or-later. See [LICENSE](LICENSE).
