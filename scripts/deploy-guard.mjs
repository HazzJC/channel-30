import { readFileSync } from "node:fs";
import { parse } from "jsonc-parser";
const errors = [];
const config = parse(readFileSync("wrangler.jsonc", "utf8"), errors, {
  allowTrailingComma: true,
});
if (errors.length)
  throw new Error("The Wrangler configuration contains invalid JSONC.");
if (config.vars.DEV_DEMO !== "false")
  throw new Error("Production must disable simulated clips.");
if (
  config.d1_databases[0].database_id === "00000000-0000-0000-0000-000000000000"
)
  throw new Error("Set the real D1 database ID before deployment.");
if (
  config.vars.ALLOWED_ORIGINS.split(",").some(
    (origin) => !/https:\/\//.test(origin),
  )
)
  throw new Error("Set HTTPS production frontend origins before deployment.");
console.log("Production configuration checks passed.");
