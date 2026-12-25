import { triggerSessionEvent } from './webhook.service.js'
import { inboundData } from './session-webhook.store.js'
import logger from '../config/logger.js'

/**
 * A private message often comes from a LID (…@lid) with no phone number attached. The socket's
 * LID→phone mapping then gives the number, without which the backend cannot find the account.
 */
export const resolvePhone = async (data, sock) => {
    if (data.phone || !data.from?.endsWith('@lid')) return data
    try {
        const pn = await sock?.signalRepository?.lidMapping?.getPNForLID?.(data.from)
        if (pn) return { ...data, phone: pn.split('@')[0].split(':')[0] }
    } catch (err) {
        logger.warn(`Inbound: LID lookup failed for ${data.from}: ${err.message}`)
    }
    return data
}

/** Sent only if the session's webhook takes `message.inbound` and the text passes its `match` filter. */
export const forwardInbound = async (sessionId, msg, text, sock) => {
    const raw = inboundData(msg, text)
    if (!raw) return
    const data = await resolvePhone(raw, sock)
    if (!data.phone) logger.warn(`Session ${sessionId}: private message from ${data.from} without a phone number`)
    triggerSessionEvent(sessionId, 'message.inbound', data, text)
}
