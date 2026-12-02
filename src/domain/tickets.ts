import type { DatabaseSync } from 'node:sqlite'
import type { Line, Ticket, TicketStatus } from '../../contract/ticket.ts'
import { reject } from '../rejection.ts'
import type { Rejection } from '../rejection.ts'

type TicketRow = {
  id: number
  dispatch_number: number
  table_number: number
  status: TicketStatus
  allergies: string // JSON
}

type LineRow = { id: number; dish: string; quantity: number; note: string | null; contains: string; traces: string }

const TICKET_SELECT = `
  SELECT tickets.id, tickets.dispatch_number, orders.table_number, tickets.status, orders.allergies
  FROM tickets
  JOIN dispatches ON dispatches.number = tickets.dispatch_number
  JOIN orders ON orders.id = dispatches.order_id`

export function nextStatus(status: TicketStatus): TicketStatus | null {
  if (status === 'todo') return 'in-progress'
  if (status === 'in-progress') return 'ready'
  if (status === 'ready') return 'served'
  return null
}

// Seules comptent les allergies déclarées par la table ; une clé n'apparaît que si elle a quelque chose à dire,
// pour que le ticket d'une table sans allergie garde exactement la forme du contrat de base.
function allergenFlags(allergies: string[], line: LineRow): Pick<Line, 'contains' | 'traces'> {
  const dishContains = JSON.parse(line.contains) as string[]
  const dishTraces = JSON.parse(line.traces) as string[]
  const contains = allergies.filter((allergy) => dishContains.includes(allergy))
  const traces = allergies.filter((allergy) => dishTraces.includes(allergy) && !contains.includes(allergy))
  return { ...(contains.length > 0 && { contains }), ...(traces.length > 0 && { traces }) }
}

function ticketLines(db: DatabaseSync, dispatchNumber: number, allergies: string[] = []): Line[] {
  const lines = db
    .prepare(
      `SELECT lines.id, dishes.name AS dish, lines.quantity, lines.note, dishes.contains, dishes.traces
       FROM lines
       JOIN dishes ON dishes.id = lines.dish_id
       JOIN categories ON categories.name = dishes.category
       WHERE lines.dispatch = ? AND lines.cancelled = 0 AND categories.station = 'kitchen'
       ORDER BY lines.id`,
    )
    .all(dispatchNumber) as LineRow[]
  return lines.map((line) => ({
    id: line.id,
    dish: line.dish,
    quantity: line.quantity,
    note: line.note,
    ...allergenFlags(allergies, line),
  }))
}

function toTicket(db: DatabaseSync, row: TicketRow): Ticket {
  const allergies = JSON.parse(row.allergies) as string[]
  return {
    id: row.id,
    number: row.dispatch_number,
    table: row.table_number,
    status: row.status,
    ...(allergies.length > 0 && { allergies }),
    lines: ticketLines(db, row.dispatch_number, allergies),
  }
}

// Vrai si la ligne est un plat de la cuisine dont le ticket n'est plus « À faire ». Une boisson, ou une ligne
// sans ticket, ne bloque jamais rien : le bar n'a pas de suivi.
export function kitchenStarted(db: DatabaseSync, lineId: number): boolean {
  const row = db
    .prepare(
      `SELECT tickets.status
       FROM lines
       JOIN dishes ON dishes.id = lines.dish_id
       JOIN categories ON categories.name = dishes.category AND categories.station = 'kitchen'
       JOIN tickets ON tickets.dispatch_number = lines.dispatch
       WHERE lines.id = ?`,
    )
    .get(lineId) as { status: TicketStatus } | undefined
  return row !== undefined && row.status !== 'todo'
}

export function createTicket(db: DatabaseSync, dispatchNumber: number): void {
  if (ticketLines(db, dispatchNumber).length === 0) return
  db.prepare('INSERT INTO tickets (dispatch_number) VALUES (?)').run(dispatchNumber)
}

export function createMissingTickets(db: DatabaseSync): void {
  const dispatches = db
    .prepare('SELECT number FROM dispatches WHERE number NOT IN (SELECT dispatch_number FROM tickets) ORDER BY number')
    .all() as { number: number }[]
  for (const dispatch of dispatches) createTicket(db, dispatch.number)
}

export function listTickets(db: DatabaseSync): Ticket[] {
  const rows = db
    .prepare(`${TICKET_SELECT} WHERE tickets.status <> 'served' ORDER BY tickets.dispatch_number`)
    .all() as TicketRow[]
  return rows.map((row) => toTicket(db, row)).filter((ticket) => ticket.lines.length > 0)
}

export function advanceTicket(db: DatabaseSync, id: number): Ticket | Rejection {
  const row = db.prepare(`${TICKET_SELECT} WHERE tickets.id = ?`).get(id) as TicketRow | undefined
  if (row === undefined) return reject(404, 'Ticket inconnu')
  const next = nextStatus(row.status)
  if (next === null) return reject(409, 'Ticket déjà servi')
  db.prepare('UPDATE tickets SET status = ? WHERE id = ?').run(next, id)
  return toTicket(db, { ...row, status: next })
}
