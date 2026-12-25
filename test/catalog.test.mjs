import { test } from 'node:test'
import assert from 'node:assert/strict'

const { toProductInput, withAmount } = await import('../src/controllers/catalog.controller.js')

test('a price in XOF travels in thousandths, XOF by default', () => {
    const input = toProductInput({ name: 'Badge', price: 5000, images: ['https://mougni.com/a.png'], hidden: true })
    assert.deepEqual(input, { name: 'Badge', price: 5000000, currency: 'XOF', isHidden: true, images: [{ url: 'https://mougni.com/a.png' }] })
    assert.equal(toProductInput({ price: 6.5, currency: 'EUR' }).price, 6500)
})

test('only the fields sent are changed', () => {
    assert.deepEqual(toProductInput({ description: 'x' }), { description: 'x' })
})

test('products read back carry the price in currency units', () => {
    assert.deepEqual(withAmount({ id: '1', price: 5000000, salePrice: 4500000 }), { id: '1', price: 5000000, salePrice: 4500000, amount: 5000, saleAmount: 4500 })
    assert.equal(withAmount({ id: '1', price: 0 }).amount, null)
})
