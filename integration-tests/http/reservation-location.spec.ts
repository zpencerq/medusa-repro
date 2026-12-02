import { medusaIntegrationTestRunner } from "@medusajs/test-utils";
import {
  createInventoryItem,
  createProduct,
  createStore,
  createWarehouse,
  listReservations,
  placeOrder,
  Store,
  Warehouse,
} from "./helpers";

jest.setTimeout(120000);

/**
 * Two warehouses are linked to the same sales channel and both stock the item.
 * Each has a shipping option that ships from it. The order's reservation should
 * be created at the stock location of the shipping option the customer chose.
 *
 * `reserveInventoryStep` reserves at `location_ids[0]`, a list built from every
 * stock location on the sales channel, so the choice of shipping option is
 * ignored and at least one of the two orders is reserved at the wrong warehouse.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    describe("reservation location vs. selected shipping option", () => {
      let store: Store;
      let warehouseA: Warehouse;
      let warehouseB: Warehouse;
      let variantId: string;

      beforeAll(async () => {
        store = await createStore({ api, container: getContainer() });

        warehouseA = await createWarehouse(store, "Warehouse A");
        warehouseB = await createWarehouse(store, "Warehouse B");

        const inventoryItem = await createInventoryItem(store, "WIDGET", {
          [warehouseA.stockLocation.id]: 10,
          [warehouseB.stockLocation.id]: 10,
        });

        const product = await createProduct(store, "Widget", [
          { sku: "WIDGET", inventory_item_id: inventoryItem.id },
        ]);
        variantId = product.variants[0].id;
      });

      it("reserves at Warehouse A when the order ships from Warehouse A", async () => {
        const response = await placeOrder(store, {
          items: [{ variant_id: variantId, quantity: 1 }],
          shippingOptionId: warehouseA.shippingOption.id,
        });

        expect(response.data.type).toEqual("order");

        const [reservation] = await listReservations(store, [response.data.order.items[0].id]);
        const reservedAt = [warehouseA, warehouseB].find(
          (w) => w.stockLocation.id === reservation.location_id,
        )?.name;

        expect(reservedAt).toEqual("Warehouse A");
      });

      it("reserves at Warehouse B when the order ships from Warehouse B", async () => {
        const response = await placeOrder(store, {
          items: [{ variant_id: variantId, quantity: 1 }],
          shippingOptionId: warehouseB.shippingOption.id,
        });

        expect(response.data.type).toEqual("order");

        const [reservation] = await listReservations(store, [response.data.order.items[0].id]);
        const reservedAt = [warehouseA, warehouseB].find(
          (w) => w.stockLocation.id === reservation.location_id,
        )?.name;

        expect(reservedAt).toEqual("Warehouse B");
      });
    });
  },
});
