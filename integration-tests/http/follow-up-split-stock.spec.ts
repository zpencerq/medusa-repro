import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  completeCart,
  createCart,
  createInventoryItem,
  createProduct,
  createStore,
  createWarehouse,
  Store,
} from "./helpers"

jest.setTimeout(120000)

/**
 * FOLLOW-UP (issue item 4, arguably its own issue). The stock for one line item
 * is split across warehouses: 2 units in each, 3 requested.
 *
 * `confirmInventoryStep` calls `confirmInventory`, which sums availability
 * across all of the sales channel's locations (4 >= 3), so the item is accepted
 * into the cart. A reservation needs a single location, and neither has 3, so
 * completing the cart fails.
 *
 * The two checks should agree: a cart that was accepted should not be rejected
 * at completion, after the order has already been created and rolled back.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    describe("stock split across warehouses", () => {
      it("completes a cart whose item was accepted on the strength of stock split across warehouses", async () => {
        const store: Store = await createStore({
          api,
          container: getContainer(),
        })

        const warehouseA = await createWarehouse(store, "Warehouse A")
        const warehouseB = await createWarehouse(store, "Warehouse B")

        const item = await createInventoryItem(store, "SPLIT", {
          [warehouseA.stockLocation.id]: 2,
          [warehouseB.stockLocation.id]: 2,
        })

        const product = await createProduct(store, "Split widget", [
          { sku: "SPLIT", inventory_item_id: item.id },
        ])

        // The item is accepted into the cart: 4 units in total >= 3.
        const cart = await createCart(store, [
          { variant_id: product.variants[0].id, quantity: 3 },
        ])

        // Completing it should then work. It fails with: "Not enough stock
        // available for item ... at location ...".
        const response = await completeCart(
          store,
          cart,
          warehouseA.shippingOption.id
        ).catch((e) => e.response)

        expect({
          status: response.status,
          type: response.data.type,
          message: response.data.message,
        }).toEqual({ status: 200, type: "order", message: undefined })
      })
    })
  },
})
