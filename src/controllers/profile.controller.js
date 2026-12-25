import { handle } from './handler.js'
import { normalizeJid } from '../utils/whatsapp.utils.js'

const person = (id) => normalizeJid(String(id), 'private')
const quiet = (promise) => promise.catch(() => null)

// --- The session's own profile ---

export const getOwnProfile = handle('getOwnProfile', async (sock) => {
    const jid = sock.user.id.replace(/:\d+@/, '@')
    const [picture, about] = await Promise.all([quiet(sock.profilePictureUrl(jid, 'image')), quiet(sock.fetchStatus(jid))])
    return { id: jid, lid: sock.user.lid, name: sock.user.name, picture, about: about?.[0]?.status?.status ?? null }
})

/** name, about (the profile "status" line) and picture are each optional; removePicture drops it. */
export const updateOwnProfile = handle('updateOwnProfile', async (sock, req) => {
    const { name, about, pictureUrl, removePicture } = req.body
    const jid = sock.user.id.replace(/:\d+@/, '@')
    if (name) await sock.updateProfileName(name)
    if (about !== undefined) await sock.updateProfileStatus(about)
    if (pictureUrl) await sock.updateProfilePicture(jid, { url: pictureUrl })
    if (removePicture) await sock.removeProfilePicture(jid)
})

// --- Other people ---

/** Phone number ⇄ LID, picture, about line and business profile of one account. */
export const lookupUser = handle('lookupUser', async (sock, req) => {
    const ids = await sock.findUserId(person(req.params.userId))
    const jid = ids.phoneNumber || ids.lid
    const [picture, about, business] = await Promise.all([
        quiet(sock.profilePictureUrl(jid, 'image')),
        quiet(sock.fetchStatus(jid)),
        quiet(sock.getBusinessProfile(jid))
    ])
    return { ...ids, picture, about: about?.[0]?.status?.status ?? null, business: business || null }
})

export const blockUser = handle('blockUser', async (sock, req) => {
    await sock.updateBlockStatus(person(req.body.userId), req.body.unblock ? 'unblock' : 'block')
})

export const getBlocklist = handle('getBlocklist', async (sock) => ({ blocked: await sock.fetchBlocklist() }))

// --- Privacy ---

const PRIVACY = {
    lastSeen: 'updateLastSeenPrivacy',
    online: 'updateOnlinePrivacy',
    profilePicture: 'updateProfilePicturePrivacy',
    status: 'updateStatusPrivacy',
    readReceipts: 'updateReadReceiptsPrivacy',
    groupsAdd: 'updateGroupsAddPrivacy',
    messages: 'updateMessagesPrivacy',
    calls: 'updateCallPrivacy',
    linkPreviews: 'updateDisableLinkPreviewsPrivacy',
    defaultDisappearing: 'updateDefaultDisappearingMode'
}
export const PRIVACY_SETTINGS = Object.keys(PRIVACY)

export const getPrivacy = handle('getPrivacy', async (sock) => ({ privacy: await sock.fetchPrivacySettings(true) }))

export const updatePrivacy = handle('updatePrivacy', async (sock, req) => {
    const { setting, value } = req.body
    await sock[PRIVACY[setting]](value)
})

// --- Business accounts ---

export const getCatalog = handle('getCatalog', async (sock, req) => {
    const jid = req.params.userId ? person(req.params.userId) : undefined
    const limit = Math.min(Number(req.query.limit) || 10, 50)
    return await sock.getCatalog({ jid, limit, cursor: req.query.cursor })
})

export const getCollections = handle('getCollections', async (sock, req) => {
    const jid = req.params.userId ? person(req.params.userId) : undefined
    return { collections: await sock.getCollections(jid, Math.min(Number(req.query.limit) || 10, 50)) }
})

export const updateBusinessProfile = handle('updateBusinessProfile', async (sock, req) => {
    const { sessionId, ...profile } = req.body
    await sock.updateBusinessProfile(profile)
})
