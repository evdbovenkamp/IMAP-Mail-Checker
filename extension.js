import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';

import { Poller } from './lib/poller.js';

export default class ImapMailCheckerExtension extends Extension {
    enable() {
        this._poller = new Poller(this);
        this._poller.start();
    }

    disable() {
        this._poller.stop();
        this._poller = null;
    }
}
