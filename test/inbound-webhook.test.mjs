import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inboundConfig, inboundPayload, signBody } from '../src/services/inbound-webhook.service.js'

const cfg = inboundConfig({ INBOUND_WEBHOOK_URL: 'https://backend.test/in', INBOUND_WEBHOOK_SESSIONS: 'mougni, other', API_KEY: 'k' })
const msg = (key, extra = {}) => ({ key: { id: 'M1', fromMe: false, ...key }, pushName: 'Awa', messageTimestamp: 1767000000, ...extra })

test('a login code received by a listed session is sent with the phone number', () => {
    const payload = inboundPayload('mougni', msg({ remoteJid: '22967030967@s.whatsapp.net' }), 'Connexion à Mougni\nCode : W-AB12CD', cfg)
    assert.deepEqual(payload, {
        event: 'message.inbound', sessionId: 'mougni', messageId: 'M1', from: '22967030967@s.whatsapp.net',
        phone: '22967030967', pushName: 'Awa', text: 'Connexion à Mougni\nCode : W-AB12CD', timestamp: 1767000000,
    })
})

test('a LID sender takes its phone number from remoteJidAlt', () => {
    const payload = inboundPayload('mougni', msg({ remoteJid: '251161298923701@lid', remoteJidAlt: '22967030967@s.whatsapp.net' }), 'W-AB12CD', cfg)
    assert.equal(payload.phone, '22967030967')
    assert.equal(payload.from, '251161298923701@lid')
})

test('other messages, sessions, groups and own messages stay in the microservice', () => {
    const jid = { remoteJid: '22967030967@s.whatsapp.net' }
    assert.equal(inboundPayload('mougni', msg(jid), 'Bonjour, une question', cfg), null)
    assert.equal(inboundPayload('organizer-1', msg(jid), 'W-AB12CD', cfg), null)
    assert.equal(inboundPayload('mougni', msg({ remoteJid: '123-456@g.us' }), 'W-AB12CD', cfg), null)
    assert.equal(inboundPayload('mougni', msg({ remoteJid: '1@newsletter' }), 'W-AB12CD', cfg), null)
    assert.equal(inboundPayload('mougni', msg({ ...jid, fromMe: true }), 'W-AB12CD', cfg), null)
    assert.equal(inboundPayload('mougni', msg(jid), 'W-AB12CD', inboundConfig({ INBOUND_WEBHOOK_SESSIONS: 'mougni' })), null)
})

test('INBOUND_WEBHOOK_MATCH widens what is sent', () => {
    const all = inboundConfig({ INBOUND_WEBHOOK_URL: 'https://b.test', INBOUND_WEBHOOK_SESSIONS: 'mougni', INBOUND_WEBHOOK_MATCH: '.' })
    assert.equal(inboundPayload('mougni', msg({ remoteJid: '22967030967@s.whatsapp.net' }), 'Bonjour', all).text, 'Bonjour')
})

test('the signature is an HMAC-SHA256 of the raw body keyed by API_KEY', () => {
    assert.equal(signBody('{"a":1}', 'k'), 'c3a92ff9e274cdcce27a58c15a78ec6dcbbdbd0038a87e7a11baef2028fd8bff')
    assert.notEqual(signBody('{"a":1}', 'k'), signBody('{"a":2}', 'k'))
})
