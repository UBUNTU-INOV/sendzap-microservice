import Joi from 'joi'
import { validate, sessionIdSchema, phoneSchema, mediaUrlSchema, messageFlags } from './validation.middleware.js'
import { PRIVACY_SETTINGS } from '../controllers/profile.controller.js'

const id = Joi.string().min(3).max(120)
const required = (schema) => schema.required()
const media = mediaUrlSchema.required()
const date = Joi.date().iso()
const people = Joi.array().items(Joi.string().max(40)).min(1).max(256).required()

const send = (fields) => validate(Joi.object({ sessionId: sessionIdSchema, to: phoneSchema, ...messageFlags, ...fields }))
const body = (fields) => validate(Joi.object({ sessionId: sessionIdSchema, ...fields }))
const params = (fields) => validate(Joi.object({ sessionId: sessionIdSchema, ...fields }), 'params')

const place = Joi.object({
    latitude: Joi.number().min(-90).max(90).required(),
    longitude: Joi.number().min(-180).max(180).required(),
    name: Joi.string().max(200).optional(),
    address: Joi.string().max(300).optional()
})

// --- Rich messages ---

const eventFields = {
    name: Joi.string().max(255).required(),
    description: Joi.string().max(2048).allow('').optional(),
    startDate: date.required(),
    endDate: date.min(Joi.ref('startDate')).optional(),
    location: place.optional(),
    call: Joi.string().valid('audio', 'video').optional(),
    extraGuestsAllowed: Joi.boolean().optional(),
    isScheduleCall: Joi.boolean().optional(),
    isCancelled: Joi.boolean().optional()
}
export const validateSendEvent = send(eventFields)
export const validateEditEvent = body({ chatId: required(id), messageId: required(id), ...eventFields })

export const validateSendLocation = send({
    latitude: Joi.number().min(-90).max(90).required(),
    longitude: Joi.number().min(-180).max(180).required(),
    name: Joi.string().max(200).optional(),
    address: Joi.string().max(300).optional(),
    live: Joi.boolean().optional(),
    accuracy: Joi.number().min(0).max(10000).optional(),
    caption: Joi.string().max(1024).optional()
})

export const validateSendPoll = send({
    name: Joi.string().max(255).required(),
    options: Joi.array().items(Joi.string().max(100)).min(2).max(12).unique().required(),
    selectableCount: Joi.number().integer().min(0).max(12).optional(),
    endDate: date.optional(),
    hideVoters: Joi.boolean().optional(),
    allowAddOption: Joi.boolean().optional()
})

export const validateSendPollResult = send({
    name: Joi.string().max(255).required(),
    votes: Joi.array().items(Joi.object({ name: Joi.string().max(100).required(), count: Joi.number().integer().min(0).required() })).min(1).max(12).required()
})

export const validateSendAlbum = send({
    items: Joi.array().items(Joi.object({
        type: Joi.string().valid('image', 'video').required(),
        url: media,
        caption: Joi.string().max(1024).optional()
    })).min(2).max(30).required()
})

export const validateSendStickerPack = send({
    name: Joi.string().max(128).required(),
    publisher: Joi.string().max(128).required(),
    description: Joi.string().max(256).optional(),
    coverUrl: media,
    stickers: Joi.array().items(mediaUrlSchema.required()).min(1).max(30).required()
})

export const validateSendGroupInvite = send({
    groupId: required(id),
    inviteCode: Joi.string().max(64).optional(),
    subject: Joi.string().max(100).optional(),
    text: Joi.string().max(1024).optional(),
    expiresInHours: Joi.number().min(1).max(720).optional()
})

export const validateSendChannelInvite = send({
    channelId: required(id),
    name: Joi.string().max(100).required(),
    caption: Joi.string().max(1024).optional()
})

export const validateChatTheme = send({
    remove: Joi.boolean().optional(),
    colorScheme: Joi.string().max(60).optional(),
    wallpaper: Joi.object({
        type: Joi.string().valid('solid', 'default', 'stock', 'animated', 'custom').optional(),
        id: Joi.string().max(40).optional(),
        color: Joi.alternatives(Joi.string().max(12), Joi.object({ light: Joi.string().max(12), dark: Joi.string().max(12) })).optional(),
        doodleColor: Joi.string().max(12).optional(),
        dim: Joi.number().min(0).max(1).optional(),
        imageUrl: mediaUrlSchema
    }).optional()
})

// --- Acting on a message ---

const key = { chatId: required(id), messageId: required(id), fromMe: Joi.boolean().optional(), participant: Joi.string().max(40).optional() }
export const validateReact = body({ ...key, emoji: Joi.string().max(16).allow('').required() })
export const validateMessageKey = body(key)
export const validateEditMessage = validate(Joi.object({
    sessionId: sessionIdSchema, ...key, text: Joi.string().max(4096), caption: Joi.string().max(1024)
}).xor('text', 'caption'))
export const validatePin = body({ ...key, pin: Joi.boolean().optional(), duration: Joi.string().valid('24h', '7d', '30d').optional() })
export const validateKeep = body({ ...key, keep: Joi.boolean().optional() })
export const validateStar = body({ ...key, star: Joi.boolean().optional() })
export const validateMarkRead = body({ chatId: required(id), messageIds: Joi.array().items(id).min(1).max(100).required(), participant: Joi.string().max(40).optional() })
export const validatePresence = body({ presence: Joi.string().valid('available', 'unavailable', 'composing', 'recording', 'paused').required(), to: Joi.string().max(120).optional() })

// --- Groups ---

export const validateGroupOptions = body({
    groupId: required(id),
    memberAddMode: Joi.string().valid('admin_add', 'all_member_add').optional(),
    joinApproval: Joi.string().valid('on', 'off').optional(),
    ephemeralSeconds: Joi.number().valid(0, 86400, 604800, 7776000).optional(),
    memberLabel: Joi.string().max(30).allow('').optional(),
    showAdminBadge: Joi.boolean().optional()
})
export const validateGroupOnly = body({ groupId: required(id) })
export const validateGroupParams = params({ groupId: required(id) })
export const validateJoinRequests = body({ groupId: required(id), participants: people, action: Joi.string().valid('approve', 'reject').required() })
export const validateInviteInfo = params({ code: Joi.string().max(200).required() })

// --- Communities ---

export const validateSessionParams = params({})
export const validateCommunityParams = params({ communityId: required(id) })
export const validateCommunityCreate = body({ name: Joi.string().max(100).required(), description: Joi.string().max(2048).allow('').optional() })
export const validateCommunityGroup = body({ communityId: required(id), name: Joi.string().max(100).required(), participants: Joi.array().items(Joi.string().max(40)).max(256).optional() })
export const validateCommunityLink = body({ communityId: required(id), groupId: required(id), unlink: Joi.boolean().optional() })
export const validateCommunityOnly = body({ communityId: required(id) })
export const validateCommunityJoin = body({ inviteCode: Joi.string().max(64).required() })
export const validateCommunityUpdate = validate(Joi.object({
    sessionId: sessionIdSchema,
    communityId: required(id),
    name: Joi.string().max(100).optional(),
    description: Joi.string().max(2048).allow('').optional()
}).or('name', 'description'))
export const validateCommunityRequests = body({ communityId: required(id), participants: people, action: Joi.string().valid('approve', 'reject').required() })

// --- Channels ---

export const validateChannelReact = body({ channelId: required(id), serverId: Joi.alternatives(Joi.string().max(20), Joi.number().integer()).required(), emoji: Joi.string().max(16).allow('').required() })
export const validateChannelReactionMode = body({ channelId: required(id), mode: Joi.string().valid('ALL', 'BASIC', 'NONE').required() })
export const validateChannelOnly = body({ channelId: required(id) })

// --- Profile, people, privacy, business ---

export const validateOwnProfile = validate(Joi.object({
    sessionId: sessionIdSchema,
    name: Joi.string().max(25).optional(),
    about: Joi.string().max(139).allow('').optional(),
    pictureUrl: mediaUrlSchema,
    removePicture: Joi.boolean().valid(true).optional()
}).or('name', 'about', 'pictureUrl', 'removePicture'))
export const validateUserParams = params({ userId: Joi.string().max(60).required() })
export const validateOptionalUserParams = validate(Joi.object({ sessionId: sessionIdSchema, userId: Joi.string().max(60).optional() }), 'params')
export const validateBlock = body({ userId: Joi.string().max(60).required(), unblock: Joi.boolean().optional() })
export const validatePrivacy = body({
    setting: Joi.string().valid(...PRIVACY_SETTINGS).required(),
    value: Joi.alternatives(Joi.string().max(30), Joi.boolean(), Joi.number().valid(0, 86400, 604800, 7776000)).required()
})
export const validateBusinessProfile = body({
    address: Joi.string().max(256).optional(),
    description: Joi.string().max(512).optional(),
    email: Joi.string().email().max(128).optional(),
    websites: Joi.array().items(Joi.string().uri({ scheme: ['http', 'https'] }).max(256)).max(2).optional(),
    hours: Joi.object({
        timezone: Joi.string().max(60).required(),
        days: Joi.array().items(Joi.object({
            day: Joi.string().valid('sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat').required(),
            mode: Joi.string().valid('open_24h', 'appointment_only', 'specific_hours').required(),
            openTimeInMinutes: Joi.number().integer().min(0).max(1440).optional(),
            closeTimeInMinutes: Joi.number().integer().min(0).max(1440).optional()
        })).max(7).required()
    }).optional()
})

// --- Catalog (WhatsApp Business) ---

const catalogId = Joi.string().pattern(/^\d{1,30}$/)
const catalogIds = Joi.array().items(catalogId).min(1).max(50).unique()
const productFields = {
    name: Joi.string().trim().max(150),
    description: Joi.string().max(5000),
    price: Joi.number().min(0).max(1e9),
    currency: Joi.string().uppercase().length(3),
    images: Joi.array().items(mediaUrlSchema).min(1).max(10),
    url: Joi.string().uri({ scheme: ['http', 'https'] }).max(500),
    retailerId: Joi.string().max(100),
    hidden: Joi.boolean()
}
export const validateProductParams = params({ productId: catalogId.required() })
export const validateCreateProduct = body({ ...productFields, name: productFields.name.required(), images: productFields.images.required() })
export const validateEditProduct = validate(Joi.object({ sessionId: sessionIdSchema, productId: catalogId.required(), ...productFields })
    .or('name', 'description', 'price', 'images', 'url', 'retailerId', 'hidden'))
export const validateDeleteProducts = body({ productIds: catalogIds.required() })
export const validateProductVisibility = body({ productId: catalogId.required(), visible: Joi.boolean().required() })
export const validateCreateCollection = body({ name: Joi.string().trim().max(100).required(), productIds: catalogIds.required() })
export const validateEditCollection = validate(Joi.object({
    sessionId: sessionIdSchema,
    collectionId: catalogId.required(),
    name: Joi.string().trim().max(100),
    add: catalogIds,
    remove: catalogIds
}).or('name', 'add', 'remove'))
export const validateDeleteCollections = body({ collectionIds: catalogIds.required() })
export const validateSendProduct = send({ productId: catalogId.required(), body: Joi.string().max(1024), footer: Joi.string().max(60) })
