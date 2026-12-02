import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  adminHeaders,
  createInventoryItem,
  createProduct,
  createStore,
  createWarehouse,
  placeOrder,
  Store,
} from "./helpers"

jest.setTimeout(120000)

/**
 * FOLLOW-UP (issue item 3). Two variants share one inventory item (a 2-pack
 * and a 3-pack). Each warehouse has 4 units: each line item fits on its own
 * (2 <= 4 and 3 <= 4), but the two together (5) do not fit in either single
 * warehouse. 8 units are available in total, so the order is fulfillable.
 *
 * `prepareConfirmInventoryInput` checks each line item against the full
 * availability, so both line items get the same candidate locations and the
 * step reserves both in the same one. The inventory module validates every
 * reservation of a bulk call against the level as it was before the call, so
 * the order completes and the location ends up with more reserved than stocked.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    describe("two line items sharing an inventory item", () => {
      it("does not reserve more than a warehouse has in stock", async () => {
        const store: Store = await createStore({
          api,
          container: getContainer(),
        })

        const warehouseA = await createWarehouse(store, "Warehouse A")
        const warehouseB = await createWarehouse(store, "Warehouse B")

        const bottles = await createInventoryItem(store, "BOTTLE", {
          [warehouseA.stockLocation.id]: 4,
          [warehouseB.stockLocation.id]: 4,
        })

        const product = await createProduct(store, "Bottles", [
          {
            sku: "2-PACK",
            inventory_item_id: bottles.id,
            required_quantity: 2,
          },
          {
            sku: "3-PACK",
            inventory_item_id: bottles.id,
            required_quantity: 3,
          },
        ])

        const response = await placeOrder(store, {
          items: [
            { variant_id: product.variants[0].id, quantity: 1 },
            { variant_id: product.variants[1].id, quantity: 1 },
          ],
          shippingOptionId: warehouseA.shippingOption.id,
        })

        expect(response.data.type).toEqual("order")

        const { inventory_item } = (
          await api.get(
            `/admin/inventory-items/${bottles.id}?fields=*location_levels`,
            adminHeaders
          )
        ).data

        // Reserved vs. stocked quantity per warehouse. A warehouse with 4 in
        // stock must not have 5 reserved.
        const overReserved = inventory_item.location_levels
          .filter((level) => Number(level.reserved_quantity) > Number(level.stocked_quantity))
          .map(
            (level) =>
              `${
                level.location_id === warehouseA.stockLocation.id
                  ? warehouseA.name
                  : warehouseB.name
              }: ${level.reserved_quantity} reserved, ${level.stocked_quantity} stocked`
          )

        expect(overReserved).toEqual([])
      })
    })
  },
})
