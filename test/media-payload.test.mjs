import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildMediaPayload } from '../src/utils/whatsapp.utils.js'

test('a sticker goes out as a sticker message, without caption', () => {
    assert.deepEqual(
        buildMediaPayload({ mediaUrl: 'https://exemple.com/hello.webp', mediaType: 'sticker', message: 'ignored' }),
        { sticker: { url: 'https://exemple.com/hello.webp' } },
    )
})

test('text and unknown media types are unchanged', () => {
    assert.deepEqual(buildMediaPayload({ message: 'Bonjour' }), { text: 'Bonjour' })
    assert.equal(buildMediaPayload({ mediaUrl: 'https://exemple.com/x', mediaType: 'gif' }), null)
})

test('only the official number is shown as online', async () => {
    const { isOnlineNumber } = await import('../src/utils/whatsapp.utils.js')
    assert.equal(isOnlineNumber('22941438809:12@s.whatsapp.net'), true)
    assert.equal(isOnlineNumber('22967030967:3@s.whatsapp.net'), false)
    assert.equal(isOnlineNumber(undefined), false)
})
