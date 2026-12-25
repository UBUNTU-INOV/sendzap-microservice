import { handle } from './handler.js'
import { normalizeJid } from '../utils/whatsapp.utils.js'
import {
    applyMessageOptions, messageKey, buildEvent, buildLocation, buildPoll, buildPollResult,
    buildAlbum, buildStickerPack, buildGroupInvite, buildChannelInvite, buildChatTheme
} from '../utils/rich-message.js'

const sendTo = (name, build) => handle(name, async (sock, req) => {
    const payload = applyMessageOptions(await build(req.body, sock), req.body)
    const sent = await sock.sendMessage(normalizeJid(req.body.to), payload)
    return { status: 'sent', messageId: sent?.key?.id }
})

export const sendEvent = sendTo('sendEvent', body => buildEvent(body))
export const sendLocation = sendTo('sendLocation', body => buildLocation(body))
export const sendPoll = sendTo('sendPoll', body => buildPoll(body))
export const sendPollResult = sendTo('sendPollResult', body => buildPollResult(body))
export const sendAlbum = sendTo('sendAlbum', body => buildAlbum(body.items))
export const sendStickerPack = sendTo('sendStickerPack', body => buildStickerPack(body))
export const sendChannelInvite = sendTo('sendChannelInvite', body => buildChannelInvite(body))

/** The invite code and group name are read from the group when not given (we must be admin). */
export const sendGroupInvite = sendTo('sendGroupInvite', async (body, sock) => {
    const jid = normalizeJid(body.groupId, 'group')
    const inviteCode = body.inviteCode || await sock.groupInviteCode(jid)
    const subject = body.subject || (await sock.groupMetadata(jid)).subject
    return buildGroupInvite({ ...body, inviteCode, subject })
})

export const setChatTheme = sendTo('setChatTheme', body => buildChatTheme(body))

/** Changes an event already sent (same message id): new details, or isCancelled to cancel it. */
export const editEvent = handle('editEvent', async (sock, req) => {
    const { chatId, messageId } = req.body
    const sent = await sock.sendMessage(normalizeJid(chatId), { ...buildEvent(req.body), edit: messageKey({ chatId, messageId }) })
    return { status: 'sent', messageId: sent?.key?.id }
})

// --- Acting on an existing message ---

export const reactToMessage = handle('reactToMessage', async (sock, req) => {
    const { chatId, emoji } = req.body
    await sock.sendMessage(normalizeJid(chatId), { react: { key: messageKey(req.body), text: emoji || '' } })
})

export const deleteMessage = handle('deleteMessage', async (sock, req) => {
    await sock.sendMessage(normalizeJid(req.body.chatId), { delete: messageKey(req.body) })
})

/** Text messages get a new text, media messages a new caption. */
export const editMessage = handle('editMessage', async (sock, req) => {
    const { chatId, text, caption } = req.body
    const content = caption !== undefined ? { caption } : { text }
    await sock.sendMessage(normalizeJid(chatId), { ...content, edit: messageKey(req.body) })
})

const PIN_SECONDS = { '24h': 86400, '7d': 604800, '30d': 2592000 }

export const pinMessage = handle('pinMessage', async (sock, req) => {
    const { chatId, pin = true, duration = '7d' } = req.body
    await sock.sendMessage(normalizeJid(chatId), { pin: messageKey(req.body), type: pin ? 1 : 2, time: PIN_SECONDS[duration] })
})

/** Only in chats with disappearing messages on. */
export const keepMessage = handle('keepMessage', async (sock, req) => {
    const { chatId, keep = true } = req.body
    await sock.sendMessage(normalizeJid(chatId), { keep: messageKey(req.body), type: keep ? 1 : 2 })
})

export const starMessage = handle('starMessage', async (sock, req) => {
    const { chatId, messageId, fromMe = true, star = true } = req.body
    await sock.star(normalizeJid(chatId), [{ id: messageId, fromMe }], star)
})

export const markRead = handle('markRead', async (sock, req) => {
    const { chatId, messageIds, participant } = req.body
    await sock.readMessages(messageIds.map(messageId => messageKey({ chatId, messageId, fromMe: false, participant })))
})

export const setPresence = handle('setPresence', async (sock, req) => {
    const { presence, to } = req.body
    await sock.sendPresenceUpdate(presence, to ? normalizeJid(to) : undefined)
})
