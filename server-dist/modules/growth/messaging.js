"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var messaging_exports = {};
__export(messaging_exports, {
  sendInConversation: () => sendInConversation,
  windowOpen: () => windowOpen
});
module.exports = __toCommonJS(messaging_exports);
var import_prisma = require("../../lib/prisma");
var import_connections = require("./connections");
var import_engine = require("./engine");
async function sendInConversation(conv, o) {
  const c = await (0, import_connections.loadConnections)();
  const r = await (0, import_engine.engineCall)(c, "POST", "/sync/send", { conversationId: conv.engineId, text: o.text, template: o.template, author: o.author, staffName: o.staffName, ref: o.ref });
  const m = r.message;
  if (!m) return null;
  const at = new Date(m.at);
  const saved = await import_prisma.prisma.growthMessage.upsert({
    where: { engineId: m.id },
    create: { conversationId: conv.id, engineId: m.id, direction: "OUT", author: m.author, type: m.type, body: m.body, status: m.status, userId: o.userId ?? null, at, meta: { by: o.staffName ?? null } },
    update: { userId: o.userId ?? null }
  });
  await import_prisma.prisma.growthConversation.update({ where: { id: conv.id }, data: { lastMessageAt: at, preview: (m.body ?? "").slice(0, 140), ...o.author === "STAFF" && { needsAttention: false, urgent: false, unread: 0 } } });
  return saved;
}
const windowOpen = (conv, now = /* @__PURE__ */ new Date()) => Boolean(conv.lastInboundAt && now.getTime() - conv.lastInboundAt.getTime() < 24 * 36e5);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  sendInConversation,
  windowOpen
});
