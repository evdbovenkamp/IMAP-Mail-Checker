import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { parseTaggedCompletion, parseStatusLine, quoteAstring } from './imapParser.js';

Gio._promisify(Gio.SocketClient.prototype, 'connect_to_host_async', 'connect_to_host_finish');
Gio._promisify(Gio.DataInputStream.prototype, 'read_line_async', 'read_line_finish_utf8');
Gio._promisify(Gio.DataInputStream.prototype, 'read_bytes_async', 'read_bytes_finish');
Gio._promisify(Gio.OutputStream.prototype, 'write_bytes_async', 'write_bytes_finish');
Gio._promisify(Gio.TlsConnection.prototype, 'close_async', 'close_finish');

export class ImapError extends Error {}
export class ImapConnectionError extends ImapError {}
export class ImapTlsError extends ImapError {}
export class ImapAuthError extends ImapError {}
export class ImapProtocolError extends ImapError {}
export class ImapTimeoutError extends ImapError {}

const POLL_DEADLINE_SECONDS = 20;
const CONNECT_TIMEOUT_SECONDS = 10;

// Gio._promisify binds handshake_async to the wrong introspected method
// (GDtlsConnection's handshake_async), so it is wrapped by hand here.
function tlsHandshake(tlsConnection, cancellable) {
    return new Promise((resolve, reject) => {
        tlsConnection.handshake_async(GLib.PRIORITY_DEFAULT, cancellable, (source, result) => {
            try {
                resolve(source.handshake_finish(result));
            } catch (e) {
                reject(e);
            }
        });
    });
}

function isCancelled(cancellable) {
    return cancellable !== null && cancellable.is_cancelled();
}

function describeGError(e) {
    return e && typeof e.message === 'string' ? e.message : String(e);
}

async function readExactBytes(din, count, cancellable) {
    const chunks = [];
    let remaining = count;
    while (remaining > 0) {
        const bytes = await din.read_bytes_async(remaining, GLib.PRIORITY_DEFAULT, cancellable);
        const data = bytes.get_data();
        if (!data || data.length === 0)
            throw new ImapConnectionError('connection closed while reading a literal');
        chunks.push(data);
        remaining -= data.length;
    }
    if (chunks.length === 1)
        return chunks[0];
    const total = new Uint8Array(count);
    let offset = 0;
    for (const chunk of chunks) {
        total.set(chunk, offset);
        offset += chunk.length;
    }
    return total;
}

// Resolves IMAP literals ({n}\r\n<n raw bytes>) into an equivalent quoted
// string inline, so the rest of this module and imapParser.js only ever
// deal with plain, complete response lines.
async function readLogicalLine(din, cancellable) {
    let remaining = await readRawLine(din, cancellable);
    let result = '';
    for (;;) {
        const literalMatch = /\{(\d+)\}$/.exec(remaining);
        if (!literalMatch) {
            result += remaining;
            return result;
        }
        result += remaining.slice(0, literalMatch.index);
        const octetCount = Number(literalMatch[1]);
        const literalBytes = await readExactBytes(din, octetCount, cancellable);
        result += quoteAstring(new TextDecoder().decode(literalBytes));
        remaining = await readRawLine(din, cancellable);
    }
}

async function readRawLine(din, cancellable) {
    const [line] = await din.read_line_async(GLib.PRIORITY_DEFAULT, cancellable);
    if (line === null)
        throw new ImapConnectionError('connection closed by server');
    return line;
}

async function writeLine(outputStream, text, cancellable) {
    const data = new TextEncoder().encode(`${text}\r\n`);
    let offset = 0;
    while (offset < data.length) {
        const bytesWritten = await outputStream.write_bytes_async(
            GLib.Bytes.new(data.subarray(offset)), GLib.PRIORITY_DEFAULT, cancellable);
        if (!bytesWritten)
            throw new ImapConnectionError('failed to write to connection');
        offset += bytesWritten;
    }
}

async function readUntilTagged(din, tag, cancellable, { onUntagged = null, treatByeAsError = true } = {}) {
    for (;;) {
        const line = await readLogicalLine(din, cancellable);
        const completion = parseTaggedCompletion(line);
        if (completion && completion.tag === tag)
            return completion;
        if (onUntagged)
            onUntagged(line);
        if (treatByeAsError && /^\*\s+BYE\b/i.test(line))
            throw new ImapConnectionError(`server closed the connection: ${line}`);
    }
}

/**
 * Connects, logs in, runs STATUS on one folder, logs out, and reports the
 * result. Opens and closes a fresh connection every call by design - this
 * extension polls rather than holding IMAP IDLE connections open.
 *
 * @param {{host: string, port: number, username: string, folder: string,
 *          acceptInvalidCert: boolean}} account
 * @param {string} password
 * @param {Gio.Cancellable|null} cancellable
 * @returns {Promise<{unseen: number, uidNext: number|null, uidValidity: number|null}>}
 */
export async function pollAccount(account, password, cancellable = null) {
    const ownCancellable = cancellable ?? new Gio.Cancellable();
    const deadlineSourceId = GLib.timeout_add_seconds(
        GLib.PRIORITY_DEFAULT, POLL_DEADLINE_SECONDS, () => {
            ownCancellable.cancel();
            return GLib.SOURCE_REMOVE;
        });

    let tlsConnection = null;
    try {
        const client = new Gio.SocketClient();
        client.set_tls(false);
        client.set_timeout(CONNECT_TIMEOUT_SECONDS);

        let socketConnection;
        try {
            socketConnection = await client.connect_to_host_async(account.host, account.port, ownCancellable);
        } catch (e) {
            throw new ImapConnectionError(describeGError(e));
        }

        tlsConnection = Gio.TlsClientConnection.new(
            socketConnection, Gio.NetworkAddress.new(account.host, account.port));
        if (account.acceptInvalidCert)
            tlsConnection.connect('accept-certificate', () => true);

        try {
            await tlsHandshake(tlsConnection, ownCancellable);
        } catch (e) {
            throw new ImapTlsError(describeGError(e));
        }

        const din = new Gio.DataInputStream({ base_stream: tlsConnection.get_input_stream() });
        din.set_newline_type(Gio.DataStreamNewlineType.CR_LF);
        const output = tlsConnection.get_output_stream();

        const greeting = await readLogicalLine(din, ownCancellable);
        if (!/^\*\s+(OK|PREAUTH)\b/i.test(greeting))
            throw new ImapProtocolError(`unexpected greeting: ${greeting}`);

        await writeLine(
            output,
            `A1 LOGIN ${quoteAstring(account.username)} ${quoteAstring(password)}`,
            ownCancellable);
        const loginResult = await readUntilTagged(din, 'A1', ownCancellable);
        if (loginResult.status !== 'OK')
            throw new ImapAuthError(loginResult.text || 'login rejected');

        await writeLine(
            output,
            `A2 STATUS ${quoteAstring(account.folder)} (UNSEEN UIDNEXT UIDVALIDITY)`,
            ownCancellable);
        let statusResult = null;
        const statusCompletion = await readUntilTagged(din, 'A2', ownCancellable, {
            onUntagged(line) {
                if (/^\*\s+STATUS\b/i.test(line))
                    statusResult = parseStatusLine(line);
            },
        });
        if (statusCompletion.status !== 'OK')
            throw new ImapProtocolError(statusCompletion.text || 'STATUS command failed');
        if (statusResult === null)
            throw new ImapProtocolError('server did not return a STATUS result');

        await writeLine(output, 'A3 LOGOUT', ownCancellable);
        // The server's own "* BYE ..." in response to our LOGOUT is the
        // normal, expected way a session ends, not a connection failure.
        await readUntilTagged(din, 'A3', ownCancellable, { treatByeAsError: false });

        return {
            unseen: statusResult.attrs.UNSEEN ?? 0,
            uidNext: statusResult.attrs.UIDNEXT ?? null,
            uidValidity: statusResult.attrs.UIDVALIDITY ?? null,
        };
    } catch (e) {
        if (isCancelled(ownCancellable))
            throw new ImapTimeoutError('poll timed out');
        // Any raw Gio/GLib error that wasn't already classified above (e.g. a
        // socket timeout or reset while reading/writing protocol lines) is
        // still fundamentally a connection problem from the caller's point of
        // view, so it is never left as an untyped error reaching poller.js.
        throw e instanceof ImapError ? e : new ImapConnectionError(describeGError(e));
    } finally {
        GLib.source_remove(deadlineSourceId);
        if (tlsConnection !== null) {
            try {
                await tlsConnection.close_async(GLib.PRIORITY_DEFAULT, null);
            } catch {
                // connection already broken - nothing left to close cleanly
            }
        }
    }
}
