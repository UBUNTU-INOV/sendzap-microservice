import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import Database from 'better-sqlite3'
import { createSessionWebhookStore, inboundData, publicHook, wants } from '../src/services/session-webhook.store.js'
import { createWebhookDispatcher } from '../src/services/webhook.dispatcher.js'

const quiet = { info() {}, warn() {}, error() {} }
const LOGIN_CODE = '\\bW-[A-Z0-9]{6}\\b'

const setup = ({ globalUrl = null, fail = () => false } = {}) => {
    const db = new Database(':memory:')
    const store = createSessionWebhookStore(db)
    const sent = []
    const post = async (url, body, opts) => {
        sent.push({ url, body, headers: opts.headers, payload: JSON.parse(body) })
        if (fail(url)) throw new Error('down')
        return { status: 200 }
    }
    const dispatcher = createWebhookDispatcher({ db, store, globalUrl, globalSecret: 'global-secret', post, log: quiet })
    return { db, store, sent, dispatcher }
}

const msg = (key, extra = {}) => ({ key: { id: 'M1', fromMe: false, ...key }, pushName: 'Awa', messageTimestamp: 1767000000, ...extra })

test('a webhook is saved per session; a secret is generated once and never shown again', () => {
    const { store } = setup()
    const first = store.set('mougni', { url: 'https://a.test/in', events: ['message.inbound'] })
    assert.match(first.generatedSecret, /^[0-9a-f]{64}$/)

    const again = store.set('mougni', { url: 'https://b.test/in', events: ['message.inbound', 'session.status'] })
    assert.equal(again.generatedSecret, null)
    assert.equal(store.get('mougni').secret, first.generatedSecret)
    assert.equal(store.get('mougni').url, 'https://b.test/in')
    assert.equal(publicHook(store.get('mougni')).secret, undefined)

    store.set('mougni', { url: 'https://b.test/in', events: ['*'], secret: 'my-own-secret-123456' })
    assert.equal(store.get('mougni').secret, 'my-own-secret-123456')
    assert.equal(store.get('other'), null)
    assert.equal(store.remove('mougni'), true)
    assert.equal(store.get('mougni'), null)
})

test('events and the match filter decide what a session webhook takes', () => {
    const hook = { events: ['message.inbound', 'session.status'], match: LOGIN_CODE }
    assert.equal(wants(hook, 'session.status'), true)
    assert.equal(wants(hook, 'group.message'), false)
    assert.equal(wants(hook, 'message.inbound', 'Code : w-ab12cd'), true)
    assert.equal(wants(hook, 'message.inbound', 'Bonjour'), false)
    assert.equal(wants({ events: ['message.inbound'], match: null }, 'message.inbound', 'Bonjour'), true)
    assert.equal(wants({ events: ['*'] }, 'group.message'), true)
    assert.equal(wants(null, 'session.status'), false)
})

test('a private text gives the sender phone, from remoteJidAlt for a LID', () => {
    assert.deepEqual(inboundData(msg({ remoteJid: '22967030967@s.whatsapp.net' }), 'W-AB12CD'), {
        messageId: 'M1', from: '22967030967@s.whatsapp.net', phone: '22967030967', pushName: 'Awa', text: 'W-AB12CD', timestamp: 1767000000,
    })
    const lid = inboundData(msg({ remoteJid: '251161298923701@lid', remoteJidAlt: '22967030967@s.whatsapp.net' }), 'W-AB12CD')
    assert.equal(lid.phone, '22967030967')
    assert.equal(lid.from, '251161298923701@lid')
})

test('groups, channels, statuses, own messages and empty texts are never forwarded', () => {
    const jid = { remoteJid: '22967030967@s.whatsapp.net' }
    assert.equal(inboundData(msg({ remoteJid: '123-456@g.us' }), 'W-AB12CD'), null)
    assert.equal(inboundData(msg({ remoteJid: '1@newsletter' }), 'W-AB12CD'), null)
    assert.equal(inboundData(msg({ remoteJid: 'status@broadcast' }), 'W-AB12CD'), null)
    assert.equal(inboundData(msg({ ...jid, fromMe: true }), 'W-AB12CD'), null)
    assert.equal(inboundData(msg(jid), ''), null)
})

test('a session event reaches only that session webhook, signed with its secret', async () => {
    const { store, sent, dispatcher } = setup()
    store.set('mougni', { url: 'https://molink.test/in', events: ['message.inbound'], secret: 'mougni-secret-0123456', match: LOGIN_CODE })
    store.set('afrik', { url: 'https://afrik.test/in', events: ['message.inbound'], secret: 'afrik-secret-01234567' })

    const data = inboundData(msg({ remoteJid: '22967030967@s.whatsapp.net' }), 'Code : W-AB12CD')
    assert.equal(dispatcher.triggerSessionEvent('mougni', 'message.inbound', data, data.text), true)
    assert.equal(dispatcher.triggerSessionEvent('mougni', 'message.inbound', { ...data, text: 'Bonjour' }, 'Bonjour'), false)
    assert.equal(dispatcher.triggerSessionEvent('nobody', 'message.inbound', data, data.text), false)
    await dispatcher.processBatch()

    assert.equal(sent.length, 1)
    const [call] = sent
    assert.equal(call.url, 'https://molink.test/in')
    assert.equal(call.headers['X-Webhook-Event'], 'message.inbound')
    assert.equal(call.headers['X-Webhook-Signature'], crypto.createHmac('sha256', 'mougni-secret-0123456').update(call.body).digest('hex'))
    assert.equal(call.payload.event, 'message.inbound')
    assert.equal(call.payload.sessionId, 'mougni')
    assert.equal(call.payload.data.phone, '22967030967')
})

test('regular events go to the global webhook and to the session webhooks that take them', async () => {
    const { store, sent, dispatcher } = setup({ globalUrl: 'https://global.test/hook' })
    store.set('mougni', { url: 'https://molink.test/in', events: ['session.status'], secret: 'mougni-secret-0123456' })

    dispatcher.triggerWebhook('session.status', { sessionId: 'mougni', status: 'connected' })
    dispatcher.triggerWebhook('group.message', { sessionId: 'mougni', from: '1@g.us' })
    dispatcher.triggerWebhook('session.status', { sessionId: 'other', status: 'connected' })
    await dispatcher.processBatch()

    const urls = sent.map(c => `${c.url} ${c.payload.event} ${c.payload.data.sessionId}`).sort()
    assert.deepEqual(urls, [
        'https://global.test/hook group.message mougni',
        'https://global.test/hook session.status mougni',
        'https://global.test/hook session.status other',
        'https://molink.test/in session.status mougni',
    ])
    const global = sent.find(c => c.url.startsWith('https://global'))
    assert.equal(global.headers['X-Webhook-Signature'], crypto.createHmac('sha256', 'global-secret').update(global.body).digest('hex'))
})

test('a failed delivery is retried later; a removed webhook drops what was queued', async () => {
    let down = true
    const { db, store, sent, dispatcher } = setup({ fail: () => down })
    store.set('mougni', { url: 'https://molink.test/in', events: ['session.status'], secret: 'mougni-secret-0123456' })

    dispatcher.triggerWebhook('session.status', { sessionId: 'mougni', status: 'connected' })
    await dispatcher.processBatch()
    const row = db.prepare('SELECT attempts, next_retry_at FROM webhook_queue').get()
    assert.equal(row.attempts, 1)
    assert.ok(row.next_retry_at > Date.now())

    down = false
    db.prepare('UPDATE webhook_queue SET next_retry_at = 0').run()
    await dispatcher.processBatch()
    assert.equal(sent.length, 2)
    assert.equal(db.prepare('SELECT COUNT(*) n FROM webhook_queue').get().n, 0)

    dispatcher.triggerWebhook('session.status', { sessionId: 'mougni', status: 'reconnecting' })
    store.remove('mougni')
    await dispatcher.processBatch()
    assert.equal(sent.length, 2)
    assert.equal(db.prepare('SELECT COUNT(*) n FROM webhook_queue').get().n, 0)
})

test('the old queue table gets its session_id column', () => {
    const db = new Database(':memory:')
    db.exec(`CREATE TABLE webhook_queue (id INTEGER PRIMARY KEY AUTOINCREMENT, event TEXT, payload TEXT, attempts INTEGER DEFAULT 0, next_retry_at INTEGER, status TEXT DEFAULT 'pending', created_at INTEGER)`)
    db.prepare(`INSERT INTO webhook_queue (event, payload, next_retry_at, created_at) VALUES ('x', '{}', 0, 0)`).run()
    createWebhookDispatcher({ db, store: createSessionWebhookStore(db), globalUrl: null, log: quiet })
    assert.ok(db.prepare('PRAGMA table_info(webhook_queue)').all().some(c => c.name === 'session_id'))
    assert.equal(db.prepare('SELECT COUNT(*) n FROM webhook_queue').get().n, 1)
})
