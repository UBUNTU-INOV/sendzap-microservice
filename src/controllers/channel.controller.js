import { proto, getBinaryNodeChild, getBinaryNodeChildren, S_WHATSAPP_NET, generateWAMessage, encodeNewsletterMessage, normalizeMessageContent } from '@alindawou/baileys'
import * as sessionManager from '../services/session.manager.js'
import { normalizeJid, buildMediaPayload, buildChannelInteractivePayload } from '../utils/whatsapp.utils.js'
import logger from '../config/logger.js'
import { handle } from './handler.js'

function getConnectedSession(sessionId, res) {
    const session = sessionManager.getSession(sessionId)
    if (!session || session.status !== 'connected') {
        res.status(400).json({ error: 'Session not found or not connected' })
        return null
    }
    return session
}

export const listChannels = async (req, res) => {
    try {
        const { sessionId } = req.params
        const session = getConnectedSession(sessionId, res)
        if (!session) return

        const raw = await session.sock.newsletterSubscribed()
        const channels = (raw ?? []).map(nl => {
            const meta = nl.thread_metadata ?? nl
            return {
                id: nl.id,
                name: meta.name?.text ?? meta.name ?? null,
                description: meta.description?.text ?? meta.description ?? null,
                invite: meta.invite ?? null,
                verified: meta.verification === 'VERIFIED',
                role: nl.viewer_metadata?.role ?? null,
                subscribers: meta.subscribers_count != null ? parseInt(meta.subscribers_count) : null,
                admins,
            }
        })

        res.json({ status: 'success', count: channels.length, channels })
    } catch (error) {
        logger.error('Controller Error (listChannels):', error)
        res.status(500).json({ error: error.message })
    }
}

export const createChannel = async (req, res) => {
    try {
        const { sessionId, name, description } = req.body
        const session = getConnectedSession(sessionId, res)
        if (!session) return

        const channel = await session.sock.newsletterCreate(name, description || '')

        res.json({
            status: 'success',
            channel: { id: channel.id, name: channel.name, description: channel.description, invite: channel.invite }
        })
    } catch (error) {
        logger.error('Controller Error (createChannel):', error)
        res.status(500).json({ error: error.message })
    }
}

export const sendChannelMessage = async (req, res) => {
    try {
        const { sessionId, channelId, message, mediaUrl, mediaType, caption, fileName, poll, question } = req.body
        const session = getConnectedSession(sessionId, res)
        if (!session) return

        const payload = buildChannelInteractivePayload({ poll, question, message })
            ?? buildMediaPayload({ message, mediaUrl, mediaType, caption, fileName })
        if (!payload) {
            return res.status(400).json({ error: 'Invalid mediaType. Use image, video, audio, or document.' })
        }

        const jid = normalizeJid(channelId, 'newsletter')

        // Subscribe to live updates before sending media — required by WhatsApp Web protocol
        if (mediaUrl) {
            try {
                await session.sock.subscribeNewsletterUpdates(jid)
            } catch (_) {}
            await new Promise(r => setTimeout(r, 1500))
        }

        const sentMsg = await session.sock.sendMessage(jid, payload)

        res.json({ status: 'sent', messageId: sentMsg.key.id })
    } catch (error) {
        logger.error('Controller Error (sendChannelMessage):', error)
        res.status(500).json({ error: error.message })
    }
}

/**
 * Channel status (disappears after 24 h). WhatsApp only enables it on some
 * channels. Observed on WhatsApp Web (2026-12-23): it is the exact stanza of a
 * channel post, with <status> instead of <message>. Baileys has no helper for
 * it, so the message is built and uploaded like a channel post (raw media on
 * the newsletter path) and the stanza is sent by hand.
 */
export const sendChannelStatus = async (req, res) => {
    try {
        const { sessionId, channelId, message, mediaUrl, mediaType, caption } = req.body
        const session = getConnectedSession(sessionId, res)
        if (!session) return

        const payload = buildMediaPayload({ message, mediaUrl, mediaType, caption })
        if (!payload) {
            return res.status(400).json({ error: 'Invalid mediaType. Use image or video.' })
        }

        const jid = normalizeJid(channelId, 'newsletter')
        const sock = session.sock

        // Same as WhatsApp Web before a media post: subscribe to the channel's live updates.
        if (mediaUrl) {
            try {
                await sock.subscribeNewsletterUpdates(jid)
            } catch (_) {}
            await new Promise(r => setTimeout(r, 1500))
        }

        const msg = await generateWAMessage(jid, payload, {
            userJid: sock.user.id,
            upload: sock.waUploadToServer,
            logger
        })
        const inner = normalizeMessageContent(msg.message)
        const media = inner?.imageMessage ? 'image' : inner?.videoMessage ? 'video' : null

        await sock.sendNode({
            tag: 'status',
            attrs: { to: jid, id: msg.key.id, type: media ? 'media' : 'text' },
            content: [{
                tag: 'plaintext',
                attrs: media ? { mediatype: media } : {},
                content: encodeNewsletterMessage(msg.message)
            }]
        })

        res.json({ status: 'sent', messageId: msg.key.id })
    } catch (error) {
        logger.error('Controller Error (sendChannelStatus):', error)
        res.status(500).json({ error: error.message })
    }
}

/**
 * Latest posts of a channel exactly as WhatsApp stores them: the <message>
 * stanza attributes, its child nodes and the decoded content. Baileys'
 * newsletterFetchMessages keeps only the content, but what makes a post a
 * real question (one whose answers reach the admins) may live in the stanza.
 */
const describeNode = (node) => ({
    tag: node.tag,
    attrs: node.attrs,
    children: Array.isArray(node.content) ? node.content.map(describeNode) : undefined
})

/**
 * View counts of a channel's latest posts or statuses, as the admin sees them.
 * Observed on WhatsApp Web (2026-12-23): posts come from <messages>, statuses
 * from <statuses view_role="admin">, then <message_updates> / <status_updates>
 * on the channel itself refresh the counters. Each item carries
 * <views_count count="N"/>, which Baileys' newsletterFetchMessages drops.
 */
const decodeText = (node) => {
    const plaintext = getBinaryNodeChild(node, 'plaintext')
    if (!plaintext?.content) return null
    try {
        const m = normalizeMessageContent(proto.Message.decode(Buffer.from(plaintext.content)))
        const text = m?.conversation || m?.extendedTextMessage?.text || m?.imageMessage?.caption || m?.videoMessage?.caption || null
        return text ? text.slice(0, 300) : null
    } catch (_) {
        return null
    }
}

// Items are the children carrying a server_id (one level deeper is also looked at,
// the shape of the <statuses> reply having only been seen through WhatsApp Web's parser).
const withServerId = (parent, depth = 0) => (Array.isArray(parent?.content) ? parent.content : [])
    .flatMap(node => node?.attrs?.server_id ? [node] : (depth < 1 ? withServerId(node, depth + 1) : []))

const viewItems = (parent) => withServerId(parent)
    .map(node => {
        const views = getBinaryNodeChild(node, 'views_count')
        return {
            serverId: Number(node.attrs.server_id),
            id: node.attrs.id ?? null,
            timestamp: node.attrs.t ? Number(node.attrs.t) : null,
            views: views?.attrs?.count != null ? Number(views.attrs.count) : null,
            text: decodeText(node)
        }
    })

export const getChannelViews = async (req, res) => {
    try {
        const { sessionId, channelId } = req.params
        const session = getConnectedSession(sessionId, res)
        if (!session) return

        const sock = session.sock
        const jid = normalizeJid(channelId, 'newsletter')
        const statuses = req.query.kind === 'status'
        const count = Math.min(parseInt(req.query.count, 10) || 50, 100)
        const listTag = statuses ? 'statuses' : 'messages'

        const list = await sock.query({
            tag: 'iq',
            attrs: { id: sock.generateMessageTag(), type: 'get', xmlns: 'newsletter', to: S_WHATSAPP_NET },
            content: [{ tag: listTag, attrs: { type: 'jid', jid, count: count.toString(), ...(statuses ? { view_role: 'admin' } : {}) } }]
        })
        const items = new Map(viewItems(getBinaryNodeChild(list, listTag)).map(item => [item.serverId, item]))

        // Fresher counters, as WhatsApp Web asks right after the list.
        if (items.size) {
            const updatesTag = statuses ? 'status_updates' : 'message_updates'
            const after = Math.min(...items.keys()) - 1
            try {
                const updates = await sock.query({
                    tag: 'iq',
                    attrs: { id: sock.generateMessageTag(), type: 'get', xmlns: 'newsletter', to: jid },
                    content: [{ tag: updatesTag, attrs: { count: count.toString(), after: after.toString(), ...(statuses ? {} : { since: (Math.floor(Date.now() / 1000) - 30 * 86400).toString() }) } }]
                })
                for (const update of viewItems(getBinaryNodeChild(updates, updatesTag))) {
                    const item = items.get(update.serverId)
                    if (item && update.views != null) item.views = Math.max(item.views ?? 0, update.views)
                }
            } catch (e) {
                logger.warn(`getChannelViews: ${updatesTag} failed: ${e.message}`)
            }
        }

        res.json({ status: 'success', channelId: jid, kind: statuses ? 'status' : 'post', items: [...items.values()] })
    } catch (error) {
        logger.error('Controller Error (getChannelViews):', error)
        res.status(500).json({ error: error.message })
    }
}

export const getChannelMessages = async (req, res) => {
    try {
        const { sessionId, channelId } = req.params
        const session = getConnectedSession(sessionId, res)
        if (!session) return

        const jid = normalizeJid(channelId, 'newsletter')
        const count = Math.min(parseInt(req.query.count, 10) || 10, 50)
        const result = await session.sock.query({
            tag: 'iq',
            attrs: { id: session.sock.generateMessageTag(), type: 'get', xmlns: 'newsletter', to: S_WHATSAPP_NET },
            content: [{ tag: 'messages', attrs: { count: count.toString(), type: 'jid', jid } }]
        })

        const messages = getBinaryNodeChildren(getBinaryNodeChild(result, 'messages'), 'message').map(node => {
            const plaintext = getBinaryNodeChild(node, 'plaintext')
            let message = null
            if (plaintext?.content) {
                try {
                    message = proto.Message.decode(Buffer.from(plaintext.content)).toJSON()
                } catch (e) {
                    message = { decodeError: e.message }
                }
            }
            return { stanza: describeNode({ ...node, content: (node.content || []).filter(c => c.tag !== 'plaintext') }), message }
        })

        res.json({ status: 'success', channelId: jid, messages })
    } catch (error) {
        logger.error('Controller Error (getChannelMessages):', error)
        res.status(500).json({ error: error.message })
    }
}

export const getChannelInfo = async (req, res) => {
    try {
        const { sessionId, channelId } = req.params
        const session = getConnectedSession(sessionId, res)
        if (!session) return

        const jid = normalizeJid(channelId, 'newsletter')
        const [metadata, admins] = await Promise.all([
            session.sock.newsletterMetadata('jid', jid),
            session.sock.newsletterAdminCount(jid).catch(() => null)
        ])
        const meta = metadata?.thread_metadata ?? metadata ?? {}
        const viewer = metadata?.viewer_metadata ?? {}

        res.json({
            status: 'success',
            channel: {
                id: metadata?.id ?? jid,
                state: metadata?.state?.type ?? null,
                name: meta.name?.text ?? meta.name ?? null,
                description: meta.description?.text ?? meta.description ?? null,
                invite: meta.invite ?? null,
                picture: meta.picture ?? null,
                preview: meta.preview?.direct_path ?? meta.preview ?? null,
                verified: meta.verification === 'VERIFIED',
                mute: viewer.mute === 'ON',
                role: viewer.role ?? null,
                subscribers: meta.subscribers_count != null ? parseInt(meta.subscribers_count) : null,
                admins,
                creationTime: meta.creation_time ? parseInt(meta.creation_time) : null
            }
        })
    } catch (error) {
        logger.error('Controller Error (getChannelInfo):', error)
        res.status(500).json({ error: error.message })
    }
}

export const followChannel = async (req, res) => {
    try {
        const { sessionId, channelId } = req.body
        const session = getConnectedSession(sessionId, res)
        if (!session) return

        await session.sock.newsletterFollow(normalizeJid(channelId, 'newsletter'))
        res.json({ status: 'success', message: 'Subscribed to channel' })
    } catch (error) {
        logger.error('Controller Error (followChannel):', error)
        res.status(500).json({ error: error.message })
    }
}

export const unfollowChannel = async (req, res) => {
    try {
        const { sessionId, channelId } = req.body
        const session = getConnectedSession(sessionId, res)
        if (!session) return

        await session.sock.newsletterUnfollow(normalizeJid(channelId, 'newsletter'))
        res.json({ status: 'success', message: 'Unsubscribed from channel' })
    } catch (error) {
        logger.error('Controller Error (unfollowChannel):', error)
        res.status(500).json({ error: error.message })
    }
}

export const muteChannel = async (req, res) => {
    try {
        const { sessionId, channelId, mute } = req.body
        const session = getConnectedSession(sessionId, res)
        if (!session) return

        const jid = normalizeJid(channelId, 'newsletter')
        if (mute !== false) {
            await session.sock.newsletterMute(jid)
        } else {
            await session.sock.newsletterUnmute(jid)
        }
        res.json({ status: 'success', message: mute !== false ? 'Channel muted' : 'Channel unmuted' })
    } catch (error) {
        logger.error('Controller Error (muteChannel):', error)
        res.status(500).json({ error: error.message })
    }
}

export const updateChannel = async (req, res) => {
    try {
        const { sessionId, channelId, type, value } = req.body
        const session = getConnectedSession(sessionId, res)
        if (!session) return

        const jid = normalizeJid(channelId, 'newsletter')

        switch (type) {
            case 'name':        await session.sock.newsletterUpdateName(jid, value); break
            case 'description': await session.sock.newsletterUpdateDescription(jid, value); break
            case 'picture':     await session.sock.newsletterUpdatePicture(jid, { url: value }); break
            default:            return res.status(400).json({ error: 'Invalid type. Use name, description, or picture.' })
        }

        res.json({ status: 'success' })
    } catch (error) {
        logger.error('Controller Error (updateChannel):', error)
        res.status(500).json({ error: error.message })
    }
}

export const deleteChannel = async (req, res) => {
    try {
        const { sessionId, channelId } = req.body
        const session = getConnectedSession(sessionId, res)
        if (!session) return

        await session.sock.newsletterDelete(normalizeJid(channelId, 'newsletter'))
        res.json({ status: 'success', message: 'Channel deleted' })
    } catch (error) {
        logger.error('Controller Error (deleteChannel):', error)
        res.status(500).json({ error: error.message })
    }
}

const channel = (id) => normalizeJid(id, 'newsletter')

/** React to a post by its server id (as /channels/views returns it); an empty emoji removes the reaction. */
export const reactToChannelPost = handle('reactToChannelPost', async (sock, req) => {
    const { channelId, serverId, emoji } = req.body
    await sock.newsletterReactMessage(channel(channelId), String(serverId), emoji || undefined)
})

/** Which reactions followers may use: ALL (any emoji), BASIC (default set) or NONE. */
export const setChannelReactionMode = handle('setChannelReactionMode', async (sock, req) => {
    await sock.newsletterReactionMode(channel(req.body.channelId), req.body.mode)
})

export const removeChannelPicture = handle('removeChannelPicture', async (sock, req) => {
    await sock.newsletterRemovePicture(channel(req.body.channelId))
})
