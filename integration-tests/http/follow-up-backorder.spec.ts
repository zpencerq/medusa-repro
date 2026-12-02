import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  createInventoryItem,
  createProduct,
  createStore,
  createWarehouse,
  listReservations,
  placeOrder,
  Store,
  Warehouse,
} from "./helpers"

jest.setTimeout(120000)

/**
 * FOLLOW-UP (issue item 2). Same setup as `reservation-location.spec.ts`, but
 * the item is out of stock at both warehouses and the variant allows backorder.
 * No location has availability, so `prepareConfirmInventoryInput` falls back to
 * the item's locations and the step reserves at `[0]` of that list: again
 * unrelated to the selected shipping option.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    describe("backorder reservation location vs. selected shipping option", () => {
      let store: Store
      let warehouseA: Warehouse
      let warehouseB: Warehouse
      let variantId: string

      beforeAll(async () => {
        store = await createStore({ api, container: getContainer() })

        warehouseA = await createWarehouse(store, "Warehouse A")
        warehouseB = await createWarehouse(store, "Warehouse B")

        const inventoryItem = await createInventoryItem(store, "BACKORDER", {
          [warehouseA.stockLocation.id]: 0,
          [warehouseB.stockLocation.id]: 0,
        })

        const product = await createProduct(store, "Backorder widget", [
          {
            sku: "BACKORDER",
            inventory_item_id: inventoryItem.id,
            allow_backorder: true,
          },
        ])
        variantId = product.variants[0].id
      })

      it("backorders at Warehouse A when the order ships from Warehouse A", async () => {
        const response = await placeOrder(store, {
          items: [{ variant_id: variantId, quantity: 1 }],
          shippingOptionId: warehouseA.shippingOption.id,
        })

        expect(response.data.type).toEqual("order")

        const [reservation] = await listReservations(store, [
          response.data.order.items[0].id,
        ])
        const reservedAt = [warehouseA, warehouseB].find(
          (w) => w.stockLocation.id === reservation.location_id
        )?.name

        expect(reservedAt).toEqual("Warehouse A")
      })

      it("backorders at Warehouse B when the order ships from Warehouse B", async () => {
        const response = await placeOrder(store, {
          items: [{ variant_id: variantId, quantity: 1 }],
          shippingOptionId: warehouseB.shippingOption.id,
        })

        expect(response.data.type).toEqual("order")

        const [reservation] = await listReservations(store, [
          response.data.order.items[0].id,
        ])
        const reservedAt = [warehouseA, warehouseB].find(
          (w) => w.stockLocation.id === reservation.location_id
        )?.name

        expect(reservedAt).toEqual("Warehouse B")
      })
    })
  },
})
