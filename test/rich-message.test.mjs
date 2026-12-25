import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
    applyMessageOptions, messageKey, buildEvent, buildLocation, buildPoll, buildAlbum,
    buildGroupInvite, buildChatTheme, groupSetting
} from '../src/utils/rich-message.js'

test('an event takes ISO dates and a plain location', () => {
    const { event } = buildEvent({
        name: 'Lancement', startDate: '2026-12-31T18:00:00Z', endDate: '2026-12-31T21:00:00Z',
        location: { latitude: 6.37, longitude: 2.39, name: 'Cotonou' }, call: 'video'
    })
    assert.ok(event.startDate instanceof Date)
    assert.equal(event.startDate.toISOString(), '2026-12-31T18:00:00.000Z')
    assert.deepEqual(event.location, { degreesLatitude: 6.37, degreesLongitude: 2.39, name: 'Cotonou' })
    assert.equal(event.call, 'video')
    assert.equal(event.isCancelled, false)
})

test('a live location is a different message', () => {
    assert.ok(buildLocation({ latitude: 1, longitude: 2, live: true }).liveLocation)
    assert.deepEqual(buildLocation({ latitude: 1, longitude: 2 }), { location: { degreesLatitude: 1, degreesLongitude: 2 } })
})

test('a poll is single choice by default', () => {
    assert.deepEqual(buildPoll({ name: 'Q', options: ['A', 'B'] }).poll, { name: 'Q', values: ['A', 'B'], selectableCount: 1, toAnnouncementGroup: false })
})

test('album items keep their order and type', () => {
    assert.deepEqual(buildAlbum([{ type: 'image', url: 'https://a/1.jpg', caption: 'un' }, { type: 'video', url: 'https://a/2.mp4' }]).album, [
        { image: { url: 'https://a/1.jpg' }, caption: 'un' },
        { video: { url: 'https://a/2.mp4' } }
    ])
})

test('flags and mentions are added, unknown fields are not', () => {
    const out = applyMessageOptions({ text: 'x' }, { viewOnce: true, spoiler: false, mentions: ['22900000000'], to: '229' })
    assert.deepEqual(out, { text: 'x', viewOnce: true, mentions: ['22900000000@s.whatsapp.net'] })
})

test('a message key defaults to our own message', () => {
    assert.deepEqual(messageKey({ chatId: '120363000000000000@g.us', messageId: 'ABC' }), { remoteJid: '120363000000000000@g.us', id: 'ABC', fromMe: true })
    assert.equal(messageKey({ chatId: 'g@g.us', messageId: 'A', fromMe: false, participant: '22900000000' }).participant, '22900000000@s.whatsapp.net')
})

test('group invite, chat theme and the group setting spelling', () => {
    const { groupInvite } = buildGroupInvite({ groupId: '120363000000000000', inviteCode: 'CODE', subject: 'Groupe' })
    assert.equal(groupInvite.jid, '120363000000000000@g.us')
    assert.ok(groupInvite.inviteExpiration > Date.now())
    assert.deepEqual(buildChatTheme({ remove: true }), { chatTheme: false })
    assert.deepEqual(buildChatTheme({ wallpaper: { imageUrl: 'https://a/w.jpg' } }).chatTheme.wallpaper, { type: 'custom', image: { url: 'https://a/w.jpg' } })
    assert.equal(groupSetting('not-announcement'), 'not_announcement')
})

test('a profile update needs at least one field', async () => {
    const { validateOwnProfile } = await import('../src/middleware/feature.validation.js')
    const run = (body) => {
        let status = 200
        validateOwnProfile({ body }, { status(code) { status = code; return { json() {} } } }, () => {})
        return status
    }
    assert.equal(run({ sessionId: 'mysession' }), 400)
    assert.equal(run({ sessionId: 'mysession', about: '' }), 200)
    assert.equal(run({ sessionId: 'mysession', name: 'Mougni' }), 200)
})
