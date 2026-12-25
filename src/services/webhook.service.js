import logger from '../config/logger.js'
import { db } from './sqlite-auth.service.js'
import { createSessionWebhookStore } from './session-webhook.store.js'
import { createWebhookDispatcher } from './webhook.dispatcher.js'

const WEBHOOK_URL = process.env.WEBHOOK_URL
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET

if (WEBHOOK_URL && !WEBHOOK_SECRET) {
    logger.warn('Webhook: WEBHOOK_SECRET is not set. Webhook signatures will be empty. Set WEBHOOK_SECRET in your .env.')
}

export const sessionWebhooks = createSessionWebhookStore(db)

const dispatcher = createWebhookDispatcher({
    db,
    store: sessionWebhooks,
    globalUrl: WEBHOOK_URL,
    globalSecret: WEBHOOK_SECRET,
    maxQueue: parseInt(process.env.MAX_WEBHOOK_QUEUE || '10000', 10),
})

export const { triggerWebhook, triggerSessionEvent, testSessionWebhook } = dispatcher

logger.info(`Webhook Worker: Started.${WEBHOOK_URL ? ` Global target: ${WEBHOOK_URL}` : ' No global target, session webhooks only.'}`)
dispatcher.start()
