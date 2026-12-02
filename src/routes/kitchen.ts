import { Hono } from 'hono'
import type { DatabaseSync } from 'node:sqlite'
import { advanceTicket, listTickets } from '../domain/kitchen.ts'
import { isRejection } from '../rejection.ts'
import { parseId } from './body.ts'

export function kitchenRoutes(db: DatabaseSync): Hono {
  const routes = new Hono()

  routes.get('/kitchen/tickets', (c) => c.json(listTickets(db)))

  routes.post('/kitchen/tickets/:id/advance', (c) => {
    const id = parseId(c.req.param('id'))
    if (id === null) return c.json({ error: 'Ticket inconnu' }, 404)
    const ticket = advanceTicket(db, id)
    if (isRejection(ticket)) return c.json({ error: ticket.error }, ticket.status)
    return c.json(ticket)
  })

  return routes
}
