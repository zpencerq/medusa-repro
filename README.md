# Cart completion reserves inventory at an arbitrary stock location

Reproduction for a bug in `@medusajs/medusa` 2.23.1 (`@medusajs/core-flows`).

When a cart is completed, `reserveInventoryStep` creates the reservation at
`item.location_ids[0]`. That list is built by `prepareConfirmInventoryInput`
from **every stock location linked to the sales channel**; it is not related to
the shipping method the customer selected, and its order is not defined.

## Setup

- Node 20 or newer and a local PostgreSQL. The test runner creates and drops its
  own temporary databases. Connection settings are in `.env.test`
  (`DB_HOST`, `DB_USERNAME`, `DB_PASSWORD`).
- `npm install --legacy-peer-deps`

## The bug (this is the one to look at)

```bash
npm run test:integration:http
```

`integration-tests/http/reservation-location.spec.ts`: two warehouses on one
sales channel, both stocked with 10 units. Each has a shipping option that ships
from it. Completing a cart with the option for Warehouse B should reserve at
Warehouse B.

```
  ✓ reserves at Warehouse A when the order ships from Warehouse A
  ✕ reserves at Warehouse B when the order ships from Warehouse B
      Expected: "Warehouse B"
      Received: "Warehouse A"
```

One of the two always fails: both carts get the same candidate list, so the
selected shipping option has no effect. Which warehouse wins depends on the row
order of the query, so the passing and failing test can swap.

## Related behaviours (follow-ups)

Same root cause or same step. They are separate specs so they don't obscure the
main one:

```bash
npm run test:follow-ups
```

| Spec | What it shows | Observed on 2.23.1 |
| --- | --- | --- |
| `follow-up-backorder.spec.ts` | Item is out of stock everywhere and allows backorder. No location has availability, so the fallback list is used and `[0]` is again unrelated to the shipping option. | Backorder lands at Warehouse A when shipping from B |
| `follow-up-same-cart.spec.ts` | Two line items share one inventory item (2-pack and 3-pack). Each fits in a 4-unit warehouse alone, not together. Each line item is checked against the full availability, and the bulk reservation call validates every item against the level as it was before the call. | Order completes with `Warehouse A: 5 reserved, 4 stocked` (over-reserved) |
| `follow-up-split-stock.spec.ts` | 3 units requested, 2 in each warehouse. `confirmInventory` sums availability across locations (4 >= 3) so the item is accepted into the cart, but a reservation needs one location. | Completion fails with `400 not_allowed`: "Not enough stock available for item ... at location ..." |
| `follow-up-module-bulk-reservation.spec.ts` | Inventory module only (no cart, no HTTP). One `createReservationItems` call with two reservations (2 and 3) for an item with 4 in stock. Each fits alone; together they exceed the stock. Separate root cause from the location bug. | The call resolves and creates both reservations (5 reserved, 4 stocked); the same two reservations in separate calls are rejected |

`npm run test:all` runs everything. The "Connection Error: Connection ended
unexpectedly" lines at the end of a run come from the runner dropping its
temporary database and are unrelated.

## Where it happens

- `packages/core/core-flows/src/cart/utils/prepare-confirm-inventory-input.ts`:
  `stockLocationIds` is one set for the whole cart; `formatInventoryInput` then
  filters it per item (enough stock, else has a level, else all locations).
- `packages/core/core-flows/src/cart/steps/reserve-inventory.ts`:
  `location_id: item.location_ids[0]`.
- The same step is used by draft order conversion, claims, exchanges and order
  edits.

## Layout

```
integration-tests/http/helpers.ts                    store, warehouse (stock location + shipping option), product and cart helpers
integration-tests/http/reservation-location.spec.ts  the bug
integration-tests/http/follow-up-*.spec.ts           related behaviours
medusa-config.ts                                     default configuration, nothing specific to the bug
```
