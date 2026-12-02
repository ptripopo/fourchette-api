import type { DatabaseSync } from 'node:sqlite'
import type { Ticket, TicketStatus } from '../../contract/ticket.ts'
import { isRejection, reject } from '../rejection.ts'
import type { Rejection } from '../rejection.ts'

const NEXT: Record<TicketStatus, TicketStatus | null> = {
  todo: 'in-progress',
  'in-progress': 'ready',
  ready: null,
}

type TicketRow = {
  number: number
  table_number: number
  status: TicketStatus
  allergies: string
  line_id: number
  dish: string
  quantity: number
  note: string | null
  contains: string
  traces: string
}

// Un ticket est un envoi vu par la cuisine : seules ses lignes du poste cuisine, non annulées.
// Un envoi qui n'en a aucune (boissons seules, tout annulé) ne la concerne pas.
const TICKET_ROWS = `
  SELECT dispatches.number, orders.table_number, dispatches.status, orders.allergies,
         lines.id AS line_id, dishes.name AS dish, lines.quantity, lines.note, dishes.contains, dishes.traces
  FROM dispatches
  JOIN orders ON orders.id = dispatches.order_id
  JOIN lines ON lines.dispatch = dispatches.number AND lines.cancelled = 0
  JOIN dishes ON dishes.id = lines.dish_id
  JOIN categories ON categories.name = dishes.category AND categories.station = 'kitchen'`

function toTickets(rows: TicketRow[]): Ticket[] {
  const tickets: Ticket[] = []
  for (const row of rows) {
    let ticket = tickets.at(-1)
    if (ticket?.number !== row.number) {
      ticket = {
        id: row.number,
        number: row.number,
        table: row.table_number,
        status: row.status,
        allergies: JSON.parse(row.allergies) as string[],
        lines: [],
      }
      tickets.push(ticket)
    }
    // Seules comptent les allergies de la table : un plat qui en contient une n'est pas aussi signalé « traces ».
    const contains = JSON.parse(row.contains) as string[]
    const traces = JSON.parse(row.traces) as string[]
    const declaredContained = ticket.allergies.filter((allergy) => contains.includes(allergy))
    ticket.lines.push({
      id: row.line_id,
      dish: row.dish,
      quantity: row.quantity,
      note: row.note,
      contains: declaredContained,
      traces: ticket.allergies.filter((allergy) => traces.includes(allergy) && !declaredContained.includes(allergy)),
    })
  }
  return tickets
}

export function listTickets(db: DatabaseSync): Ticket[] {
  const rows = db.prepare(`${TICKET_ROWS} ORDER BY dispatches.number, lines.id`).all() as TicketRow[]
  return toTickets(rows)
}

function readTicket(db: DatabaseSync, id: number): Ticket | Rejection {
  const rows = db.prepare(`${TICKET_ROWS} WHERE dispatches.number = ? ORDER BY lines.id`).all(id) as TicketRow[]
  return toTickets(rows)[0] ?? reject(404, 'Ticket inconnu')
}

export function advanceTicket(db: DatabaseSync, id: number): Ticket | Rejection {
  const ticket = readTicket(db, id)
  if (isRejection(ticket)) return ticket
  const next = NEXT[ticket.status]
  if (next === null) return reject(409, 'Ticket déjà prêt')
  db.prepare('UPDATE dispatches SET status = ? WHERE number = ?').run(next, id)
  return { ...ticket, status: next }
}
