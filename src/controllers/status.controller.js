import * as sessionManager from '../services/session.manager.js'
import logger from '../config/logger.js'

// Baileys/WhatsApp expect backgroundColor as ARGB uint32, not a hex string
function hexToArgb(hex) {
    if (!hex || typeof hex !== 'string') return undefined
    const clean = hex.replace('#', '')
    if (clean.length !== 6) return undefined
    const r = parseInt(clean.slice(0, 2), 16)
    const g = parseInt(clean.slice(2, 4), 16)
    const b = parseInt(clean.slice(4, 6), 16)
    return ((0xFF << 24) | (r << 16) | (g << 8) | b) >>> 0
}

const MAX_STATUS_RECIPIENTS = parseInt(process.env.MAX_STATUS_RECIPIENTS || '1000', 10)

/**
 * Send a status/story update (text, image, video)
 */
export const sendStatus = async (req, res) => {
    try {
        const { sessionId, mediaUrl, mediaType, message, caption, backgroundColor, font, statusJidList: bodyJidList, audience } = req.body
        const session = sessionManager.getSession(sessionId)

        if (!session || session.status !== 'connected') {
            return res.status(400).json({ error: 'Session not found or not connected' })
        }

        let payload = {}

        switch (mediaType) {
            case 'image':
                if (!mediaUrl) return res.status(400).json({ error: 'mediaUrl is required for image status' })
                payload = { image: { url: mediaUrl }, caption: caption || message || '' }
                break

            case 'video':
                if (!mediaUrl) return res.status(400).json({ error: 'mediaUrl is required for video status' })
                payload = { video: { url: mediaUrl }, caption: caption || message || '' }
                break

            case 'audio':
                if (!mediaUrl) return res.status(400).json({ error: 'mediaUrl is required for audio status' })
                payload = { audio: { url: mediaUrl }, ptt: true }
                break

            case 'text':
            default:
                payload = { text: message || caption || '' }
                const argb = hexToArgb(backgroundColor)
                if (argb !== undefined) payload.backgroundColor = argb
                if (font !== undefined && font !== null) payload.font = parseInt(font, 10)
                break
        }

        const rawOwnJid = session.sock.user?.id || ''
        const ownJid = rawOwnJid.replace(/:\d+@/, '@')

        // A story goes only to people who have this number in their address book on the
        // phone side, as WhatsApp's own "My contacts" audience does. It used to go to every jid
        // the session had ever chatted with: a media story pushed to hundreds of strangers
        // looks like spam and is a reason for WhatsApp to restrict the account.
        let statusJidList
        if (Array.isArray(bodyJidList) && bodyJidList.length > 0) {
            statusJidList = bodyJidList.map(j => j.includes('@') ? j : `${j}@s.whatsapp.net`)
        } else {
            statusJidList = Array.from(session.savedContactJids || [])
            if (statusJidList.length === 0) {
                return res.status(400).json({
                    error: 'No saved contacts known for this session yet: pass statusJidList, or retry once the phone has synced its contacts.'
                })
            }
        }
        statusJidList = [...new Set(statusJidList)].filter(j => j !== ownJid)
        if (statusJidList.length > MAX_STATUS_RECIPIENTS) {
            return res.status(400).json({
                error: `Too many status recipients (${statusJidList.length}). Max ${MAX_STATUS_RECIPIENTS}.`
            })
        }
        if (ownJid) statusJidList.unshift(ownJid)

        // audience only marks the story (close friends ring, list name and emoji); statusJidList still decides who gets it.
        const options = audience ? { statusJidList, statusAudience: audience } : { statusJidList }
        const sentMsg = await session.sock.sendMessage('status@broadcast', payload, options)

        res.json({ status: 'sent', messageId: sentMsg.key.id, recipientCount: statusJidList.length })
    } catch (error) {
        logger.error(`Controller Error (sendStatus):`, error)
        res.status(500).json({ error: error.message })
    }
}

/**
 * Delete a status update by message key
 */
export const deleteStatus = async (req, res) => {
    try {
        const { sessionId, messageId } = req.body
        const session = sessionManager.getSession(sessionId)

        if (!session || session.status !== 'connected') {
            return res.status(400).json({ error: 'Session not found or not connected' })
        }

        const key = {
            remoteJid: 'status@broadcast',
            id: messageId,
            fromMe: true
        }

        await session.sock.sendMessage('status@broadcast', { delete: key })

        res.json({ status: 'deleted' })
    } catch (error) {
        logger.error(`Controller Error (deleteStatus):`, error)
        res.status(500).json({ error: error.message })
    }
}
