import express from 'express'
import * as sessionController from '../controllers/session.controller.js'
import * as messageController from '../controllers/message.controller.js'
import * as groupController from '../controllers/group.controller.js'
import * as statusController from '../controllers/status.controller.js'
import * as channelController from '../controllers/channel.controller.js'
import * as healthController from '../controllers/health.controller.js'

import { messageLimiter, checkNumberLimiter } from '../middleware/rate-limit.middleware.js'

import {
    validateSessionId,
    validateSessionWebhook,
    validateSendMessage,
    validateSendBulk,
    validateCheckNumber,
    validateSendContact,
    validateSetTyping,
    validateListGroupsOrContacts,
    validateGroupParticipants,
    validateGroupInvite,
    validateGroupInviteParams,
    validateGroupJoin,
    validateGroupSettings,
    validateGroupIdentity,
    validateSendStatus,
    validateDeleteStatus,
    validateGroupCreate,
    validateGroupMetadata,
    validateGroupLeave,
    validateSendButtons,
    validateSendTemplateButtons,
    validateSendCarousel,
    validateChannelList,
    validateChannelCreate,
    validateChannelSend,
    validateChannelStatus,
    validateChannelInfo,
    validateChannelFollow,
    validateChannelMute,
    validateChannelUpdate,
    validateChannelDelete
} from '../middleware/validation.middleware.js'

const router = express.Router()

// Session routes
router.get('/sessions', sessionController.listSessions)
router.post('/session/:id', validateSessionId, sessionController.createOrGetSession)
router.get('/session/:id', validateSessionId, sessionController.getSessionStatus)
router.get('/session/:id/qr', validateSessionId, sessionController.getQRImage)
router.post('/session/:id/pairing-code', validateSessionId, sessionController.requestPairingCode)
router.delete('/session/:id', validateSessionId, sessionController.deleteSession)
router.get('/session/:id/webhook', validateSessionId, sessionController.getSessionWebhook)
router.put('/session/:id/webhook', validateSessionId, validateSessionWebhook, sessionController.setSessionWebhook)
router.delete('/session/:id/webhook', validateSessionId, sessionController.deleteSessionWebhook)
router.post('/session/:id/webhook/test', validateSessionId, sessionController.testSessionWebhookRoute)
router.get('/test-ui', sessionController.serveTestUI)

// Message & Contact routes
router.post('/send', validateSendMessage, messageLimiter, messageController.sendMessage)
router.post('/send-bulk', validateSendBulk, messageLimiter, messageController.sendBulkMessage)
router.get('/groups/:sessionId', validateListGroupsOrContacts, messageController.listGroups)
router.get('/contacts/:sessionId', validateListGroupsOrContacts, messageController.listContacts)
router.post('/check-number', validateCheckNumber, checkNumberLimiter, messageController.checkNumber)
router.post('/send-contact', validateSendContact, messageLimiter, messageController.sendContact)
router.post('/set-typing', validateSetTyping, messageController.setTyping)
router.post('/send-buttons', validateSendButtons, messageLimiter, messageController.sendButtons)
router.post('/send-template-buttons', validateSendTemplateButtons, messageLimiter, messageController.sendTemplateButtons)
router.post('/send-carousel', validateSendCarousel, messageLimiter, messageController.sendCarousel)

// Group management routes
router.post('/groups/participants/update', validateGroupParticipants, groupController.updateParticipants)
router.post('/groups/participants/add', validateGroupParticipants, groupController.addParticipants)
router.post('/groups/participants/remove', validateGroupParticipants, groupController.removeParticipants)
router.get('/groups/invite-code/:sessionId/:groupId', validateGroupInviteParams, groupController.getInviteCode)
router.post('/groups/revoke-invite', validateGroupInvite, groupController.revokeInviteCode)
router.post('/groups/join-invite', validateGroupJoin, groupController.joinGroupViaInvite)
router.post('/groups/settings', validateGroupSettings, groupController.updateGroupSettings)
router.post('/groups/identity', validateGroupIdentity, groupController.updateGroupIdentity)
router.post('/groups/create', validateGroupCreate, groupController.createGroup)
router.post('/groups/leave', validateGroupLeave, groupController.leaveGroup)
router.get('/groups/participants/:sessionId/:groupId', validateGroupMetadata, groupController.getGroupParticipants)
router.get('/groups/:sessionId/:groupId', validateGroupMetadata, groupController.getGroupMetadata)

// Status/Story routes
router.post('/status/send', validateSendStatus, statusController.sendStatus)
router.post('/status/delete', validateDeleteStatus, statusController.deleteStatus)

// Channel/Newsletter routes
router.get('/channels/:sessionId', validateChannelList, channelController.listChannels)
router.post('/channels/create', validateChannelCreate, channelController.createChannel)
router.post('/channels/send', validateChannelSend, messageLimiter, channelController.sendChannelMessage)
router.post('/channels/status', validateChannelStatus, messageLimiter, channelController.sendChannelStatus)
router.get('/channels/info/:sessionId/:channelId', validateChannelInfo, channelController.getChannelInfo)
router.get('/channels/messages/:sessionId/:channelId', validateChannelInfo, channelController.getChannelMessages)
router.get('/channels/views/:sessionId/:channelId', validateChannelInfo, channelController.getChannelViews)
router.post('/channels/follow', validateChannelFollow, channelController.followChannel)
router.post('/channels/unfollow', validateChannelFollow, channelController.unfollowChannel)
router.post('/channels/mute', validateChannelMute, channelController.muteChannel)
router.post('/channels/update', validateChannelUpdate, channelController.updateChannel)
router.post('/channels/delete', validateChannelDelete, channelController.deleteChannel)

// Health check route
router.get('/health', healthController.getHealth)

export default router
