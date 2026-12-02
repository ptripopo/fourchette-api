import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Hono } from 'hono'
import type { Ticket } from '../contract/ticket.ts'
import type { Order } from '../src/types.ts'
import { emptyApp, serviceApp, call } from '../test-utils/app.ts'

type ErrorBody = { error: string }
type NewLine = { dishId: number; quantity: number; note?: string }

async function sendOrder(app: Hono, table: number, lines: NewLine[]): Promise<number> {
  const order = (await call<Order>(app, 'POST', '/api/orders', { table })).body
  for (const line of lines) await call(app, 'POST', `/api/orders/${order.id}/lines`, line)
  await call(app, 'POST', `/api/orders/${order.id}/send`)
  return order.id
}

async function tickets(app: Hono): Promise<Ticket[]> {
  const { status, body } = await call<Ticket[]>(app, 'GET', '/api/kitchen/tickets')
  assert.equal(status, 200)
  return body
}

test('no dispatch, no ticket', async () => {
  assert.deepEqual(await tickets(emptyApp()), [])
})

test('a dispatch arrives as a todo ticket, kitchen lines only, notes kept', async () => {
  const app = emptyApp()
  await sendOrder(app, 5, [
    { dishId: 3, quantity: 2 },
    { dishId: 6, quantity: 1, note: 'sans coriandre' },
    { dishId: 15, quantity: 2 },
  ])
  assert.deepEqual(await tickets(app), [
    {
      id: 1,
      number: 1,
      table: 5,
      status: 'todo',
      allergies: [],
      lines: [
        { id: 1, dish: 'Salade de chèvre chaud « quick win »', quantity: 2, note: null, contains: [], traces: [] },
        { id: 2, dish: 'Pad thaï « offshore »', quantity: 1, note: 'sans coriandre', contains: [], traces: [] },
      ],
    },
  ])
})

test('a ticket carries the allergies of its order, even those declared after the dispatch', async () => {
  const app = emptyApp()
  const order = (await call<Order>(app, 'POST', '/api/orders', { table: 4 })).body
  await call(app, 'PUT', `/api/orders/${order.id}/allergies`, { allergies: ['arachide'] })
  await call(app, 'POST', `/api/orders/${order.id}/lines`, { dishId: 6, quantity: 1 })
  await call(app, 'POST', `/api/orders/${order.id}/send`)
  assert.deepEqual((await tickets(app)).map((ticket) => ticket.allergies), [['arachide']])
  await call(app, 'PUT', `/api/orders/${order.id}/allergies`, { allergies: ['arachide', 'lait'] })
  assert.deepEqual((await tickets(app)).map((ticket) => ticket.allergies), [['arachide', 'lait']])
  const advanced = await call<Ticket>(app, 'POST', '/api/kitchen/tickets/1/advance')
  assert.deepEqual(advanced.body.allergies, ['arachide', 'lait'])
})

test('each line flags the declared allergies its dish contains, or may contain as traces', async () => {
  const app = emptyApp()
  const order = (await call<Order>(app, 'POST', '/api/orders', { table: 4 })).body
  await call(app, 'PUT', `/api/orders/${order.id}/allergies`, { allergies: ['arachide'] })
  // Pad thaï : contient arachide et œuf. Fondant : contient lait, traces d'arachide. Entrecôte : rien.
  for (const dishId of [6, 11, 5]) await call(app, 'POST', `/api/orders/${order.id}/lines`, { dishId, quantity: 1 })
  await call(app, 'POST', `/api/orders/${order.id}/send`)
  const flags = async () =>
    (await tickets(app))[0]?.lines.map(({ contains, traces }) => ({ contains, traces }))
  assert.deepEqual(await flags(), [
    { contains: ['arachide'], traces: [] },
    { contains: [], traces: ['arachide'] },
    { contains: [], traces: [] },
  ])
  await call(app, 'PUT', `/api/orders/${order.id}/allergies`, { allergies: ['arachide', 'lait'] })
  assert.deepEqual(await flags(), [
    { contains: ['arachide'], traces: [] },
    { contains: ['lait'], traces: ['arachide'] },
    { contains: [], traces: [] },
  ])
})

test('a drinks-only dispatch never reaches the kitchen', async () => {
  const app = emptyApp()
  await sendOrder(app, 2, [{ dishId: 13, quantity: 1 }, { dishId: 16, quantity: 2 }])
  assert.deepEqual(await tickets(app), [])
  const { status, body } = await call<ErrorBody>(app, 'POST', '/api/kitchen/tickets/1/advance')
  assert.equal(status, 404)
  assert.deepEqual(body, { error: 'Ticket inconnu' })
})

test('a cancelled line leaves its ticket; a ticket with nothing left disappears', async () => {
  const app = emptyApp()
  const id = await sendOrder(app, 1, [{ dishId: 5, quantity: 1 }, { dishId: 7, quantity: 1 }])
  await call(app, 'DELETE', `/api/orders/${id}/lines/1`)
  assert.deepEqual((await tickets(app)).map((ticket) => ticket.lines.map((line) => line.id)), [[2]])
  await call(app, 'DELETE', `/api/orders/${id}/lines/2`)
  assert.deepEqual(await tickets(app), [])
})

test('service: tickets in dispatch order, oldest first, all to do', async () => {
  const list = await tickets(serviceApp())
  assert.deepEqual(list.map((ticket) => ticket.number), [1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12])
  assert.ok(list.every((ticket) => ticket.status === 'todo'))
  const entrecote = list.find((ticket) => ticket.number === 6)?.lines.find((line) => line.note !== null)
  assert.equal(entrecote?.note, 'sans oignon')
})

test('advance: todo, in progress, ready, then 409; the other tickets do not move', async () => {
  const app = emptyApp()
  await sendOrder(app, 3, [{ dishId: 9, quantity: 1 }])
  await sendOrder(app, 8, [{ dishId: 12, quantity: 1 }])
  const first = await call<Ticket>(app, 'POST', '/api/kitchen/tickets/1/advance')
  assert.equal(first.status, 200)
  assert.equal(first.body.status, 'in-progress')
  assert.equal(first.body.table, 3)
  const second = await call<Ticket>(app, 'POST', '/api/kitchen/tickets/1/advance')
  assert.equal(second.body.status, 'ready')
  const third = await call<ErrorBody>(app, 'POST', '/api/kitchen/tickets/1/advance')
  assert.equal(third.status, 409)
  assert.deepEqual(third.body, { error: 'Ticket déjà prêt' })
  assert.deepEqual((await tickets(app)).map((ticket) => [ticket.number, ticket.status]), [[1, 'ready'], [2, 'todo']])
})

test('advancing an unknown or malformed ticket: 404', async () => {
  const app = emptyApp()
  for (const id of ['99', '0', 'abc']) {
    const { status, body } = await call<ErrorBody>(app, 'POST', `/api/kitchen/tickets/${id}/advance`)
    assert.equal(status, 404, id)
    assert.deepEqual(body, { error: 'Ticket inconnu' })
  }
})
