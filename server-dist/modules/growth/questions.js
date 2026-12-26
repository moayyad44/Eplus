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
var questions_exports = {};
__export(questions_exports, {
  askQuestion: () => askQuestion
});
module.exports = __toCommonJS(questions_exports);
var import_notify = require("../../lib/notify");
async function askQuestion(tx, data) {
  const same = await tx.growthQuestion.findFirst({ where: { status: "OPEN", question: { equals: data.question, mode: "insensitive" } } });
  const r = same ? await tx.growthQuestion.update({ where: { id: same.id }, data: { askedCount: { increment: 1 } } }) : await tx.growthQuestion.create({ data: { question: data.question, context: data.context ?? null, channel: data.channel ?? null, leadId: data.leadId ?? null, growthServiceId: data.growthServiceId ?? null } });
  if (!same) await (0, import_notify.notifyPermission)("growth.knowledge.approve", { type: "SYSTEM", title: "\u0633\u0624\u0627\u0644 \u064A\u062D\u062A\u0627\u062C \u0625\u062C\u0627\u0628\u0629 \u0645\u0639\u062A\u0645\u062F\u0629", body: data.question.slice(0, 200), link: "/growth/questions", dedupeKey: `growth-q:${r.id}` }, tx);
  return r;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  askQuestion
});
