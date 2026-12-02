import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules } from "@medusajs/framework/utils"
import {
  IInventoryService,
  IStockLocationService,
} from "@medusajs/framework/types"

jest.setTimeout(120000)

/**
 * FOLLOW-UP A. No cart, no HTTP: only the inventory module.
 *
 * `createReservationItems` validates each reservation of a bulk call against
 * the level as it was before the call, so two reservations that each fit, but
 * together exceed the stock, are both accepted.
 */
medusaIntegrationTestRunner({
  testSuite: ({ getContainer }) => {
    describe("inventory module: bulk createReservationItems", () => {
      const setup = async () => {
        const container = getContainer()
        const inventory: IInventoryService = container.resolve(
          Modules.INVENTORY,
        )
        const stockLocations: IStockLocationService = container.resolve(
          Modules.STOCK_LOCATION,
        )

        const location = await stockLocations.createStockLocations({
          name: "Warehouse A",
        })
        const item = await inventory.createInventoryItems({ sku: "BOTTLE" })
        await inventory.createInventoryLevels({
          inventory_item_id: item.id,
          location_id: location.id,
          stocked_quantity: 4,
        })

        return { inventory, item, location }
      }

      it("rejects a single reservation above the available stock (control)", async () => {
        const { inventory, item, location } = await setup()

        await expect(
          inventory.createReservationItems([
            {
              inventory_item_id: item.id,
              location_id: location.id,
              quantity: 5,
            },
          ]),
        ).rejects.toThrow(/Not enough stock available/)
      })

      it("rejects two reservations in one call that together exceed the stock", async () => {
        const { inventory, item, location } = await setup()

        // Each of 2 and 3 fits in 4 on its own; together they need 5.
        const attempt = inventory.createReservationItems([
          { inventory_item_id: item.id, location_id: location.id, quantity: 2 },
          { inventory_item_id: item.id, location_id: location.id, quantity: 3 },
        ])

        await expect(attempt).rejects.toThrow(/Not enough stock available/)
      })

      it("rejects the same two reservations made one call after the other (control)", async () => {
        const { inventory, item, location } = await setup()

        await inventory.createReservationItems([
          { inventory_item_id: item.id, location_id: location.id, quantity: 2 },
        ])

        await expect(
          inventory.createReservationItems([
            {
              inventory_item_id: item.id,
              location_id: location.id,
              quantity: 3,
            },
          ]),
        ).rejects.toThrow(/Not enough stock available/)
      })
    })
  },
})
