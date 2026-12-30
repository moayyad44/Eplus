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
var knowledge_exports = {};
__export(knowledge_exports, {
  KNOWLEDGE_CATEGORIES: () => KNOWLEDGE_CATEGORIES,
  agentKnowledge: () => agentKnowledge
});
module.exports = __toCommonJS(knowledge_exports);
var import_prisma = require("../../lib/prisma");
var import_money = require("../../lib/money");
var import_settings = require("../../lib/settings");
const KNOWLEDGE_CATEGORIES = [
  "CLINIC",
  "LOCATION",
  "CONTACT",
  "HOURS",
  "SERVICE",
  "FAQ",
  "OBJECTION",
  "OFFER",
  "BOOKING_POLICY",
  "INTAKE",
  "STAFF",
  "MARKETING",
  "OTHER"
];
async function agentKnowledge(db = import_prisma.prisma) {
  const [clinic, fin, services, entries] = await Promise.all([
    (0, import_settings.getSetting)("clinic", db),
    (0, import_settings.getSetting)("financial", db),
    db.growthService.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: { items: { include: { service: { select: { id: true, name: true, price: true, isActive: true, deletedAt: true } } } } }
    }),
    db.growthKnowledge.findMany({ where: { status: "APPROVED" }, orderBy: [{ category: "asc" }, { title: "asc" }], include: { growthService: { select: { name: true } } } })
  ]);
  return {
    clinic: { name: clinic.name, address: clinic.address, phone: clinic.phone, website: clinic.website, workingHours: clinic.workingHours },
    currency: fin.currencySymbol,
    services: services.map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description,
      audience: s.audience,
      valueProposition: s.valueProposition,
      approach: s.approach,
      offerings: s.items.filter((i) => i.service.isActive && !i.service.deletedAt).map((i) => ({ name: i.service.name, price: i.publishPrice ? (0, import_money.num)(i.service.price) : null, note: i.note }))
    })),
    knowledge: entries.map((e) => ({ id: e.id, category: e.category, title: e.title, question: e.question, content: e.content, service: e.growthService?.name ?? null }))
  };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  KNOWLEDGE_CATEGORIES,
  agentKnowledge
});
