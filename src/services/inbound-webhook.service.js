import axios from 'axios'
import crypto from 'crypto'
import logger from '../config/logger.js'

// Private messages received by chosen sessions (e.g. Mougni's official number), sent to one URL as
// soon as they arrive. Separate from WEBHOOK_URL: only the listed sessions, and by default only
// messages carrying a WhatsApp login code (W-XXXXXX), so other conversations never leave the
// microservice. Signed with an HMAC-SHA256 of the raw body keyed by API_KEY, which the receiving
// backend already knows (X-Inbound-Signature header).
//
//   INBOUND_WEBHOOK_URL       where to POST
//   INBOUND_WEBHOOK_SESSIONS  comma-separated session ids
//   INBOUND_WEBHOOK_MATCH     regex a message text must match (default: a W-XXXXXX login code)

const DEFAULT_MATCH = '\\bW-[A-Z0-9]{6}\\b'
const RETRY_DELAYS_MS = [2000, 10000]

export const inboundConfig = (env = process.env) => ({
    url: env.INBOUND_WEBHOOK_URL || null,
    sessions: new Set((env.INBOUND_WEBHOOK_SESSIONS || '').split(',').map(s => s.trim()).filter(Boolean)),
    match: new RegExp(env.INBOUND_WEBHOOK_MATCH || DEFAULT_MATCH, 'i'),
    secret: env.API_KEY || '',
})

const config = inboundConfig()

if (config.url && config.sessions.size === 0) {
    logger.warn('Inbound webhook: INBOUND_WEBHOOK_URL is set but INBOUND_WEBHOOK_SESSIONS is empty, nothing will be sent.')
}

export const signBody = (body, secret) => crypto.createHmac('sha256', secret).update(body).digest('hex')

/** What is sent for one received message, or null when it must stay in the microservice. */
export const inboundPayload = (sessionId, msg, text, cfg = config) => {
    if (!cfg.url || !cfg.sessions.has(sessionId) || !text || !cfg.match.test(text)) return null

    const jid = msg.key?.remoteJid
    if (!jid || msg.key?.fromMe || jid.endsWith('@g.us') || jid.endsWith('@newsletter') || jid === 'status@broadcast') return null

    // remoteJid can be a LID (…@lid); remoteJidAlt / senderPn then carry the phone number jid
    const phoneJid = [jid, msg.key?.remoteJidAlt, msg.key?.senderPn].find(j => j?.endsWith('@s.whatsapp.net')) || null

    return {
        event: 'message.inbound',
        sessionId,
        messageId: msg.key?.id || null,
        from: jid,
        phone: phoneJid ? phoneJid.split('@')[0].split(':')[0] : null,
        pushName: msg.pushName || null,
        text,
        timestamp: Number(msg.messageTimestamp) || Math.floor(Date.now() / 1000),
    }
}

const post = async (payload, attempt = 0) => {
    const body = JSON.stringify(payload)
    try {
        await axios.post(config.url, body, {
            timeout: 15000,
            headers: {
                'Content-Type': 'application/json',
                'User-Agent': 'SendZap-Microservice',
                'X-Inbound-Signature': signBody(body, config.secret),
            },
        })
        logger.info(`Inbound webhook: sent ${payload.messageId} (session ${payload.sessionId})`)
    } catch (error) {
        if (attempt < RETRY_DELAYS_MS.length) {
            setTimeout(() => post(payload, attempt + 1), RETRY_DELAYS_MS[attempt])
            return
        }
        logger.error(`Inbound webhook: failed for ${payload.messageId} after ${attempt + 1} attempts: ${error.message}`)
    }
}

export const forwardInbound = (sessionId, msg, text) => {
    const payload = inboundPayload(sessionId, msg, text)
    if (payload) post(payload)
}
