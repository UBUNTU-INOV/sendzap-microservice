import crypto from 'crypto'

// Per-session webhooks: each session can send its own events to its own URL, signed with its own
// secret, set through the API (PUT /session/:id/webhook) and kept in SQLite across restarts.
// Independent from the global WEBHOOK_URL, which keeps receiving every session's events.

export const SESSION_EVENTS = [
    'message.inbound',            // private text received, flat payload (phone, text…), optional `match` filter
    'message.upsert',             // private message received, raw Baileys message
    'group.message',
    'newsletter.message',
    'group-participants.update',
    'message.update',
    'message.delivery_failed',
    'session.status',
]

export const signBody = (body, secret) => crypto.createHmac('sha256', secret).update(body).digest('hex')

export const generateSecret = () => crypto.randomBytes(32).toString('hex')

/** Whether this webhook takes this event (and, for message.inbound, this text). */
export const wants = (hook, event, text = null) => {
    if (!hook || !(hook.events.includes('*') || hook.events.includes(event))) return false
    if (event !== 'message.inbound' || !hook.match) return true
    try {
        return new RegExp(hook.match, 'i').test(text || '')
    } catch {
        return false
    }
}

export const createSessionWebhookStore = (db) => {
    db.exec(`
        CREATE TABLE IF NOT EXISTS session_webhooks (
            session_id TEXT PRIMARY KEY,
            url TEXT NOT NULL,
            secret TEXT NOT NULL,
            events TEXT NOT NULL,
            match TEXT,
            updated_at INTEGER
        );
    `)

    const stmts = {
        get: db.prepare('SELECT * FROM session_webhooks WHERE session_id = ?'),
        upsert: db.prepare(`INSERT OR REPLACE INTO session_webhooks (session_id, url, secret, events, match, updated_at) VALUES (?, ?, ?, ?, ?, ?)`),
        remove: db.prepare('DELETE FROM session_webhooks WHERE session_id = ?'),
    }

    // Read on every received message: kept in memory, refreshed on each change.
    const cache = new Map()
    const toHook = (row) => row && {
        sessionId: row.session_id,
        url: row.url,
        secret: row.secret,
        events: JSON.parse(row.events),
        match: row.match || null,
        updatedAt: row.updated_at,
    }

    const get = (sessionId) => {
        if (!cache.has(sessionId)) cache.set(sessionId, toHook(stmts.get.get(sessionId)) || null)
        return cache.get(sessionId)
    }

    /** Saves the webhook. Without a secret, the current one is kept, or a new one is generated (returned once). */
    const set = (sessionId, { url, events, secret, match }) => {
        const current = get(sessionId)
        const generated = !secret && !current ? generateSecret() : null
        const hook = {
            sessionId,
            url,
            secret: secret || current?.secret || generated,
            events: [...new Set(events)],
            match: match || null,
            updatedAt: Date.now(),
        }
        stmts.upsert.run(sessionId, hook.url, hook.secret, JSON.stringify(hook.events), hook.match, hook.updatedAt)
        cache.set(sessionId, hook)
        return { hook, generatedSecret: generated }
    }

    const remove = (sessionId) => {
        cache.set(sessionId, null)
        return stmts.remove.run(sessionId).changes > 0
    }

    return { get, set, remove }
}

/**
 * `message.inbound` event of a session webhook: a private text received, with the sender's phone
 * number already worked out (WhatsApp may only give a LID). Groups, channels, statuses and own
 * messages are never sent. Null when the message is not one of those.
 */
export const inboundData = (msg, text) => {
    const jid = msg?.key?.remoteJid
    if (!text || !jid || msg.key.fromMe || jid.endsWith('@g.us') || jid.endsWith('@newsletter') || jid === 'status@broadcast') return null

    // remoteJid can be a LID (…@lid); remoteJidAlt / senderPn then carry the phone number jid
    const phoneJid = [jid, msg.key.remoteJidAlt, msg.key.senderPn].find(j => j?.endsWith('@s.whatsapp.net')) || null

    return {
        messageId: msg.key.id || null,
        from: jid,
        phone: phoneJid ? phoneJid.split('@')[0].split(':')[0] : null,
        pushName: msg.pushName || null,
        text,
        timestamp: Number(msg.messageTimestamp) || Math.floor(Date.now() / 1000),
    }
}

/** The webhook as shown by the API: never the secret itself. */
export const publicHook = (hook) => hook && {
    sessionId: hook.sessionId,
    url: hook.url,
    events: hook.events,
    match: hook.match,
    updatedAt: new Date(hook.updatedAt).toISOString(),
}
