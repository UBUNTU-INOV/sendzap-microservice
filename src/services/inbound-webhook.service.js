import { triggerSessionEvent } from './webhook.service.js'
import { inboundData } from './session-webhook.store.js'

/** Sent only if the session's webhook takes `message.inbound` and the text passes its `match` filter. */
export const forwardInbound = (sessionId, msg, text) => {
    const data = inboundData(msg, text)
    if (data) triggerSessionEvent(sessionId, 'message.inbound', data, text)
}
