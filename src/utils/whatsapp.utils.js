/**
 * Normalise un identifiant (numéro ou JID) vers un JID WhatsApp complet.
 * @param {string} id - Numéro de téléphone ou JID existant
 * @param {'private'|'group'|'newsletter'} [hint] - Type forcé si connu
 */
export function normalizeJid(id, hint) {
    if (!id || typeof id !== 'string') throw new Error('Invalid JID: must be a non-empty string')

    // Block prototype pollution keywords
    const dangerous = ['__proto__', 'constructor', 'prototype', 'toString', 'valueOf']
    if (dangerous.includes(id.toLowerCase())) throw new Error('Invalid JID: reserved keyword')

    if (id.includes('@')) return id

    if (hint === 'group') return `${id}@g.us`
    if (hint === 'newsletter') return `${id}@newsletter`

    const isGroup = id.includes('-') || id.length > 15
    return isGroup ? `${id}@g.us` : `${id}@s.whatsapp.net`
}

/**
 * Construit le payload Baileys pour un message media ou texte.
 * Retourne null si mediaType est invalide.
 * @param {{ message?: string, mediaUrl?: string, mediaType?: string, fileName?: string, caption?: string }} opts
 */
export function buildMediaPayload({ message, mediaUrl, mediaType, fileName, caption }) {
    if (!mediaUrl) {
        return { text: message || '' }
    }

    const content = { url: mediaUrl }
    switch (mediaType) {
        case 'image':    return { image: content, caption: caption || message || '' }
        case 'video':    return { video: content, caption: caption || message || '' }
        case 'audio':    return { audio: content, ptt: false }
        case 'document': return { document: content, fileName: fileName || 'file', caption: caption || message || '' }
        // WebP 512x512; a sticker carries no caption, send the text separately.
        case 'sticker':  return { sticker: content }
        default:         return null
    }
}

/**
 * Channel-only interactive content.
 * - poll: followers vote (single choice by default); with `correctAnswer`
 *   it becomes a quiz, a format WhatsApp only offers in channels.
 * - question: a text followers can answer with "Répondre"; answers reach the
 *   admins privately. Baileys has no helper for it, so it goes out as a raw
 *   questionMessage.
 */
export function buildChannelInteractivePayload({ poll, question, message }) {
    if (poll) {
        return {
            poll: {
                name: poll.name,
                values: poll.options,
                selectableCount: poll.selectableCount ?? 1,
                ...(poll.correctAnswer ? { pollType: 1, correctAnswer: poll.correctAnswer } : {})
            }
        }
    }
    if (question) {
        // The "Répondre" button needs the isQuestion flag on the message itself,
        // the questionMessage wrapper alone shows a plain text post.
        return {
            raw: true,
            questionMessage: {
                message: { extendedTextMessage: { text: message, contextInfo: { isQuestion: true } } }
            }
        }
    }
    return null
}

/**
 * Numbers shown as online. Offline, Baileys only sends "inactive" receipts: senders see a single tick
 * as if the phone were off. Online, they get the usual double tick, but that number's phone stops
 * ringing for new messages, so this is only for bot numbers: Mougni's official number.
 */
export const ONLINE_NUMBERS = new Set(['22941438809'])

/** `sock.user.id` looks like 22941438809:12@s.whatsapp.net. */
export const isOnlineNumber = (userId) => ONLINE_NUMBERS.has(String(userId || '').split('@')[0].split(':')[0])
