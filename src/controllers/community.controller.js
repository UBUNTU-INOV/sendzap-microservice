import { handle } from './handler.js'
import { normalizeJid } from '../utils/whatsapp.utils.js'

const group = (id) => normalizeJid(id, 'group')
const people = (list = []) => list.map(p => normalizeJid(String(p), 'private'))

/**
 * For WhatsApp a community is a group with a <parent> node. The fork's community readers
 * (communityMetadata, communityFetchAllParticipating, communityUpdateDescription) look for a
 * <community> node WhatsApp never sends, so reading and editing go through the group functions.
 */
export const listCommunities = handle('listCommunities', async (sock) => {
    const all = await sock.groupFetchAllParticipating()
    return Object.values(all || {}).filter(g => g.isCommunity)
        .map(c => ({ id: c.id, subject: c.subject, desc: c.desc, size: c.size }))
})

export const getCommunity = handle('getCommunity', async (sock, req) => {
    const jid = group(req.params.communityId)
    const [metadata, linked] = await Promise.all([sock.groupMetadata(jid), sock.communityFetchLinkedGroups(jid)])
    return { ...metadata, linkedGroups: linked?.linkedGroups ?? [] }
})

export const createCommunity = handle('createCommunity', async (sock, req) => {
    const community = await sock.communityCreate(req.body.name, req.body.description || '')
    return { status: 'success', community }
})

/** A new group inside the community, with its first members. */
export const createCommunityGroup = handle('createCommunityGroup', async (sock, req) => {
    const { communityId, name, participants } = req.body
    const created = await sock.communityCreateGroup(name, people(participants), group(communityId))
    return { status: 'success', group: created }
})

export const linkGroup = handle('linkGroup', async (sock, req) => {
    const { communityId, groupId, unlink } = req.body
    await (unlink ? sock.communityUnlinkGroup : sock.communityLinkGroup)(group(groupId), group(communityId))
})

export const getCommunityInviteCode = handle('getCommunityInviteCode', async (sock, req) => {
    const code = await sock.communityInviteCode(group(req.params.communityId))
    return { inviteCode: code, inviteUrl: `https://chat.whatsapp.com/${code}` }
})

export const revokeCommunityInvite = handle('revokeCommunityInvite', async (sock, req) => {
    const code = await sock.communityRevokeInvite(group(req.body.communityId))
    return { status: 'success', inviteCode: code }
})

export const joinCommunity = handle('joinCommunity', async (sock, req) => {
    const id = await sock.communityAcceptInvite(req.body.inviteCode)
    return { status: 'success', communityId: id }
})

export const leaveCommunity = handle('leaveCommunity', async (sock, req) => {
    await sock.communityLeave(group(req.body.communityId))
})

/**
 * Name and description. WhatsApp answers bad-request to the group settings (announcement,
 * locked, member add mode, join approval, disappearing messages) on a community (tested 2026-12-25).
 */
export const updateCommunity = handle('updateCommunity', async (sock, req) => {
    const { communityId, name, description } = req.body
    const jid = group(communityId)
    if (name) await sock.groupUpdateSubject(jid, name)
    if (description !== undefined) await sock.groupUpdateDescription(jid, description)
})

export const listCommunityRequests = handle('listCommunityRequests', async (sock, req) => {
    return { requests: await sock.communityRequestParticipantsList(group(req.params.communityId)) }
})

export const answerCommunityRequests = handle('answerCommunityRequests', async (sock, req) => {
    const { communityId, participants, action } = req.body
    return { status: 'success', response: await sock.communityRequestParticipantsUpdate(group(communityId), people(participants), action) }
})
