import {
  ApiKeyType,
  ContainerRegistrationKeys,
  generateJwtToken,
  Modules,
  PUBLISHABLE_KEY_HEADER,
  ProductStatus,
} from "@medusajs/framework/utils"

export const adminHeaders = {
  headers: { "x-medusa-access-token": "test_token" } as Record<string, string>,
}

export const shippingAddress = {
  address_1: "1 Test Street",
  city: "San Francisco",
  country_code: "us",
  province: "CA",
  postal_code: "94016",
}

/** Creates an admin user and puts its token on `adminHeaders`. */
export const createAdminUser = async (container) => {
  const userModule = container.resolve(Modules.USER)
  const authModule = container.resolve(Modules.AUTH)

  const user = await userModule.createUsers({
    first_name: "Admin",
    last_name: "User",
    email: "admin@medusa.js",
  })

  // Registers through the emailpass provider, which hashes the password.
  const { success, authIdentity, error } = await authModule.register(
    "emailpass",
    { body: { email: "admin@medusa.js", password: "somepassword" } } as any
  )
  if (!success) {
    throw new Error(`Could not register the admin identity: ${error}`)
  }

  await authModule.updateAuthIdentities({
    id: authIdentity.id,
    app_metadata: { user_id: user.id },
  })

  const { jwtSecret, jwtOptions } = container.resolve(
    ContainerRegistrationKeys.CONFIG_MODULE
  ).projectConfig.http

  adminHeaders.headers["authorization"] = `Bearer ${generateJwtToken(
    {
      actor_id: user.id,
      actor_type: "user",
      auth_identity_id: authIdentity.id,
      auth_provider: "emailpass",
      app_metadata: { user: user.id },
    },
    { secret: jwtSecret, expiresIn: "1d", jwtOptions }
  )}`
}

export type Store = Awaited<ReturnType<typeof createStore>>

/** A region, a sales channel, a shipping profile and store API headers. */
export const createStore = async ({ api, container }) => {
  await createAdminUser(container)

  const apiKey = await container
    .resolve(Modules.API_KEY)
    .createApiKeys({
      title: "repro key",
      type: ApiKeyType.PUBLISHABLE,
      created_by: "repro",
    })
  const storeHeaders = {
    headers: { [PUBLISHABLE_KEY_HEADER]: apiKey.token },
  }

  const shippingProfile = (
    await api.post(
      "/admin/shipping-profiles",
      { name: "default", type: "default" },
      adminHeaders
    )
  ).data.shipping_profile

  const region = (
    await api.post(
      "/admin/regions",
      {
        name: "US",
        currency_code: "usd",
        countries: ["us"],
        payment_providers: ["pp_system_default"],
      },
      adminHeaders
    )
  ).data.region

  const salesChannel = (
    await api.post(
      "/admin/sales-channels",
      { name: "Webshop" },
      adminHeaders
    )
  ).data.sales_channel

  return { api, storeHeaders, shippingProfile, region, salesChannel }
}

/**
 * A stock location linked to the sales channel, plus a shipping option that
 * ships from it (shipping option -> service zone -> fulfillment set -> stock
 * location).
 */
export const createWarehouse = async (store: Store, name: string) => {
  const { api, shippingProfile, salesChannel } = store

  const stockLocation = (
    await api.post("/admin/stock-locations", { name }, adminHeaders)
  ).data.stock_location

  await api.post(
    `/admin/stock-locations/${stockLocation.id}/sales-channels`,
    { add: [salesChannel.id] },
    adminHeaders
  )

  const fulfillmentSets = (
    await api.post(
      `/admin/stock-locations/${stockLocation.id}/fulfillment-sets?fields=*fulfillment_sets`,
      { name: `${name} fulfillment`, type: "shipping" },
      adminHeaders
    )
  ).data.stock_location.fulfillment_sets

  const fulfillmentSet = (
    await api.post(
      `/admin/fulfillment-sets/${fulfillmentSets[0].id}/service-zones`,
      {
        name: `${name} zone`,
        geo_zones: [{ type: "country", country_code: "us" }],
      },
      adminHeaders
    )
  ).data.fulfillment_set

  await api.post(
    `/admin/stock-locations/${stockLocation.id}/fulfillment-providers`,
    { add: ["manual_manual"] },
    adminHeaders
  )

  const shippingOption = (
    await api.post(
      "/admin/shipping-options",
      {
        name: `Ship from ${name}`,
        service_zone_id: fulfillmentSet.service_zones[0].id,
        shipping_profile_id: shippingProfile.id,
        provider_id: "manual_manual",
        price_type: "flat",
        type: { label: "Standard", description: "Standard", code: "standard" },
        prices: [{ currency_code: "usd", amount: 1000 }],
        rules: [
          { attribute: "enabled_in_store", value: "true", operator: "eq" },
          { attribute: "is_return", value: "false", operator: "eq" },
        ],
      },
      adminHeaders
    )
  ).data.shipping_option

  return { name, stockLocation, shippingOption }
}

export type Warehouse = Awaited<ReturnType<typeof createWarehouse>>

/** An inventory item with `stocked_quantity` per location id. */
export const createInventoryItem = async (
  store: Store,
  sku: string,
  stock: Record<string, number>
) => {
  const { api } = store

  const inventoryItem = (
    await api.post("/admin/inventory-items", { sku }, adminHeaders)
  ).data.inventory_item

  for (const [location_id, stocked_quantity] of Object.entries(stock)) {
    await api.post(
      `/admin/inventory-items/${inventoryItem.id}/location-levels`,
      { location_id, stocked_quantity },
      adminHeaders
    )
  }

  return inventoryItem
}

export type VariantInput = {
  sku: string
  inventory_item_id: string
  required_quantity?: number
  allow_backorder?: boolean
}

/** A published product in the sales channel whose variants manage inventory. */
export const createProduct = async (
  store: Store,
  title: string,
  variants: VariantInput[]
) => {
  const { api, shippingProfile, salesChannel } = store

  return (
    await api.post(
      "/admin/products",
      {
        title,
        status: ProductStatus.PUBLISHED,
        shipping_profile_id: shippingProfile.id,
        sales_channels: [{ id: salesChannel.id }],
        options: [{ title: "Variant", values: variants.map((v) => v.sku) }],
        variants: variants.map((variant) => ({
          title: variant.sku,
          sku: variant.sku,
          manage_inventory: true,
          allow_backorder: variant.allow_backorder ?? false,
          options: { Variant: variant.sku },
          inventory_items: [
            {
              inventory_item_id: variant.inventory_item_id,
              required_quantity: variant.required_quantity ?? 1,
            },
          ],
          prices: [{ currency_code: "usd", amount: 1000 }],
        })),
      },
      adminHeaders
    )
  ).data.product
}

export const createCart = async (
  store: Store,
  items: { variant_id: string; quantity: number }[]
) => {
  const { api, storeHeaders, region, salesChannel } = store

  return (
    await api.post(
      "/store/carts",
      {
        currency_code: "usd",
        region_id: region.id,
        sales_channel_id: salesChannel.id,
        shipping_address: shippingAddress,
        email: "customer@example.com",
        items,
      },
      storeHeaders
    )
  ).data.cart
}

/** Selects the shipping option, pays and completes the cart. */
export const completeCart = async (
  store: Store,
  cart: { id: string },
  shippingOptionId: string
) => {
  const { api, storeHeaders } = store

  await api.post(
    `/store/carts/${cart.id}/shipping-methods`,
    { option_id: shippingOptionId },
    storeHeaders
  )

  const paymentCollection = (
    await api.post(
      "/store/payment-collections",
      { cart_id: cart.id },
      storeHeaders
    )
  ).data.payment_collection

  await api.post(
    `/store/payment-collections/${paymentCollection.id}/payment-sessions`,
    { provider_id: "pp_system_default" },
    storeHeaders
  )

  return await api.post(`/store/carts/${cart.id}/complete`, {}, storeHeaders)
}

/** Creates a cart for the items and completes it with the shipping option. */
export const placeOrder = async (
  store: Store,
  {
    items,
    shippingOptionId,
  }: {
    items: { variant_id: string; quantity: number }[]
    shippingOptionId: string
  }
) => completeCart(store, await createCart(store, items), shippingOptionId)

/** Reservations created for the given order line items. */
export const listReservations = async (
  store: Store,
  lineItemIds: string[]
) => {
  const { reservations } = (
    await store.api.get(
      `/admin/reservations?${lineItemIds
        .map((id) => `line_item_id[]=${id}`)
        .join("&")}`,
      adminHeaders
    )
  ).data

  return reservations as {
    id: string
    line_item_id: string
    inventory_item_id: string
    location_id: string
    quantity: number
  }[]
}
