# Annulation d'une ligne envoyée en cuisine — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remettre l'écran cuisine sur la branche de départ `challenge-2-start`, puis permettre d'annuler une ligne envoyée seulement tant que son ticket cuisine est « À faire ».

**Architecture:** L'API garde l'implémentation des tickets du formateur (`src/domain/tickets.ts`) ; on y ajoute nos allergies en champs facultatifs et une fonction `kitchenStarted` que `cancelLine` consulte pour refuser (409). La caisse charge `GET /api/kitchen/tickets` et décide de l'affichage du bouton avec une fonction pure `cancelState`. L'écran cuisine suit le contrat du formateur (étape `served`).

**Tech Stack:** Hono + `node:sqlite` (API), React 19 + Vite + shadcn/ui (cuisine, caisse), TypeScript exécuté par Node, tests `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-02-annulation-cuisine-design.md`

## Global Constraints

- Dossiers : `C:\Users\ptripodi\Desktop\Formation IA\fourchette-api`, `…\fourchette-kitchen`, `…\fourchette-pos`. On y travaille directement : l'utilisateur y fait tourner `npm run dev` (API 3000 en `node --watch`, cuisine 5173, caisse 5174). Chaque modification de l'API la redémarre et remet ses données à zéro.
- Branche de travail `feature/annulation-cuisine` dans les trois dépôts. API depuis `challenge-2-start` (= `upstream/challenge-2-start`), cuisine depuis `feature/ecran-cuisine`, caisse depuis `main`.
- Les tests existants de `challenge-2-start` ne sont pas modifiés et restent verts.
- Tout champ ajouté au contrat est facultatif et **absent** quand il est vide. `src/contract.ts` de la cuisine est une copie exacte de `contract/ticket.ts` de l'API.
- Le format de `GET /api/orders/:id` ne change pas.
- Message du refus : `La cuisine a déjà commencé ce plat` (HTTP 409).
- Mentions de la caisse, au caractère près : `En préparation · annulation impossible`, `Prêt en cuisine · annulation impossible`, `Servi · annulation impossible`, `État de la cuisine indisponible`.
- Libellé de l'action de la colonne « Prêt » : `Marquer servi`.
- « Terminé » = `npm run verify` vert dans chaque dépôt touché.
- Chaque commit se termine par la ligne `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

- Écran caisse périmé : la cuisine commence le ticket pendant que la commande est affichée ; le clic doit aboutir au bandeau `La cuisine a déjà commencé ce plat` puis à la disparition du bouton (API : Task 3 ; écran : Task 5).
- La liste des tickets échoue au rechargement après un premier chargement réussi (API redémarrée) : la caisse ne doit pas garder de bouton sur une liste périmée (test dans Task 4).
- Une ligne dont le plat n'est plus dans la carte chargée : traitée comme un plat cuisine, par prudence (test dans Task 4).
- Tickets sans aucun champ d'allergie (le cas de toutes les données de service) : l'écran cuisine n'affiche rien et ne plante pas (test dans Task 2).
- Réannuler une ligne déjà annulée après que le ticket a commencé : 200 sans effet, pas 409 (test dans Task 3).

---

### Task 1: API — base `challenge-2-start` et allergies sur les tickets

**Files:**
- Create: `fourchette-api/test/allergies.test.ts`
- Modify: `fourchette-api/contract/ticket.ts`, `fourchette-api/src/domain/tickets.ts`
- Add (copie depuis la racine `Formation IA`) : `fourchette-api/docs/superpowers/specs/2026-12-02-annulation-cuisine-design.md`, `fourchette-api/docs/superpowers/plans/2026-12-02-annulation-cuisine.md`

**Interfaces:**
- Produces (contrat) : `Line.contains?: string[]`, `Line.traces?: string[]`, `Ticket.allergies?: string[]`, chacun absent quand vide.
- Produces (interne) : `ticketLines(db: DatabaseSync, dispatchNumber: number, allergies: string[] = []): Line[]` ; `TICKET_SELECT` ramène aussi `orders.allergies`.

- [ ] **Step 1: Créer les branches et ranger les documents**

```bash
cd fourchette-api
git fetch upstream
git switch -c challenge-2-start upstream/challenge-2-start
git push -u origin challenge-2-start
git switch -c feature/annulation-cuisine
mkdir -p docs/superpowers/specs docs/superpowers/plans
cp ../docs/superpowers/specs/2026-12-02-annulation-cuisine-design.md docs/superpowers/specs/
cp ../docs/superpowers/plans/2026-12-02-annulation-cuisine.md docs/superpowers/plans/
git add docs && git commit -m "docs: design and plan for cancelling a dispatched line"
```

Expected : `git status -sb` affiche `## feature/annulation-cuisine`. L'écran cuisine de l'utilisateur plante désormais (il lit `ticket.allergies`) jusqu'à la fin de Task 2 : enchaîner.

- [ ] **Step 2: Écrire les tests qui échouent** dans `test/allergies.test.ts` (aides `open`, `add`, `send`, `tickets` comme dans `test/tickets.test.ts`). Plats : 6 Pad thaï (contient arachide, œuf ; traces poisson), 11 Fondant (contient lait ; traces arachide), 5 Entrecôte (rien).

```ts
test('no declared allergy: no allergy field on the ticket nor its lines', async () => {
  // table 4, plat 6, envoi
  const [ticket] = await tickets(app)
  assert.equal('allergies' in ticket!, false)
  assert.deepEqual(Object.keys(ticket!.lines[0]!).sort(), ['dish', 'id', 'note', 'quantity'])
})

test('a ticket carries its order allergies, even those declared after the dispatch', async () => {
  // table 4, PUT allergies ['arachide'], plat 6, envoi
  assert.deepEqual((await tickets(app))[0]?.allergies, ['arachide'])
  // PUT allergies ['arachide', 'lait']
  assert.deepEqual((await tickets(app))[0]?.allergies, ['arachide', 'lait'])
})

test('each line flags the declared allergies its dish contains, or may contain as traces', async () => {
  // table 4, PUT ['arachide'], plats 6, 11, 5, envoi
  const flags = async () => (await tickets(app))[0]?.lines.map((l) => [l.contains ?? null, l.traces ?? null])
  assert.deepEqual(await flags(), [[['arachide'], null], [null, ['arachide']], [null, null]])
  // PUT ['arachide', 'lait']
  assert.deepEqual(await flags(), [[['arachide'], null], [['lait'], ['arachide']], [null, null]])
})
```

- [ ] **Step 3: Vérifier l'échec**

Run: `node --test test/allergies.test.ts`
Expected: les deux derniers tests échouent (`allergies` / `contains` absents) ; le premier passe déjà.

- [ ] **Step 4: Implémenter** — dans `contract/ticket.ts`, ajouter les trois champs avec un commentaire chacun (« parmi les allergies déclarées de la table, … ; absent si aucune »). Dans `tickets.ts` : `TicketRow.allergies: string` (JSON), `orders.allergies` dans `TICKET_SELECT`, `dishes.contains` et `dishes.traces` dans la requête de `ticketLines`, qui reçoit les allergies de la commande ; `contains` = allergies déclarées présentes dans `dishes.contains` ; `traces` = celles présentes dans `dishes.traces` et pas dans `contains` ; n'ajouter la clé que si le tableau est non vide. `toTicket` n'ajoute `allergies` que si non vide. `createTicket` appelle `ticketLines` sans allergies (valeur par défaut).

- [ ] **Step 5: Vérifier**

Run: `npm run verify`
Expected: typecheck sans erreur, tous les tests verts (ceux du formateur inchangés + les 3 nouveaux).

- [ ] **Step 6: Commit**

```bash
git add contract/ticket.ts src/domain/tickets.ts test/allergies.test.ts
git commit -m "feat: tickets carry the table's allergies, as optional fields"
```

---

### Task 2: Écran cuisine — contrat du formateur et étape « Servi »

**Files:**
- Modify: `fourchette-kitchen/src/contract.ts`, `fourchette-kitchen/src/lib/kitchen.ts`, `fourchette-kitchen/src/lib/kitchen.test.ts`

**Interfaces:**
- Consumes: le contrat produit par Task 1 (`Ticket.allergies?`, `Line.contains?`, `Line.traces?`, `TicketStatus` avec `'served'`).
- Produces: `COLUMNS[2].action === 'Marquer servi'` ; `allergyLabel(allergies: string[] = []): string | null` ; `lineWarning(line: Line): Warning | null` tolérant l'absence de `contains` / `traces`.

- [ ] **Step 1: Créer la branche**

```bash
cd fourchette-kitchen
git switch feature/ecran-cuisine
git switch -c feature/annulation-cuisine
```

- [ ] **Step 2: Copier le contrat** — `cp ../fourchette-api/contract/ticket.ts src/contract.ts`. Expected : `diff ../fourchette-api/contract/ticket.ts src/contract.ts` ne renvoie rien.

- [ ] **Step 3: Adapter les tests qui doivent échouer** dans `src/lib/kitchen.test.ts` : la fabrique `ticket()` ne met plus `allergies` et donne un `id` différent du numéro (`id: number + 100`) ; la fabrique `line()` accepte des champs absents.

```ts
test('three columns, each with its action', () => {
  assert.deepEqual(COLUMNS.map((c) => c.action), ['Passer en cours', 'Marquer prêt', 'Marquer servi'])
})

test('absent allergy fields mean nothing to show', () => {
  assert.equal(allergyLabel(undefined), null)
  assert.equal(lineWarning({ id: 1, dish: 'Fondant', quantity: 1, note: null }), null)
})
```

Remplacer l'ancien test « only the last has no action ». Garder les autres cas existants de `allergyLabel`, `lineWarning`, `inColumn` (ce dernier assertant sur `number`), `dishName`.

- [ ] **Step 4: Vérifier l'échec**

Run: `npm run typecheck`
Expected: erreurs de type dans `kitchen.ts` (`line.contains` possiblement indéfini), puis `npm test` en échec sur les deux nouveaux tests.

- [ ] **Step 5: Implémenter** dans `src/lib/kitchen.ts` : action `'Marquer servi'` pour `ready` ; paramètre par défaut `[]` pour `allergyLabel` ; `lineWarning` lit `line.contains ?? []` et `line.traces ?? []`. `TicketCard` et `Board` passent `ticket.allergies` tel quel ; aucune autre modification d'affichage.

- [ ] **Step 6: Vérifier**

Run: `npm run verify && npm run build`
Expected: typecheck sans erreur, tests verts, build réussi. Dans le navigateur (http://localhost:5173, l'API de l'utilisateur étant sur `feature/annulation-cuisine`) : le tableau s'affiche, la colonne « Prêt » a une flèche, un ticket servi disparaît au rechargement.

- [ ] **Step 7: Commit**

```bash
git add src/contract.ts src/lib/kitchen.ts src/lib/kitchen.test.ts
git commit -m "feat: follow the challenge 2 contract, with a Served step"
```

---

### Task 3: API — refuser l'annulation d'un plat que la cuisine a commencé

**Files:**
- Create: `fourchette-api/test/cancellation.test.ts`
- Modify: `fourchette-api/src/domain/tickets.ts`, `fourchette-api/src/domain/orders.ts` (`cancelLine`)

**Interfaces:**
- Produces: `kitchenStarted(db: DatabaseSync, lineId: number): boolean` dans `tickets.ts` — vrai si le plat de la ligne est du poste `kitchen` et que le ticket de son envoi (`tickets.dispatch_number = lines.dispatch`) n'est pas `todo` ; faux sinon (boisson, pas de ticket).
- Consumes: rien de Task 1/2.

- [ ] **Step 1: Écrire les tests qui échouent** dans `test/cancellation.test.ts`. Mise en place commune : table 1, plat 1 (soupe, ×2), plat 7 (blanquette), plat 15 (limonade), envoi → ticket 1, lignes 1, 2, 3.

```ts
test('a kitchen line of a todo ticket cancels and leaves the ticket', async () => {
  const { status, body } = await call<Order>(app, 'DELETE', '/api/orders/1/lines/1')
  assert.equal(status, 200)
  assert.equal(body.lines[0]?.status, 'cancelled')
  assert.deepEqual((await tickets(app))[0]?.lines.map((l) => l.id), [2])
})

test('cancelling the last kitchen line removes the ticket', async () => {
  // DELETE lignes 1 et 2
  assert.deepEqual(await tickets(app), [])
})

test('once the kitchen has started: 409, the line stays sent', async () => {
  for (const [steps, status] of [[1, 'in-progress'], [2, 'ready'], [3, 'served']] as const) {
    // nouvelle app, mise en place, `steps` appels à POST /api/kitchen/tickets/1/advance
    const refused = await call<ErrorBody>(app, 'DELETE', '/api/orders/1/lines/1')
    assert.equal(refused.status, 409, status)
    assert.deepEqual(refused.body, { error: 'La cuisine a déjà commencé ce plat' })
    assert.equal((await call<Order>(app, 'GET', '/api/orders/1')).body.lines[0]?.status, 'sent')
  }
})

test('a drink stays cancellable after the kitchen started', async () => {
  // 1 advance
  const { status, body } = await call<Order>(app, 'DELETE', '/api/orders/1/lines/3')
  assert.equal(status, 200)
  assert.equal(body.lines[2]?.status, 'cancelled')
})

test('cancelling again a line cancelled before the start has no effect', async () => {
  const first = await call<Order>(app, 'DELETE', '/api/orders/1/lines/1')
  // 1 advance
  const again = await call<Order>(app, 'DELETE', '/api/orders/1/lines/1')
  assert.equal(again.status, 200)
  assert.deepEqual(again.body, first.body)
})
```

- [ ] **Step 2: Vérifier l'échec**

Run: `node --test test/cancellation.test.ts`
Expected: « once the kitchen has started » échoue (200 au lieu de 409) ; les autres passent déjà.

- [ ] **Step 3: Implémenter** `kitchenStarted` dans `tickets.ts` (une requête : `lines` ⨝ `dishes` ⨝ `categories` filtré sur `station = 'kitchen'` ⨝ `tickets` sur le numéro d'envoi). Dans `cancelLine`, juste avant la mise à jour d'une ligne `sent`, renvoyer `reject(409, 'La cuisine a déjà commencé ce plat')` si `kitchenStarted(db, lineId)`. Les contrôles existants (commande encaissée, ligne inconnue, ligne déjà annulée) gardent leur ordre et passent avant.

- [ ] **Step 4: Vérifier**

Run: `npm run verify`
Expected: tout vert, dont les 5 nouveaux tests et `test/dispatches.test.ts` inchangé.

- [ ] **Step 5: Commit**

```bash
git add src/domain/tickets.ts src/domain/orders.ts test/cancellation.test.ts
git commit -m "feat: refuse to cancel a dish the kitchen has started"
```

---

### Task 4: Caisse — masquer l'annulation quand la cuisine a commencé

**Files:**
- Create: `fourchette-pos/src/lib/cancel.ts`, `fourchette-pos/src/lib/cancel.test.ts`
- Modify: `fourchette-pos/src/types.ts`, `fourchette-pos/src/screens/Order.tsx`

**Interfaces:**
- Consumes: `GET /api/kitchen/tickets` (contrat du formateur ; seuls `id`, `status`, `lines[].id` servent).
- Produces, dans `types.ts` : `TicketStatus = 'todo' | 'in-progress' | 'ready' | 'served'` ; `KitchenTicket = { id: number; status: TicketStatus; lines: { id: number }[] }`.
- Produces, dans `cancel.ts` : `type CancelState = { cancellable: true } | { cancellable: false; reason: string | null }` et `cancelState(line: OrderLine, menu: Dish[], kitchen: { tickets: KitchenTicket[] | null; error: string | null }): CancelState`.

- [ ] **Step 1: Créer la branche**

```bash
cd fourchette-pos
git switch -c feature/annulation-cuisine
```

- [ ] **Step 2: Écrire les tests qui échouent** dans `src/lib/cancel.test.ts`. Fabriques : `menu` avec le plat 1 (`starter`) et le plat 15 (`drink`) ; `line(status, dishId, id = 1)` ; `ticket(status, lineIds)`.

```ts
test('a draft is always cancellable; a cancelled line shows nothing', () => {
  assert.deepEqual(cancelState(line('draft', 1), menu, { tickets: null, error: 'x' }), { cancellable: true })
  assert.deepEqual(cancelState(line('cancelled', 1), menu, ok([])), { cancellable: false, reason: null })
})

test('a sent drink stays cancellable, whatever the kitchen', () => {
  assert.deepEqual(cancelState(line('sent', 15), menu, ok([ticket('ready', [1])])), { cancellable: true })
})

test('a sent dish follows its ticket', () => {
  const at = (status: TicketStatus) => cancelState(line('sent', 1), menu, ok([ticket(status, [1])]))
  assert.deepEqual(at('todo'), { cancellable: true })
  assert.deepEqual(at('in-progress'), { cancellable: false, reason: 'En préparation · annulation impossible' })
  assert.deepEqual(at('ready'), { cancellable: false, reason: 'Prêt en cuisine · annulation impossible' })
  assert.deepEqual(cancelState(line('sent', 1), menu, ok([])), { cancellable: false, reason: 'Servi · annulation impossible' })
})

test('unknown kitchen state: no button', () => {
  assert.deepEqual(cancelState(line('sent', 1), menu, { tickets: null, error: null }), { cancellable: false, reason: null })
  assert.deepEqual(
    cancelState(line('sent', 1), menu, { tickets: [ticket('todo', [1])], error: "L'API ne répond pas" }),
    { cancellable: false, reason: 'État de la cuisine indisponible' },
  )
})

test('a dish missing from the menu is treated as a kitchen dish', () => {
  assert.deepEqual(cancelState(line('sent', 99), menu, ok([])), { cancellable: false, reason: 'Servi · annulation impossible' })
})
```

(`ok(tickets)` = `{ tickets, error: null }`.)

- [ ] **Step 3: Vérifier l'échec**

Run: `node --test src/lib/cancel.test.ts`
Expected: échec à l'import (`cancel.ts` n'existe pas).

- [ ] **Step 4: Implémenter** les types dans `types.ts` et `cancelState` dans `cancel.ts`, dans l'ordre de décision des tests : annulée → brouillon → boisson (`category === 'drink'` dans la carte) → erreur de chargement → chargement en cours → ticket trouvé par `lines.some((l) => l.id === line.id)` → aucun ticket = servi.

- [ ] **Step 5: Vérifier les tests**

Run: `npm test`
Expected: tout vert.

- [ ] **Step 6: Brancher l'écran** `src/screens/Order.tsx` : `useData<KitchenTicket[]>('/api/kitchen/tickets')` appelé avec les autres hooks, avant les retours anticipés ; une erreur sur les tickets ne bloque pas l'écran (pas de `LoadError`). Dans `act`, après `await reload()`, recharger aussi les tickets. Pour chaque ligne non annulée : « Annuler la ligne » seulement si `cancellable` ; sinon, si `reason` n'est pas `null`, l'afficher sous la ligne en petit texte discret (`text-muted-foreground text-sm font-semibold`). « Modifier la note » ne change pas.

- [ ] **Step 7: Vérifier**

Run: `npm run verify`
Expected: typecheck sans erreur, tests verts.

- [ ] **Step 8: Commit**

```bash
git add src/types.ts src/lib/cancel.ts src/lib/cancel.test.ts src/screens/Order.tsx
git commit -m "feat: hide line cancellation once the kitchen has started"
```

---

### Task 5: Vérification de bout en bout sur les instances de l'utilisateur

**Files:** aucun.

- [ ] **Step 1: Contrôler les branches** — `git -C <dépôt> branch --show-current` affiche `feature/annulation-cuisine` pour les trois dépôts ; `npm run verify` vert dans les trois.

- [ ] **Step 2: Annulation autorisée** — dans la caisse (http://localhost:5174), table 8 : soupe à l'oignon, blanquette, limonade, « Envoyer en cuisine ». Annuler la soupe. Expected : dans la cuisine (http://localhost:5173), le ticket n'affiche plus que la blanquette au rechargement suivant (≤ 5 s).

- [ ] **Step 3: Annulation masquée** — dans la cuisine, passer ce ticket « En cours ». Revenir sur la caisse (le retour sur la fenêtre recharge). Expected : la blanquette affiche `En préparation · annulation impossible` à la place du bouton ; la limonade garde « Annuler la ligne ».

- [ ] **Step 4: Écran périmé** — envoyer un nouveau plat, laisser l'écran de la caisse ouvert sans le recharger, passer le ticket « En cours » depuis la cuisine (ou par `curl -X POST http://localhost:3000/api/kitchen/tickets/<id>/advance`), puis cliquer « Annuler la ligne » dans la caisse. Expected : bandeau `La cuisine a déjà commencé ce plat`, le bouton disparaît, la ligne reste sur le ticket cuisine.

- [ ] **Step 5: Console** — aucune erreur dans la console des deux écrans, hormis le 409 volontaire de l'étape 4.

Livraison (push, PR) ensuite avec superpowers:finishing-a-development-branch, selon la section « Branches et livraison » de la spec.
