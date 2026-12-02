import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Hono } from 'hono'
import type { Ticket } from '../contract/ticket.ts'
import type { Order } from '../src/types.ts'
import { emptyApp, call } from '../test-utils/app.ts'

type ErrorBody = { error: string }

// Table 1 : soupe à l'oignon ×2 (ligne 1), blanquette (ligne 2), limonade (ligne 3, bar), envoyées → ticket 1.
async function service(): Promise<Hono> {
  const app = emptyApp()
  await call(app, 'POST', '/api/orders', { table: 1 })
  await call(app, 'POST', '/api/orders/1/lines', { dishId: 1, quantity: 2 })
  await call(app, 'POST', '/api/orders/1/lines', { dishId: 7, quantity: 1 })
  await call(app, 'POST', '/api/orders/1/lines', { dishId: 15, quantity: 1 })
  await call(app, 'POST', '/api/orders/1/send')
  return app
}

async function advance(app: Hono, times: number): Promise<void> {
  for (let i = 0; i < times; i++) await call(app, 'POST', '/api/kitchen/tickets/1/advance')
}

async function tickets(app: Hono): Promise<Ticket[]> {
  return (await call<Ticket[]>(app, 'GET', '/api/kitchen/tickets')).body
}

test('a kitchen line of a todo ticket cancels and leaves the ticket', async () => {
  const app = await service()
  const { status, body } = await call<Order>(app, 'DELETE', '/api/orders/1/lines/1')
  assert.equal(status, 200)
  assert.equal(body.lines[0]?.status, 'cancelled')
  assert.deepEqual((await tickets(app))[0]?.lines.map((line) => line.id), [2])
})

test('cancelling the last kitchen line removes the ticket', async () => {
  const app = await service()
  await call(app, 'DELETE', '/api/orders/1/lines/1')
  await call(app, 'DELETE', '/api/orders/1/lines/2')
  assert.deepEqual(await tickets(app), [])
})

test('once the kitchen has started: 409, the line stays sent', async () => {
  for (const [steps, status] of [[1, 'in-progress'], [2, 'ready'], [3, 'served']] as const) {
    const app = await service()
    await advance(app, steps)
    const refused = await call<ErrorBody>(app, 'DELETE', '/api/orders/1/lines/1')
    assert.equal(refused.status, 409, status)
    assert.deepEqual(refused.body, { error: 'La cuisine a déjà commencé ce plat' })
    assert.equal((await call<Order>(app, 'GET', '/api/orders/1')).body.lines[0]?.status, 'sent', status)
    if (status !== 'served') assert.deepEqual((await tickets(app))[0]?.lines.map((line) => line.id), [1, 2], status)
  }
})

test('a drink stays cancellable after the kitchen started', async () => {
  const app = await service()
  await advance(app, 1)
  const { status, body } = await call<Order>(app, 'DELETE', '/api/orders/1/lines/3')
  assert.equal(status, 200)
  assert.equal(body.lines[2]?.status, 'cancelled')
})

test('cancelling again a line cancelled before the start has no effect', async () => {
  const app = await service()
  const first = await call<Order>(app, 'DELETE', '/api/orders/1/lines/1')
  await advance(app, 1)
  const again = await call<Order>(app, 'DELETE', '/api/orders/1/lines/1')
  assert.equal(again.status, 200)
  assert.deepEqual(again.body, first.body)
})
