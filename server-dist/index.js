"use strict";
var import_env = require("./config/env");
var import_app = require("./app");
var import_prisma = require("./lib/prisma");
var import_scanner = require("./jobs/scanner");
async function main() {
  await import_prisma.prisma.$connect();
  const app = (0, import_app.createApp)();
  const server = app.listen(import_env.env.PORT, () => console.log(`EmergencyPlus API listening on :${import_env.env.PORT} (${import_env.env.NODE_ENV}, TZ=${import_env.env.TZ})`));
  const timer = import_env.env.DISABLE_JOBS ? null : (0, import_scanner.startJobs)();
  const shutdown = async () => {
    if (timer) {
      clearInterval(timer.scan);
      clearInterval(timer.einv);
      clearInterval(timer.growth);
    }
    server.close();
    await import_prisma.prisma.$disconnect();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
