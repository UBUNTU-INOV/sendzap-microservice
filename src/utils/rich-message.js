import { normalizeJid } from './whatsapp.utils.js'

/**
 * Message contents the fork can build beyond text and media, as Baileys payloads.
 * The API speaks in plain fields (latitude, options, startDate as ISO string…);
 * these functions turn them into what sock.sendMessage expects.
 */

const toJid = (id) => normalizeJid(String(id), 'private')

/** Flags any message can carry, all optional. */
export const MESSAGE_FLAGS = ['viewOnce', 'spoiler', 'ephemeral', 'mentionAll', 'ai', 'groupStatus', 'secureMetaServiceLabel']

export function applyMessageOptions(payload, body = {}) {
    const out = { ...payload }
    for (const flag of MESSAGE_FLAGS) {
        if (body[flag] === true) out[flag] = true
    }
    if (Array.isArray(body.mentions) && body.mentions.length) {
        out.mentions = body.mentions.map(toJid)
    }
    return out
}

/**
 * Key of an existing message. Our own messages need only the chat and the id;
 * someone else's message in a group also needs its author (participant).
 */
export function messageKey({ chatId, messageId, fromMe = true, participant }) {
    const key = { remoteJid: normalizeJid(chatId), id: messageId, fromMe: Boolean(fromMe) }
    if (participant) key.participant = toJid(participant)
    return key
}

const place = (loc) => loc && {
    degreesLatitude: loc.latitude,
    degreesLongitude: loc.longitude,
    ...(loc.name ? { name: loc.name } : {}),
    ...(loc.address ? { address: loc.address } : {})
}

export function buildEvent(e) {
    return {
        event: {
            name: e.name,
            description: e.description,
            startDate: new Date(e.startDate),
            ...(e.endDate ? { endDate: new Date(e.endDate) } : {}),
            ...(e.location ? { location: place(e.location) } : {}),
            ...(e.call ? { call: e.call } : {}),
            extraGuestsAllowed: Boolean(e.extraGuestsAllowed),
            isScheduleCall: Boolean(e.isScheduleCall),
            isCancelled: Boolean(e.isCancelled)
        }
    }
}

export function buildLocation(l) {
    if (l.live) {
        return {
            liveLocation: {
                degreesLatitude: l.latitude,
                degreesLongitude: l.longitude,
                ...(l.accuracy ? { accuracyInMeters: l.accuracy } : {}),
                ...(l.caption ? { caption: l.caption } : {})
            }
        }
    }
    return { location: place(l) }
}

export function buildPoll(p) {
    return {
        poll: {
            name: p.name,
            values: p.options,
            selectableCount: p.selectableCount ?? 1,
            toAnnouncementGroup: false,
            ...(p.endDate ? { endDate: new Date(p.endDate) } : {}),
            ...(p.hideVoters ? { hideVoter: true } : {}),
            ...(p.allowAddOption ? { canAddOption: true } : {})
        }
    }
}

export function buildPollResult(p) {
    return { pollResult: { name: p.name, votes: p.votes.map(v => ({ name: v.name, voteCount: v.count })), pollType: 0 } }
}

export function buildAlbum(items) {
    return {
        album: items.map(i => ({ [i.type]: { url: i.url }, ...(i.caption ? { caption: i.caption } : {}) }))
    }
}

export function buildStickerPack(p) {
    return {
        cover: { url: p.coverUrl },
        stickers: p.stickers.map(url => ({ data: { url } })),
        name: p.name,
        publisher: p.publisher,
        ...(p.description ? { description: p.description } : {})
    }
}

export function buildGroupInvite({ groupId, inviteCode, subject, text, expiresInHours = 72 }) {
    return {
        groupInvite: {
            jid: normalizeJid(groupId, 'group'),
            inviteCode,
            subject,
            text: text || '',
            inviteExpiration: Date.now() + expiresInHours * 3600 * 1000
        }
    }
}

export function buildChannelInvite({ channelId, name, caption }) {
    return { channelInvite: { jid: normalizeJid(channelId, 'newsletter'), name, ...(caption ? { caption } : {}) } }
}

/** A colour scheme, a wallpaper, or false to remove the theme. */
export function buildChatTheme({ remove, colorScheme, wallpaper }) {
    if (remove) return { chatTheme: false }
    const theme = {}
    if (colorScheme) theme.colorScheme = colorScheme
    if (wallpaper) {
        const { imageUrl, ...rest } = wallpaper
        theme.wallpaper = imageUrl ? { ...rest, type: 'custom', image: { url: imageUrl } } : rest
    }
    return { chatTheme: theme }
}

/** WhatsApp spells it with an underscore; the API used to document a dash. */
export const groupSetting = (setting) => setting.replace('-', '_')
