import { defineConfig } from "drizzle-kit";

export default defineConfig({
  out: "./migrations/epoch-0002/forward",
  schema: "./db/schema.ts",
  dialect: "sqlite",
});
