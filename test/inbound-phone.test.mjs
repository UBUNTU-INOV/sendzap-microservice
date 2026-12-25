import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolvePhone } from '../src/services/inbound-webhook.service.js'

const sock = (pn) => ({ signalRepository: { lidMapping: { getPNForLID: async () => pn } } })

test('a LID sender gets its phone number from the LID mapping', async () => {
    const data = await resolvePhone({ from: '133801569206420@lid', phone: null }, sock('22967030967:12@s.whatsapp.net'))
    assert.equal(data.phone, '22967030967')
})

test('a known phone number or a non-LID sender is left alone', async () => {
    assert.equal((await resolvePhone({ from: '1@lid', phone: '229' }, sock('x@s.whatsapp.net'))).phone, '229')
    assert.equal((await resolvePhone({ from: '22967030967@s.whatsapp.net', phone: null }, sock('x'))).phone, null)
})

test('no mapping or a failing lookup keeps the phone empty', async () => {
    assert.equal((await resolvePhone({ from: '1@lid', phone: null }, sock(null))).phone, null)
    const broken = { signalRepository: { lidMapping: { getPNForLID: async () => { throw new Error('boom') } } } }
    assert.equal((await resolvePhone({ from: '1@lid', phone: null }, broken)).phone, null)
})
