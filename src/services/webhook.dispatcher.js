import axios from 'axios'
import logger from '../config/logger.js'
import { signBody, wants } from './session-webhook.store.js'

const MAX_ATTEMPTS = 5
const RECHECK_INTERVAL = 3000
const BATCH_SIZE = 20
const FAILED_TTL_MS = 7 * 24 * 60 * 60 * 1000
const GLOBAL_TIMEOUT_MS = 30000
const SESSION_TIMEOUT_MS = 15000

/**
 * Webhook delivery through a SQLite queue (retries survive restarts). Two kinds of targets:
 * - the global WEBHOOK_URL (every session's events, signed with WEBHOOK_SECRET), as before;
 * - a session's own webhook (PUT /session/:id/webhook): only its events, signed with its secret.
 * A row with a session_id goes to that session's webhook, read again at delivery time.
 */
export const createWebhookDispatcher = ({ db, store, globalUrl, globalSecret, post = axios.post, maxQueue = 10000, log = logger }) => {
    db.exec(`
        CREATE TABLE IF NOT EXISTS webhook_queue (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            event TEXT,
            payload TEXT,
            attempts INTEGER DEFAULT 0,
            next_retry_at INTEGER,
            status TEXT DEFAULT 'pending',
            created_at INTEGER
        );
    `)
    if (!db.prepare('PRAGMA table_info(webhook_queue)').all().some(c => c.name === 'session_id')) {
        db.exec('ALTER TABLE webhook_queue ADD COLUMN session_id TEXT')
    }

    const stmts = {
        insert: db.prepare(`INSERT INTO webhook_queue (event, payload, next_retry_at, created_at, session_id) VALUES (?, ?, ?, ?, ?)`),
        pending: db.prepare(`SELECT * FROM webhook_queue WHERE status = 'pending' AND next_retry_at <= ? ORDER BY created_at ASC, id ASC LIMIT ?`),
        queueSize: db.prepare(`SELECT COUNT(*) as count FROM webhook_queue WHERE status = 'pending'`),
        delete: db.prepare(`DELETE FROM webhook_queue WHERE id = ?`),
        markFailed: db.prepare(`UPDATE webhook_queue SET status = 'failed', attempts = ? WHERE id = ?`),
        retry: db.prepare(`UPDATE webhook_queue SET attempts = ?, next_retry_at = ? WHERE id = ?`),
        cleanFailed: db.prepare(`DELETE FROM webhook_queue WHERE status = 'failed' AND created_at < ?`),
    }

    let running = false
    let again = false
    let timer = null
    let started = false

    const schedule = (ms) => {
        clearTimeout(timer)
        timer = setTimeout(run, ms)
        timer.unref?.()
    }

    // A new event is sent right away rather than at the next check (login codes are waited for).
    const kick = () => {
        if (!started) return
        if (running) again = true
        else schedule(0)
    }

    const enqueue = (event, payload, sessionId = null) => {
        const { count } = stmts.queueSize.get()
        if (count >= maxQueue) {
            log.warn(`Webhook queue full (${count}/${maxQueue}). Dropping event: ${event}`)
            return false
        }
        try {
            stmts.insert.run(event, JSON.stringify(payload), Date.now(), Date.now(), sessionId)
            kick()
            return true
        } catch (error) {
            log.error('Webhook Queue Error:', error)
            return false
        }
    }

    const sessionPayload = (sessionId, event, data) => ({ event, timestamp: new Date().toISOString(), sessionId, data })

    /** Every event: to the global webhook, and to the session's own webhook if it takes it. */
    const triggerWebhook = (event, data) => {
        if (globalUrl) enqueue(event, { event, timestamp: new Date().toISOString(), data })

        const sessionId = data?.sessionId
        if (sessionId && wants(store.get(sessionId), event)) {
            enqueue(event, sessionPayload(sessionId, event, data), sessionId)
        }
    }

    /** An event meant only for the session's own webhook (message.inbound), `text` for its match filter. */
    const triggerSessionEvent = (sessionId, event, data, text = null) => {
        if (!wants(store.get(sessionId), event, text)) return false
        return enqueue(event, sessionPayload(sessionId, event, data), sessionId)
    }

    // The body is sent as the exact string that was signed.
    const send = (url, body, secret, event, timeout) => post(url, body, {
        timeout,
        headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'SendZap-Microservice',
            'X-Webhook-Event': event,
            'X-Webhook-Signature': secret ? signBody(body, secret) : '',
        },
    })

    const target = (row) => {
        if (!row.session_id) return globalUrl ? { url: globalUrl, secret: globalSecret, timeout: GLOBAL_TIMEOUT_MS } : null
        const hook = store.get(row.session_id)
        return hook && (hook.events.includes('*') || hook.events.includes(row.event))
            ? { url: hook.url, secret: hook.secret, timeout: SESSION_TIMEOUT_MS }
            : null
    }

    const deliver = async (row, now) => {
        const to = target(row)
        if (!to) {
            // Webhook removed or event no longer wanted since it was queued.
            stmts.delete.run(row.id)
            return
        }

        try {
            await send(to.url, row.payload, to.secret, row.event, to.timeout)
            stmts.delete.run(row.id)
            log.info(`Webhook: Sent ${row.event} (ID: ${row.id}${row.session_id ? `, session ${row.session_id}` : ''})`)
        } catch (error) {
            const attempts = row.attempts + 1
            if (attempts >= MAX_ATTEMPTS) {
                stmts.markFailed.run(attempts, row.id)
                log.error(`Webhook: Failed ${row.event} after ${MAX_ATTEMPTS} attempts${row.session_id ? ` (session ${row.session_id})` : ''}.`)
            } else {
                const delay = Math.pow(attempts, 2) * 60 * 1000
                stmts.retry.run(attempts, now + delay, row.id)
                log.warn(`Webhook: Retry ${attempts}/${MAX_ATTEMPTS} for ${row.event} in ${delay / 1000}s. Error: ${error.message}`)
            }
        }
    }

    /** One pass over the due rows. In parallel, so one slow webhook does not hold up the others. */
    const processBatch = async () => {
        const now = Date.now()
        await Promise.allSettled(stmts.pending.all(now, BATCH_SIZE).map(row => deliver(row, now)))
        stmts.cleanFailed.run(now - FAILED_TTL_MS)
    }

    async function run() {
        if (running) {
            again = true
            return
        }
        running = true
        try {
            await processBatch()
        } catch (error) {
            log.error('Webhook Worker Error:', error)
        } finally {
            running = false
            schedule(again ? 0 : RECHECK_INTERVAL)
            again = false
        }
    }

    const start = () => {
        started = true
        schedule(0)
    }

    /** Sends a test event to the session's webhook now, without the queue: the receiver's answer is returned. */
    const testSessionWebhook = async (sessionId) => {
        const hook = store.get(sessionId)
        if (!hook) return null
        const body = JSON.stringify(sessionPayload(sessionId, 'webhook.test', { message: 'Test from the WhatsApp microservice' }))
        try {
            const res = await send(hook.url, body, hook.secret, 'webhook.test', SESSION_TIMEOUT_MS)
            return { delivered: true, status: res.status }
        } catch (error) {
            return { delivered: false, status: error.response?.status ?? null, error: error.message }
        }
    }

    return { triggerWebhook, triggerSessionEvent, testSessionWebhook, processBatch, start, store }
}
