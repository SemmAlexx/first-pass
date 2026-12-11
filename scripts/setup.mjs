import { existsSync, writeFileSync, mkdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
process.umask(0o077);
mkdirSync(".artifacts", { recursive: true, mode: 0o700 });
if (!existsSync(".env"))
  writeFileSync(
    ".env",
    "ROWPORT_DB_PASSWORD=" + randomBytes(24).toString("base64url") + "\n",
    { mode: 0o600, flag: "wx" },
  );
console.log(
  "Private local database configuration is ready; credentials were not printed.",
);
