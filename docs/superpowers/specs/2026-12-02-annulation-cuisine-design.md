# Annulation d'une ligne envoyée en cuisine — conception

Date : 2026-12-02. Défi 2 de la formation, « Le client change d'avis ».

## Intention

« Les clients changent d'avis. Débrouillez-vous pour que ça ne mette pas le bazar en cuisine. »

Aujourd'hui, la caisse (`fourchette-pos`, écran « Commande », bouton « Annuler la ligne ») peut annuler n'importe quelle ligne déjà envoyée, quel que soit l'avancement en cuisine. L'écran cuisine retire alors la ligne sans rien dire, même si le plat est en train d'être préparé.

La règle voulue : **une ligne envoyée peut être annulée tant que la cuisine n'a pas commencé son ticket. Dès que le ticket est commencé, l'annulation n'est plus accessible dans la caisse.**

## Objectifs

- Une ligne envoyée dont le ticket est « À faire » (`todo`) s'annule depuis la caisse. Elle disparaît du ticket à l'écran cuisine ; un ticket dont toutes les lignes cuisine sont annulées disparaît de l'écran.
- Dès que le ticket est `in-progress`, `ready` ou `served`, la caisse n'affiche plus « Annuler la ligne » pour cette ligne et dit pourquoi, à la place du bouton.
- L'API refuse elle aussi l'annulation dans ce cas (409), pour qu'une caisse affichant un état périmé ne puisse pas passer outre.

## Non-objectifs

- Rien de nouveau à l'écran cuisine pour l'annulation : pas de ligne barrée, pas de mention, pas de bandeau, pas de route `/seen` (décidé : la ligne disparaît, comme aujourd'hui).
- « Modifier la note » reste disponible sur les lignes envoyées, même ticket commencé. *(Mon choix : hors du sujet demandé.)*
- Pas de rechargement périodique de l'écran « Commande » de la caisse. *(Mon choix : le refus de l'API couvre le cas d'un écran périmé.)*
- Les routes `/kitchen/board` et `/kitchen/board/:dishId/sell-out` du contrat (501) sont hors sujet.

## Anti-objectifs

- Une ligne qui disparaît d'un ticket que la cuisine a commencé : c'est précisément ce qu'on veut empêcher.
- Une caisse qui laisse annuler sur la foi d'une information périmée sans que l'API ne bloque.

## Contraintes

- **Base de l'API : la branche de départ `challenge-2-start`** publiée par le formateur sur `upstream` (choix de l'utilisateur). Elle contient sa propre version du défi 1 : table `tickets` (id, `dispatch_number`, `status` parmi `todo` / `in-progress` / `ready` / `served`, `seen`), `src/domain/tickets.ts`, statut `served` après `ready` (un ticket servi ne figure plus dans `GET /api/kitchen/tickets`), et un contrat `contract/ticket.ts` enrichi (`Line.struck?`, `Line.mark?`, `Ticket.banner?`, `BoardLine`, routes `/seen` et `/board` en 501). Son `cancelLine` (`src/domain/orders.ts`) est inchangé : une ligne envoyée est toujours annulable (`cancelled = 1`), et `tickets.ts` exclut déjà les lignes annulées.
- `fourchette-kitchen` et `fourchette-pos` n'ont pas de branche de départ pour ce défi : seulement `main`.
- Les tests de `challenge-2-start` comparent les tickets champ par champ (`{ id, number, table, status, lines: [{ id, dish, quantity, note }] }`). Tout champ ajouté au contrat doit être facultatif et **absent** quand il est vide.
- Le format des commandes (`GET /api/orders/:id`, type `Order` / `OrderLine`) ne change pas (conséquence de l'approche choisie).
- Conventions existantes : Hono + `node:sqlite` en mémoire, React + shadcn/ui, tests `node --test`. « Terminé » veut dire `npm run verify` vert dans chaque dépôt touché.
- README : travailler sur une branche `feature/<nom>` partie de la branche de départ, la pousser sur le fork (`origin`), ouvrir la PR dans le fork vers la branche de départ.

## Approches considérées

- **A. L'API décide.** Chaque ligne de commande reçoit un champ `cancellable` calculé par l'API ; l'annulation applique la même règle. Règle à un seul endroit, pas d'appel en plus ; mais un champ de plus dans les commandes.
- **B. Via les tickets — choisie par l'utilisateur.** La caisse charge aussi `GET /api/kitchen/tickets` et retrouve l'état du ticket de chaque ligne par son identifiant ; l'API applique la règle de son côté au moment d'annuler. Le format des commandes ne bouge pas ; la règle existe à deux endroits (caisse pour l'affichage, API pour la décision).
- **C. Écartée.** Garder le bouton et compter sur le refus de l'API : contraire à « pas accessible dans l'interface de la salle ».

## Partie 1 — Remettre le défi 1 sur `challenge-2-start` (prérequis)

Sans cette partie, l'écran cuisine actuel (branche `feature/ecran-cuisine`) ne fonctionne pas avec l'API de `challenge-2-start` : il lit `ticket.allergies` sans condition et ne connaît pas l'étape `served`.

### API

- Partir de `challenge-2-start` et garder l'implémentation du formateur (table `tickets`, `tickets.ts`, étape `served`). Notre version du défi 1 (`src/domain/kitchen.ts`, colonne `status` sur `dispatches`, branche `feature/ecran-cuisine`) n'est pas reprise.
- Reporter nos allergies dans `tickets.ts` et le contrat, en champs facultatifs :
  - `Ticket.allergies?: string[]` — les allergies déclarées sur la commande, lues à chaque demande ; présent seulement si non vide.
  - `Line.contains?: string[]` — parmi les allergies déclarées, celles que le plat contient (`dishes.contains`) ; présent seulement si non vide.
  - `Line.traces?: string[]` — parmi les allergies déclarées, celles dont le plat peut contenir des traces (`dishes.traces`), sans celles déjà dans `contains` ; présent seulement si non vide.
  - Même calcul que le commit `869d4e8` de `feature/ecran-cuisine` (fichier `src/domain/kitchen.ts`), à adapter à la structure de `tickets.ts`.
- Tests : reprendre nos cas d'allergies (ticket avec allergies, allergie déclarée après l'envoi, plat qui contient / traces seules / les deux) en vérifiant que les champs sont absents quand il n'y a rien à signaler. Les tests existants de `challenge-2-start` restent verts sans modification.

### Écran cuisine

- `src/contract.ts` devient une copie exacte de `contract/ticket.ts` de l'API (contrat du formateur + nos trois champs facultatifs).
- La colonne « Prêt » a maintenant une flèche, libellée « Marquer servi », qui appelle `advance` : le ticket passe à `served` et quitte l'écran au rechargement suivant. Les trois colonnes ont donc une action.
- `allergies`, `contains` et `traces` absents sont traités comme vides (pas de bandeau, pas d'avertissement).
- L'identifiant d'un ticket (`id`) n'est plus le numéro d'envoi (`number`) : l'écran utilise déjà `id` pour avancer et `number` pour l'affichage ; les tests et données d'exemple doivent refléter la différence.
- Le reste (colonnes, rechargement toutes les 5 s, style) ne change pas.

## Partie 2 — L'annulation

### La règle

Pour une ligne d'une commande ouverte :

| Ligne | Annulable ? |
|---|---|
| brouillon (`draft`) | oui — supprimée, comme aujourd'hui |
| déjà annulée (`cancelled`) | pas de bouton ; l'API reste sans effet (200), comme aujourd'hui |
| envoyée, plat du poste bar (boissons) | oui, comme aujourd'hui *(mon choix : le bar n'a pas de suivi, la règle concerne la cuisine)* |
| envoyée, plat du poste cuisine | oui **si et seulement si** le ticket de son envoi est `todo` |

### API (`fourchette-api`)

- `cancelLine` (`src/domain/orders.ts`) : pour une ligne envoyée dont le plat est du poste cuisine (`categories.station = 'kitchen'`) et dont le ticket (`tickets.dispatch_number = lines.dispatch`) n'est pas `todo`, répondre **409 « La cuisine a déjà commencé ce plat »** sans rien modifier.
- Ordre des contrôles inchangé avant la nouvelle règle : commande encaissée (409 existant), ligne inconnue (404), ligne déjà annulée (200 sans effet). La nouvelle règle vient ensuite.
- Aucun changement de format de réponse.
- Tests :
  - annuler une ligne cuisine d'un ticket `todo` : 200, la ligne disparaît du ticket ; si c'était la dernière ligne cuisine, le ticket disparaît de `GET /api/kitchen/tickets` ;
  - ticket `in-progress`, `ready`, puis `served` : 409 avec le message, la ligne reste envoyée et visible sur le ticket (sauf `served`, qui n'est plus listé) ;
  - une boisson d'un envoi dont le ticket est commencé reste annulable ;
  - les tests existants restent verts.

### Caisse (`fourchette-pos`, écran « Commande », `src/screens/Order.tsx`)

- Charger `GET /api/kitchen/tickets` en plus de la commande et de la carte, avec `useData` (rechargé au retour sur la fenêtre). Après chaque action (`act`), recharger aussi les tickets.
- Pour chaque ligne envoyée non annulée :
  - plat de catégorie `drink` (connue par la carte déjà chargée) : bouton « Annuler la ligne », comme aujourd'hui *(mon choix : la caisse considère `drink` comme le poste bar, conforme à `data/menu.sql` ; l'API n'expose pas les postes)* ;
  - sinon, chercher le ticket dont les lignes contiennent `line.id` :
    - ticket `todo` : bouton « Annuler la ligne » ;
    - ticket `in-progress` : pas de bouton, mention « En préparation · annulation impossible » ;
    - ticket `ready` : pas de bouton, mention « Prêt en cuisine · annulation impossible » ;
    - aucun ticket (le ticket est servi, donc absent de la liste) : pas de bouton, mention « Servi · annulation impossible ».
- Si la liste des tickets n'a pas pu être chargée, y compris quand un rechargement échoue après un chargement réussi : pas de bouton d'annulation pour les lignes envoyées du poste cuisine, mention « État de la cuisine indisponible ». *(Mon choix : prudence ; on ne se fie pas à une liste périmée ; les brouillons et boissons gardent leur bouton.)*
- Tant que la liste des tickets est en cours de premier chargement : pas de bouton d'annulation pour ces lignes, et pas de mention. *(Mon choix : évite un bouton qui apparaît puis disparaît.)*
- Si l'API refuse quand même (écran périmé) : le message de l'API s'affiche dans le bandeau d'erreur existant (`report`) et l'écran se recharge (déjà le cas dans `act`).
- « Modifier la note » ne change pas.

Esquisse d'une ligne non annulable :

```
2 × Soupe à l'oignon « retour d'expérience »      Envoyée n° 2
En préparation · annulation impossible
[Modifier la note]
```

## Branches et livraison

- **API** : créer `challenge-2-start` depuis `upstream/challenge-2-start` et la pousser sur le fork (README). Branche `feature/annulation-cuisine` depuis elle ; PR dans le fork vers `challenge-2-start`. Ce document y est commis sous `docs/superpowers/specs/`.
- **Cuisine** : branche `feature/annulation-cuisine` depuis `feature/ecran-cuisine` (PR ptripopo/fourchette-kitchen#1 encore ouverte) ; PR dans le fork vers `feature/ecran-cuisine`. *(Mon choix : PR empilée, pour ne montrer que la partie 1.)*
- **Caisse** : branche `feature/annulation-cuisine` depuis `main` ; PR dans le fork vers `main`.
- **Mode de travail (décidé par l'utilisateur) : directement dans ses dossiers**, sans copies séparées. Ses applications y tournent en `npm run dev` (API sur 3000 en `node --watch`, cuisine sur 5173, caisse sur 5174) :
  - chaque changement de branche ou modification de l'API la redémarre et remet ses données en mémoire à zéro ;
  - tant que les trois dossiers ne sont pas sur des branches compatibles, ses écrans peuvent planter (par exemple l'écran cuisine de `feature/ecran-cuisine` face à l'API de `challenge-2-start`) : enchaîner le passage de l'API et de la cuisine sur les nouvelles branches pour réduire ce moment ;
  - la vérification de bout en bout se fait sur ses instances (3000 / 5173 / 5174) ;
  - à la fin, les trois dossiers restent sur `feature/annulation-cuisine`.

## Laissé au constructeur

- Découpage interne, noms de fonctions, emplacement du type ticket côté caisse (copie du contrat ou sous-ensemble dans `src/types.ts`), structure des tests.
- Réactiver ou non le test « the dispatches of a long service stay in number order » encore marqué `skip` dans `test/bill.test.ts` de `challenge-2-start`.

## À décider plus tard (par l'utilisateur)

- Le sort de la PR ptripopo/fourchette-api#1 (notre défi 1 sur `main`), redondante avec `challenge-2-start`.

## Vérification

- `npm run verify` vert dans les trois dépôts.
- De bout en bout : envoyer une soupe et une boisson ; annuler la soupe tant que le ticket est « À faire » → elle disparaît de l'écran cuisine. Envoyer un autre plat, le passer « En cours » en cuisine → la caisse remplace le bouton par « En préparation · annulation impossible » ; la boisson reste annulable. Avec un écran caisse périmé, cliquer « Annuler la ligne » → bandeau « La cuisine a déjà commencé ce plat ».
