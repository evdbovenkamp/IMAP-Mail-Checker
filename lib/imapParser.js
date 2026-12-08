// Pure string parsing for the small IMAP4rev1 subset this extension speaks
// (greeting, tagged LOGIN/STATUS/LOGOUT completions, untagged STATUS data).
// No imports.gi / gi:// dependency here on purpose, so this module can be
// exercised headlessly with `gjs -m lib/imapParser.js` against fixtures,
// independent of sockets, TLS or the shell.

const TAGGED_COMPLETION_RE = /^(\S+)\s+(OK|NO|BAD)\b(?:\s+(.*))?$/i;

/**
 * @param {string} line a single CRLF-stripped response line
 * @returns {{tag: string, status: 'OK'|'NO'|'BAD', text: string}|null}
 *   null when the line is not a tagged completion (untagged '*' or
 *   continuation '+' lines return null here).
 */
export function parseTaggedCompletion(line) {
    if (line.startsWith('*') || line.startsWith('+'))
        return null;

    const match = TAGGED_COMPLETION_RE.exec(line);
    if (!match)
        return null;

    return { tag: match[1], status: match[2].toUpperCase(), text: match[3] ?? '' };
}

/**
 * Unquotes an IMAP quoted-string ("...") or returns an atom unchanged.
 * @param {string} token
 * @returns {string}
 */
export function unquoteAstring(token) {
    if (token.length >= 2 && token.startsWith('"') && token.endsWith('"')) {
        const inner = token.slice(1, -1);
        return inner.replace(/\\(["\\])/g, '$1');
    }
    return token;
}

/**
 * Scans one astring token (quoted-string or atom) starting at `pos`.
 * @param {string} str
 * @param {number} pos
 * @returns {{token: string, next: number}}
 */
function scanAstring(str, pos) {
    if (str[pos] === '"') {
        let i = pos + 1;
        let out = '"';
        while (i < str.length) {
            const ch = str[i];
            if (ch === '\\' && i + 1 < str.length) {
                out += ch + str[i + 1];
                i += 2;
                continue;
            }
            out += ch;
            i += 1;
            if (ch === '"')
                break;
        }
        if (!out.endsWith('"') || out.length < 2)
            throw new Error(`unterminated quoted string in: ${str}`);
        return { token: out, next: i };
    }

    if (str[pos] === '{')
        throw new Error(`unresolved IMAP literal in: ${str}`);

    let i = pos;
    while (i < str.length && str[i] !== ' ')
        i += 1;
    return { token: str.slice(pos, i), next: i };
}

/**
 * Parses an untagged `* STATUS <mailbox> (<attr> <value> ...)` response.
 * Literal mailbox names ({n}\r\n...) must already have been resolved into
 * an equivalent quoted-string token by the caller before this is invoked,
 * since resolving a literal requires reading raw bytes off the socket.
 * @param {string} line
 * @returns {{mailbox: string, attrs: Record<string, number>}}
 */
export function parseStatusLine(line) {
    const prefixMatch = /^\*\s+STATUS\s+/i.exec(line);
    if (!prefixMatch)
        throw new Error(`not a STATUS response: ${line}`);

    let pos = prefixMatch[0].length;
    const { token: mailboxToken, next } = scanAstring(line, pos);
    const mailbox = unquoteAstring(mailboxToken);
    pos = next;

    while (pos < line.length && line[pos] === ' ')
        pos += 1;

    if (line[pos] !== '(')
        throw new Error(`expected '(' after mailbox name in: ${line}`);
    const closeIdx = line.lastIndexOf(')');
    if (closeIdx === -1 || closeIdx < pos)
        throw new Error(`unterminated attribute list in: ${line}`);

    const inner = line.slice(pos + 1, closeIdx).trim();
    const parts = inner.length === 0 ? [] : inner.split(/\s+/);
    if (parts.length % 2 !== 0)
        throw new Error(`odd number of attribute tokens in: ${line}`);

    const attrs = {};
    for (let i = 0; i < parts.length; i += 2) {
        const name = parts[i].toUpperCase();
        const value = Number(parts[i + 1]);
        if (!Number.isInteger(value) || value < 0)
            throw new Error(`non-numeric value for ${name} in: ${line}`);
        attrs[name] = value;
    }

    return { mailbox, attrs };
}

/**
 * Builds a syntactically valid IMAP quoted-string literal for a value the
 * client sends (username, password, folder name) in a command line.
 * @param {string} value
 * @returns {string}
 */
export function quoteAstring(value) {
    if (/[\r\n]/.test(value))
        throw new Error('value may not contain CR or LF');
    return `"${value.replace(/([\\"])/g, '\\$1')}"`;
}
