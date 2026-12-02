export type Line = {
  id: number
  dish: string
  quantity: number
  note: string | null
  struck?: boolean
  mark?: string | null // texte court affiché à côté de la ligne
  contains?: string[] // parmi les allergies déclarées de la table, celles que le plat contient ; absent si aucune
  traces?: string[] // parmi les allergies déclarées de la table, celles dont le plat peut contenir des traces (hors contains) ; absent si aucune
}

export type Banner = { level: 'alert' | 'info'; text: string }

export type TicketStatus = 'todo' | 'in-progress' | 'ready' | 'served'

export type Ticket = {
  id: number
  number: number // numéro d'envoi
  table: number
  status: TicketStatus
  allergies?: string[] // déclarées sur la commande de la table, lues à chaque demande ; absent si aucune
  lines: Line[]
  banner?: Banner | null
}

export type BoardLine = { dishId: number; dish: string; remaining: number; soldOut: boolean }

// GET  /api/kitchen/tickets                   → Ticket[], dans l'ordre d'affichage ; jamais de ticket « served »
// POST /api/kitchen/tickets/:id/advance       → Ticket, ou 404 / 409 { error: string }
// POST /api/kitchen/tickets/:id/seen          → Ticket, ou 404 / 409 { error: string }
// GET  /api/kitchen/board                     → BoardLine[]
// POST /api/kitchen/board/:dishId/sell-out    → BoardLine[], ou 404 / 409 { error: string }
