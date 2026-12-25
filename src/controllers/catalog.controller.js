import { handle } from './handler.js'
import { normalizeJid } from '../utils/whatsapp.utils.js'
import logger from '../config/logger.js'

const person = (id) => normalizeJid(String(id), 'private')

// WhatsApp stores prices in thousandths: 5000 XOF travels as 5000000
const PRICE_FACTOR = 1000

export const withAmount = (product) => product && {
    ...product,
    amount: product.price ? product.price / PRICE_FACTOR : null,
    saleAmount: product.salePrice ? product.salePrice / PRICE_FACTOR : null
}

const withAmounts = (page) => ({ ...page, products: (page.products || []).map(withAmount) })

export const toProductInput = ({ name, description, price, currency, images, url, retailerId, hidden }) => {
    const product = {}
    if (name !== undefined) product.name = name
    if (description !== undefined) product.description = description
    if (url !== undefined) product.url = url
    if (retailerId !== undefined) product.retailerId = retailerId
    if (hidden !== undefined) product.isHidden = hidden
    if (price !== undefined) {
        product.price = Math.round(price * PRICE_FACTOR)
        product.currency = currency || 'XOF'
    }
    if (images !== undefined) product.images = images.map((imageUrl) => ({ url: imageUrl }))
    return product
}

/** Own catalog as its owner sees it (hidden and pending products too); another account's as any visitor */
export const getCatalog = handle('getCatalog', async (sock, req) => {
    const limit = Math.min(Number(req.query.limit) || 10, 50)
    const cursor = req.query.cursor
    if (req.params.userId) {
        return withAmounts(await sock.getCatalog({ jid: person(req.params.userId), limit, cursor }))
    }
    try {
        return withAmounts(await sock.getOwnCatalog({ limit, cursor }))
    } catch (error) {
        logger.warn(`Own catalog as owner failed, reading the public one: ${error.message}`)
        return withAmounts(await sock.getCatalog({ limit, cursor }))
    }
})

export const getCollections = handle('getCollections', async (sock, req) => {
    const jid = req.params.userId ? person(req.params.userId) : undefined
    const page = await sock.getCollections(jid, Math.min(Number(req.query.limit) || 10, 50))
    return { collections: (page.collections || []).map((c) => ({ ...c, products: (c.products || []).map(withAmount) })) }
})

export const getProduct = handle('getProduct', async (sock, req) => {
    const owner = req.query.userId ? person(req.query.userId) : undefined
    const product = await sock.getCatalogProduct(req.params.productId, owner)
    if (!product) {
        const error = new Error('Product not found')
        error.output = { statusCode: 404 }
        throw error
    }
    return { product: withAmount(product) }
})

export const createProduct = handle('createProduct', async (sock, req) => {
    const product = await sock.productCreate(toProductInput(req.body))
    return { product: withAmount(product) }
})

export const editProduct = handle('editProduct', async (sock, req) => {
    const { productId, ...fields } = req.body
    // WhatsApp replaces the whole product: unchanged fields are taken from the current one
    const current = await sock.getCatalogProduct(productId)
    if (!current) {
        const error = new Error('Product not found')
        error.output = { statusCode: 404 }
        throw error
    }
    const update = {
        name: current.name,
        description: current.description || undefined,
        url: current.url,
        retailerId: current.retailerId,
        isHidden: current.isHidden,
        price: current.price || undefined,
        currency: current.currency || undefined,
        images: (current.images?.length ? current.images : [current.imageUrls]).map((img) => ({ url: img.original })),
        ...toProductInput(fields)
    }
    if (update.price === undefined) delete update.currency
    const product = await sock.productUpdate(productId, update)
    return { product: withAmount(product) }
})

export const deleteProducts = handle('deleteProducts', async (sock, req) => sock.productDelete(req.body.productIds))

export const setProductVisibility = handle('setProductVisibility', async (sock, req) => {
    await sock.setProductVisibility(req.body.productId, req.body.visible)
})

export const createCollection = handle('createCollection', async (sock, req) => ({
    collection: await sock.createCollection(req.body.name, req.body.productIds)
}))

export const editCollection = handle('editCollection', async (sock, req) => {
    const { collectionId, name, add, remove } = req.body
    return { collection: await sock.updateCollection(collectionId, { name, add, remove }) }
})

export const deleteCollections = handle('deleteCollections', async (sock, req) => {
    await sock.deleteCollections(req.body.collectionIds)
})

/** Sends a catalog product as WhatsApp's own product card (tap = product page in WhatsApp) */
export const sendProduct = handle('sendProduct', async (sock, req) => {
    const { to, productId, body, footer } = req.body
    const product = await sock.getCatalogProduct(productId)
    if (!product) {
        const error = new Error('Product not found in this account catalog')
        error.output = { statusCode: 404 }
        throw error
    }
    const image = product.images?.[0] || product.imageUrls
    const sent = await sock.sendMessage(normalizeJid(to), {
        product: {
            productImage: { url: image.original || image.requested },
            productId: product.id,
            title: product.name,
            description: product.description || undefined,
            currencyCode: product.price ? product.currency || 'XOF' : undefined,
            priceAmount1000: product.price || undefined,
            retailerId: product.retailerId,
            url: product.url,
            productImageCount: product.images?.length || 1
        },
        businessOwnerJid: normalizeJid(sock.user.id.split(':')[0], 'private'),
        ...(body ? { body } : {}),
        ...(footer ? { footer } : {})
    })
    return { status: 'sent', messageId: sent?.key?.id }
})
