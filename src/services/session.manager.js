import { createConnection } from './whatsapp.service.js'
import { getStoredSessionIds, deleteStoredSession } from './sqlite-auth.service.js'
import { readdirSync, existsSync } from 'fs'
import logger from '../config/logger.js'

const sessions = new Map()
const sessionLocks = new Map()  // prevents concurrent creation of same session
const SESSIONS_DIR = './sessions'

export async function initSessions() {
    if (!existsSync(SESSIONS_DIR)) return

    const folderSessions = readdirSync(SESSIONS_DIR, { withFileTypes: true })
        .filter(dirent => dirent.isDirectory())
        .map(dirent => dirent.name.trim())

    const dbSessions = getStoredSessionIds()

    const allSessionIds = Array.from(new Set([...folderSessions, ...dbSessions]))

    if (allSessionIds.length === 0) return

    logger.info(`Found ${allSessionIds.length} session(s). Starting in batches to avoid IP rate limits...`)

    // Start sessions in batches of 5 with 3s between batches.
    // Avoids opening 100 WebSocket connections simultaneously which triggers WhatsApp IP bans.
    const BATCH_SIZE = 5
    const BATCH_DELAY_MS = 3000

    for (let i = 0; i < allSessionIds.length; i++) {
        const sessionId = allSessionIds[i]
        const delay = Math.floor(i / BATCH_SIZE) * BATCH_DELAY_MS
        setTimeout(() => {
            createSession(sessionId).catch(err => {
                logger.error(`Failed to auto-start session ${sessionId}:`, err)
            })
        }, delay)
    }

    const totalTime = Math.floor(allSessionIds.length / BATCH_SIZE) * (BATCH_DELAY_MS / 1000)
    logger.info(`All ${allSessionIds.length} sessions will be started over ~${totalTime}s`)
}

// A session that stopped for good (retries exhausted, setup error) stays in the map:
// without this, every later "connect" returned that dead entry and no QR was ever produced.
// 'forbidden' (403 from WhatsApp) is left out on purpose: that account is banned or under
// review, and logging it in again and again (the QR panel polls every 5s) makes it worse.
// Deleting the session (DELETE /session/:id) is the way to link it again.
const DEAD_STATUSES = new Set(['disconnected', 'error'])

export async function createSession(sessionId) {
    const existing = sessions.get(sessionId)
    if (existing && DEAD_STATUSES.has(existing.status) && !sessionLocks.has(sessionId)) {
        logger.info(`Session ${sessionId}: status "${existing.status}", restarting it to get a fresh QR`)
        await closeSession(sessionId)
    } else if (existing) {
        return existing
    }

    // Return in-progress promise if another call is already creating this session
    if (sessionLocks.has(sessionId)) {
        return sessionLocks.get(sessionId)
    }

    const creationPromise = _doCreateSession(sessionId)
    sessionLocks.set(sessionId, creationPromise)
    try {
        return await creationPromise
    } finally {
        sessionLocks.delete(sessionId)
    }
}

async function _doCreateSession(sessionId) {
    if (sessions.has(sessionId)) {
        return sessions.get(sessionId)
    }

    const session = {
        id: sessionId,
        sock: null,
        qr: null,
        status: 'initializing',
        contactJids: new Set(),
        savedContactJids: new Set(),
    }

    sessions.set(sessionId, session)

    const setupSocket = async () => {
        try {
            await createConnection(sessionId, {
                onQR: (qr) => {
                    session.qr = qr
                    session.status = 'qr'
                },
                onStatusChange: (status) => {
                    session.status = status
                    if (status === 'connected') {
                        session.qr = null
                    }
                },
                onSocket: (sock) => {
                    session.sock = sock
                },
                onContacts: (jids) => {
                    for (const jid of jids) session.contactJids.add(jid)
                },
                onSavedContacts: (jids) => {
                    for (const jid of jids) session.savedContactJids.add(jid)
                },
                onLogout: () => {
                    deleteStoredSession(sessionId)
                    sessions.delete(sessionId)
                    logger.info(`Session ${sessionId}: Logged out from phone. Database cleared.`)
                }
            })
        } catch (error) {
            logger.error(`Error setting up session ${sessionId}:`, error)
            session.status = 'error'
        }
    }

    await setupSocket()
    return session
}

export function getSession(sessionId) {
    return sessions.get(sessionId) || null
}

export function getAllSessions() {
    return Array.from(sessions.values()).map(s => ({
        id: s.id,
        status: s.status,
        hasQR: !!s.qr
    }))
}

export function getFirstConnectedSession() {
    return Array.from(sessions.values()).find(s => s.status === 'connected')
}

// Called on server shutdown — closes socket without logging out WhatsApp
// SQLite credentials are preserved so the session reconnects on next start
export async function closeSession(sessionId) {
    const session = sessions.get(sessionId)
    if (session?.sock) {
        try {
            session.sock.ev.removeAllListeners()
            session.sock.end()
        } catch (_) {}
    }
    sessions.delete(sessionId)
}

// Called on explicit user action — logs out from WhatsApp AND wipes SQLite
export async function deleteSession(sessionId) {
    const session = sessions.get(sessionId)
    if (session) {
        if (session.sock) {
            try {
                session.sock.ev.removeAllListeners()
                await session.sock.logout()
                session.sock.end(new Error('Session Deleted'))
            } catch (err) {
                logger.error(`Error logging out session ${sessionId}:`, err)
            }
        }
        deleteStoredSession(sessionId)
        sessions.delete(sessionId)
        logger.info(`Session ${sessionId}: Deleted and database cleared.`)
    }
}

export async function getGroups(sessionId) {
    const session = sessions.get(sessionId)
    if (!session || !session.sock) return []
    try {
        const groups = await session.sock.groupFetchAllParticipating()
        return Object.values(groups)
    } catch (error) {
        logger.error(`Error fetching groups for ${sessionId}:`, error)
        return []
    }
}

export async function getContacts(sessionId) {
    const session = sessions.get(sessionId)
    if (!session) return []
    return Array.from(session.contactJids).map(jid => ({ id: jid }))
}
