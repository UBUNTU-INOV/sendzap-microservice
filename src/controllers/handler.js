import * as sessionManager from '../services/session.manager.js'
import logger from '../config/logger.js'

/**
 * Wraps a route: finds the connected session (sessionId from the body or the URL),
 * runs the action and answers its result, or { status: 'success' } when it returns nothing.
 * Errors WhatsApp flags as a client mistake (Boom 4xx) keep their status.
 */
export const handle = (name, action) => async (req, res) => {
    try {
        const sessionId = req.body?.sessionId ?? req.params?.sessionId
        const session = sessionManager.getSession(sessionId)
        if (!session || session.status !== 'connected') {
            return res.status(400).json({ error: 'Session not found or not connected' })
        }
        const result = await action(session.sock, req, session)
        res.json(result ?? { status: 'success' })
    } catch (error) {
        logger.error(`Controller Error (${name}):`, error)
        const code = error?.output?.statusCode
        res.status(code >= 400 && code < 500 ? code : 500).json({ error: error.message })
    }
}
