import { defineConfig, loadEnv } from "@medusajs/framework/utils"

loadEnv(process.env.NODE_ENV || "development", process.cwd())

// Default Medusa configuration. Nothing here is specific to the bug: the
// integration test runner swaps in its own database. The default fulfillment
// provider is `manual_manual` and the default payment provider is
// `pp_system_default`.
module.exports = defineConfig({
  projectConfig: {
    databaseUrl: process.env.DATABASE_URL,
    http: {
      storeCors: "*",
      adminCors: "*",
      authCors: "*",
      jwtSecret: "supersecret",
      cookieSecret: "supersecret",
    },
  },
})
