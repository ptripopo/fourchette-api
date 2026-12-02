import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Hono } from 'hono'
import type { Ticket } from '../contract/ticket.ts'
import { emptyApp, call } from '../test-utils/app.ts'

// Plats : 6 Pad thaï (contient arachide, œuf ; traces poisson), 11 Fondant (contient lait ; traces arachide),
// 5 Entrecôte (rien).

async function open(app: Hono, table: number): Promise<void> {
  await call(app, 'POST', '/api/orders', { table })
}

async function add(app: Hono, orderId: number, dishId: number): Promise<void> {
  await call(app, 'POST', `/api/orders/${orderId}/lines`, { dishId, quantity: 1 })
}

async function declare(app: Hono, orderId: number, allergies: string[]): Promise<void> {
  await call(app, 'PUT', `/api/orders/${orderId}/allergies`, { allergies })
}

async function send(app: Hono, orderId: number): Promise<void> {
  await call(app, 'POST', `/api/orders/${orderId}/send`)
}

async function tickets(app: Hono): Promise<Ticket[]> {
  const { status, body } = await call<Ticket[]>(app, 'GET', '/api/kitchen/tickets')
  assert.equal(status, 200)
  return body
}

test('no declared allergy: no allergy field on the ticket nor its lines', async () => {
  const app = emptyApp()
  await open(app, 4)
  await add(app, 1, 6)
  await send(app, 1)
  const [ticket] = await tickets(app)
  assert.equal('allergies' in ticket!, false)
  assert.deepEqual(Object.keys(ticket!.lines[0]!).sort(), ['dish', 'id', 'note', 'quantity'])
})

test('a ticket carries its order allergies, even those declared after the dispatch', async () => {
  const app = emptyApp()
  await open(app, 4)
  await declare(app, 1, ['arachide'])
  await add(app, 1, 6)
  await send(app, 1)
  assert.deepEqual((await tickets(app))[0]?.allergies, ['arachide'])
  await declare(app, 1, ['arachide', 'lait'])
  assert.deepEqual((await tickets(app))[0]?.allergies, ['arachide', 'lait'])
})

test('each line flags the declared allergies its dish contains, or may contain as traces', async () => {
  const app = emptyApp()
  await open(app, 4)
  await declare(app, 1, ['arachide'])
  for (const dishId of [6, 11, 5]) await add(app, 1, dishId)
  await send(app, 1)
  const flags = async () => (await tickets(app))[0]?.lines.map((line) => [line.contains ?? null, line.traces ?? null])
  assert.deepEqual(await flags(), [[['arachide'], null], [null, ['arachide']], [null, null]])
  await declare(app, 1, ['arachide', 'lait'])
  assert.deepEqual(await flags(), [[['arachide'], null], [['lait'], ['arachide']], [null, null]])
})
