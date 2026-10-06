import { existsSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
if (!existsSync(".dev.vars"))
  writeFileSync(
    ".dev.vars",
    `GUEST_SECRET=${randomBytes(32).toString("hex")}\nCOLLECTOR_SECRET=${randomBytes(32).toString("hex")}\nDEV_DEMO=true\nALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173\nYOUTUBE_API_KEY=\n`,
  );
console.log(
  "Local configuration ready. Run npm run db:local, then npm run dev. No secrets were printed.",
);
