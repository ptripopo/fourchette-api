export type Line = {
  id: number
  dish: string
  quantity: number
  note: string | null
  contains: string[] // parmi les allergies déclarées de la table, celles que le plat contient
  traces: string[] // parmi les allergies déclarées de la table, celles dont le plat peut contenir des traces
}

export type TicketStatus = 'todo' | 'in-progress' | 'ready'

export type Ticket = {
  id: number
  number: number // numéro d'envoi
  table: number
  status: TicketStatus
  allergies: string[] // déclarées sur la commande de la table, à jour à chaque lecture
  lines: Line[]
}

// GET  /api/kitchen/tickets              → Ticket[], dans l'ordre d'affichage
// POST /api/kitchen/tickets/:id/advance  → Ticket, ou 409 { error: string }
