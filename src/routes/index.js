import express from 'express'
import * as sessionController from '../controllers/session.controller.js'
import * as messageController from '../controllers/message.controller.js'
import * as groupController from '../controllers/group.controller.js'
import * as statusController from '../controllers/status.controller.js'
import * as channelController from '../controllers/channel.controller.js'
import * as healthController from '../controllers/health.controller.js'
import * as richController from '../controllers/rich.controller.js'
import * as communityController from '../controllers/community.controller.js'
import * as profileController from '../controllers/profile.controller.js'
import * as catalogController from '../controllers/catalog.controller.js'
import * as v from '../middleware/feature.validation.js'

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

// Rich messages (see utils/rich-message.js); all accept the optional message flags of /send
router.post('/send-event', v.validateSendEvent, messageLimiter, richController.sendEvent)
router.post('/send-location', v.validateSendLocation, messageLimiter, richController.sendLocation)
router.post('/send-poll', v.validateSendPoll, messageLimiter, richController.sendPoll)
router.post('/send-poll-result', v.validateSendPollResult, messageLimiter, richController.sendPollResult)
router.post('/send-album', v.validateSendAlbum, messageLimiter, richController.sendAlbum)
router.post('/send-sticker-pack', v.validateSendStickerPack, messageLimiter, richController.sendStickerPack)
router.post('/send-group-invite', v.validateSendGroupInvite, messageLimiter, richController.sendGroupInvite)
router.post('/send-channel-invite', v.validateSendChannelInvite, messageLimiter, richController.sendChannelInvite)
router.post('/chat-theme', v.validateChatTheme, messageLimiter, richController.setChatTheme)

// Acting on an existing message
router.post('/messages/react', v.validateReact, richController.reactToMessage)
router.post('/messages/edit', v.validateEditMessage, richController.editMessage)
router.post('/messages/edit-event', v.validateEditEvent, richController.editEvent)
router.post('/messages/delete', v.validateMessageKey, richController.deleteMessage)
router.post('/messages/pin', v.validatePin, richController.pinMessage)
router.post('/messages/keep', v.validateKeep, richController.keepMessage)
router.post('/messages/star', v.validateStar, richController.starMessage)
router.post('/messages/read', v.validateMarkRead, richController.markRead)
router.post('/presence', v.validatePresence, richController.setPresence)

// More group management
router.post('/groups/options', v.validateGroupOptions, groupController.updateGroupOptions)
router.post('/groups/picture/remove', v.validateGroupOnly, groupController.removeGroupPicture)
router.get('/groups/requests/:sessionId/:groupId', v.validateGroupParams, groupController.listJoinRequests)
router.post('/groups/requests', v.validateJoinRequests, groupController.answerJoinRequests)
router.get('/groups/invite-info/:sessionId/:code', v.validateInviteInfo, groupController.getInviteInfo)

// Communities
router.get('/communities/:sessionId', v.validateSessionParams, communityController.listCommunities)
router.get('/communities/:sessionId/:communityId', v.validateCommunityParams, communityController.getCommunity)
router.get('/communities/:sessionId/:communityId/invite-code', v.validateCommunityParams, communityController.getCommunityInviteCode)
router.get('/communities/:sessionId/:communityId/requests', v.validateCommunityParams, communityController.listCommunityRequests)
router.post('/communities/create', v.validateCommunityCreate, communityController.createCommunity)
router.post('/communities/groups/create', v.validateCommunityGroup, communityController.createCommunityGroup)
router.post('/communities/groups/link', v.validateCommunityLink, communityController.linkGroup)
router.post('/communities/update', v.validateCommunityUpdate, communityController.updateCommunity)
router.post('/communities/revoke-invite', v.validateCommunityOnly, communityController.revokeCommunityInvite)
router.post('/communities/join', v.validateCommunityJoin, communityController.joinCommunity)
router.post('/communities/leave', v.validateCommunityOnly, communityController.leaveCommunity)
router.post('/communities/requests', v.validateCommunityRequests, communityController.answerCommunityRequests)

// More channel management
router.post('/channels/react', v.validateChannelReact, channelController.reactToChannelPost)
router.post('/channels/reaction-mode', v.validateChannelReactionMode, channelController.setChannelReactionMode)
router.post('/channels/picture/remove', v.validateChannelOnly, channelController.removeChannelPicture)

// Own profile, other accounts, privacy, business
router.get('/profile/:sessionId', v.validateSessionParams, profileController.getOwnProfile)
router.post('/profile', v.validateOwnProfile, profileController.updateOwnProfile)
router.get('/users/:sessionId/:userId', v.validateUserParams, checkNumberLimiter, profileController.lookupUser)
router.post('/users/block', v.validateBlock, profileController.blockUser)
router.get('/blocklist/:sessionId', v.validateSessionParams, profileController.getBlocklist)
router.get('/privacy/:sessionId', v.validateSessionParams, profileController.getPrivacy)
router.post('/privacy', v.validatePrivacy, profileController.updatePrivacy)
router.get('/business/catalog/:sessionId{/:userId}', v.validateOptionalUserParams, catalogController.getCatalog)
router.get('/business/collections/:sessionId{/:userId}', v.validateOptionalUserParams, catalogController.getCollections)
router.get('/business/product/:sessionId/:productId', v.validateProductParams, catalogController.getProduct)
router.post('/business/products', v.validateCreateProduct, catalogController.createProduct)
router.post('/business/products/edit', v.validateEditProduct, catalogController.editProduct)
router.post('/business/products/delete', v.validateDeleteProducts, catalogController.deleteProducts)
router.post('/business/products/visibility', v.validateProductVisibility, catalogController.setProductVisibility)
router.post('/business/collections', v.validateCreateCollection, catalogController.createCollection)
router.post('/business/collections/edit', v.validateEditCollection, catalogController.editCollection)
router.post('/business/collections/delete', v.validateDeleteCollections, catalogController.deleteCollections)
router.post('/send-product', messageLimiter, v.validateSendProduct, catalogController.sendProduct)
router.post('/business/profile', v.validateBusinessProfile, profileController.updateBusinessProfile)

// Health check route
router.get('/health', healthController.getHealth)

export default router
