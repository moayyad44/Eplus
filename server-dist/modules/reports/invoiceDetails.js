"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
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
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var invoiceDetails_exports = {};
__export(invoiceDetails_exports, {
  invoiceDetailsRouter: () => invoiceDetailsRouter
});
module.exports = __toCommonJS(invoiceDetails_exports);
var import_express = require("express");
var import_zod = require("zod");
var import_exceljs = __toESM(require("exceljs"));
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_validate = require("../../lib/validate");
var import_auth = require("../../middleware/auth");
var import_dates = require("../../lib/dates");
var import_money = require("../../lib/money");
var import_audit = require("../../lib/audit");
var import_xlsx = require("../accounting/xlsx");
const invoiceDetailsRouter = (0, import_express.Router)();
const r3 = (v) => Math.round(v * 1e3) / 1e3;
const LIMIT = 3e3;
const GENDER = { MALE: "\u0630\u0643\u0631", FEMALE: "\u0623\u0646\u062B\u0649" };
const STATUS = { DRAFT: "\u0645\u0633\u0648\u062F\u0629", ISSUED: "\u0635\u0627\u062F\u0631\u0629", PARTIALLY_PAID: "\u0645\u062F\u0641\u0648\u0639\u0629 \u062C\u0632\u0626\u064A\u0627\u064B", PAID: "\u0645\u062F\u0641\u0648\u0639\u0629", OVERDUE: "\u0645\u062A\u0623\u062E\u0631\u0629", CANCELLED: "\u0645\u0644\u063A\u0627\u0629", REFUNDED: "\u0645\u0631\u062A\u062C\u0639\u0629" };
const PAYER = { SELF_PAY: "\u0646\u0642\u062F\u064A", INSURANCE: "\u062A\u0623\u0645\u064A\u0646", CORPORATE: "\u0634\u0631\u0643\u0629" };
const query = import_zod.z.object({
  from: import_zod.z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: import_zod.z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  doctorId: import_zod.z.string().uuid().optional(),
  companyId: import_zod.z.string().uuid().optional(),
  payer: import_zod.z.enum(["SELF_PAY", "INSURANCE"]).optional(),
  status: import_zod.z.enum(["open", "paid", "cancelled"]).optional(),
  q: import_zod.z.string().trim().optional(),
  format: import_zod.z.enum(["json", "xlsx"]).default("json")
});
async function build(q) {
  const { from, to } = (0, import_dates.rangeFromQuery)(q.from, q.to);
  const where = {
    status: q.status === "cancelled" ? "CANCELLED" : q.status === "paid" ? "PAID" : q.status === "open" ? { in: ["ISSUED", "PARTIALLY_PAID", "OVERDUE"] } : { not: "DRAFT" },
    issuedAt: { gte: from, lte: to },
    ...q.doctorId && { doctorId: q.doctorId },
    ...q.companyId && { insuranceCompanyId: q.companyId },
    ...q.payer && { payerType: q.payer },
    ...q.q && { OR: [{ invoiceNumber: { contains: q.q, mode: "insensitive" } }, { patient: { fullName: { contains: q.q, mode: "insensitive" } } }, { patient: { phone: { contains: q.q } } }, { patient: { fileNumber: { contains: q.q } } }] }
  };
  const inv = await import_prisma.prisma.invoice.findMany({
    where,
    orderBy: { issuedAt: "asc" },
    take: LIMIT,
    include: {
      patient: { select: { id: true, fullName: true, phone: true, fileNumber: true, gender: true, dateOfBirth: true, nationalId: true } },
      doctor: { select: { fullName: true } },
      items: { orderBy: { sortOrder: "asc" }, include: { service: { select: { code: true, inventoryItemId: true } } } },
      payments: { where: { voidedAt: null }, orderBy: { paidAt: "asc" }, include: { method: { select: { name: true } } } },
      insuranceCompany: { select: { nameAr: true } },
      insuranceContract: { select: { name: true } },
      patientInsurance: { select: { memberId: true, cardNumber: true, policyNumber: true } },
      claim: { select: { claimNumber: true, status: true, approvedAmount: true, paidAmount: true } },
      einvoices: { select: { kind: true, status: true }, orderBy: { createdAt: "desc" }, take: 1 },
      visit: {
        select: {
          visitNumber: true,
          arrivedAt: true,
          completedAt: true,
          chiefComplaint: true,
          visitType: { select: { name: true } },
          vitalSigns: { select: { recordedById: true, bpSystolic: true, bpDiastolic: true, heartRate: true, temperature: true, oxygenSaturation: true }, orderBy: { recordedAt: "desc" } },
          nursingNotes: { select: { performedById: true, procedure: true } },
          statusLogs: { where: { toStatus: "WITH_NURSE" }, select: { userId: true } },
          diagnoses: { where: { deletedAt: null }, select: { icd10Code: true, description: true, type: true } },
          prescriptions: { select: { items: { orderBy: { sortOrder: "asc" }, select: { drugName: true, dose: true, frequency: true, duration: true, route: true } } } },
          medicalReports: { select: { title: true, content: true } },
          consultation: { select: { examination: true, treatmentPlan: true } },
          labOrders: { where: { status: { not: "CANCELLED" } }, select: { orderNumber: true, items: { select: { testName: true, labCost: true, labTest: { select: { labCost: true } } } } } }
        }
      }
    }
  });
  const staffIds = /* @__PURE__ */ new Set();
  for (const i of inv) {
    for (const v of i.visit?.vitalSigns ?? []) if (v.recordedById) staffIds.add(v.recordedById);
    for (const n of i.visit?.nursingNotes ?? []) if (n.performedById) staffIds.add(n.performedById);
    for (const s of i.visit?.statusLogs ?? []) if (s.userId) staffIds.add(s.userId);
    for (const p of i.payments) if (p.receivedById) staffIds.add(p.receivedById);
    if (i.createdById) staffIds.add(i.createdById);
  }
  const users = await import_prisma.prisma.user.findMany({ where: { id: { in: [...staffIds] } }, select: { id: true, fullName: true, staffType: true } });
  const user = (id) => users.find((u) => u.id === id);
  const moves = await import_prisma.prisma.inventoryTransaction.findMany({ where: { referenceType: "invoice", referenceId: { in: inv.map((i) => i.id) }, type: { in: ["SALE", "SALE_REVERSAL"] } }, select: { referenceId: true, type: true, quantity: true, unitCost: true, item: { select: { name: true } } } });
  return inv.map((i) => {
    const v = i.visit;
    const nurses = [...new Set([...(v?.vitalSigns ?? []).map((x) => x.recordedById), ...(v?.nursingNotes ?? []).map((x) => x.performedById), ...(v?.statusLogs ?? []).map((x) => x.userId)].map((id) => user(id)).filter((u) => u?.staffType === "NURSE").map((u) => u.fullName))];
    const line = (it) => `${it.description}${(0, import_money.num)(it.quantity) !== 1 ? ` \xD7${(0, import_money.num)(it.quantity)}` : ""}`;
    const isMaterial = (it) => it.category === "MEDICATION" || !!it.service.inventoryItemId;
    const procedures = i.items.filter((it) => ["PROCEDURE", "NURSING", "RADIOLOGY", "PHYSIOTHERAPY"].includes(it.category) && !isMaterial(it));
    const services = i.items.filter((it) => ["EXAMINATION", "CONSULTATION", "OTHER"].includes(it.category) && !isMaterial(it));
    const labItems = i.items.filter((it) => it.category === "LAB");
    const materials = i.items.filter(isMaterial);
    const myMoves = moves.filter((m) => m.referenceId === i.id);
    const materialsCost = r3(myMoves.reduce((t, m) => t + Math.abs((0, import_money.num)(m.quantity)) * (0, import_money.num)(m.unitCost) * (m.type === "SALE" ? 1 : -1), 0));
    const labTests = (v?.labOrders ?? []).flatMap((o) => o.items);
    const labCost = r3(labTests.reduce((t, x) => t + (0, import_money.num)(x.labCost ?? x.labTest.labCost), 0));
    const payments = i.payments.filter((p) => p.type === "PAYMENT"), refunds = i.payments.filter((p) => p.type === "REFUND");
    const vs = v?.vitalSigns[0];
    return {
      id: i.id,
      invoiceNumber: i.invoiceNumber,
      issuedAt: i.issuedAt,
      recordedAt: i.issuedRecordedAt,
      status: i.status,
      statusLabel: STATUS[i.status] ?? i.status,
      payer: i.payerType,
      payerLabel: PAYER[i.payerType] ?? i.payerType,
      patient: { id: i.patient.id, name: i.patient.fullName, phone: i.patient.phone, fileNumber: i.patient.fileNumber, gender: GENDER[i.patient.gender] ?? i.patient.gender, dateOfBirth: i.patient.dateOfBirth ? (0, import_dates.ymd)(i.patient.dateOfBirth) : null, age: (0, import_dates.ageFrom)(i.patient.dateOfBirth), nationalId: i.patient.nationalId },
      visitNumber: v?.visitNumber ?? null,
      visitType: v?.visitType?.name ?? null,
      arrivedAt: v?.arrivedAt ?? null,
      chiefComplaint: v?.chiefComplaint ?? null,
      doctor: i.doctor?.fullName ?? null,
      nurses,
      createdBy: user(i.createdById)?.fullName ?? null,
      services: services.map(line),
      procedures: procedures.map(line),
      labTests: labItems.map(line),
      orderedTests: labTests.map((x) => x.testName),
      materials: materials.map(line),
      materialsFromStock: myMoves.map((m) => `${m.item.name} ${m.type === "SALE" ? "" : "(\u0625\u0631\u062C\u0627\u0639) "}\xD7${Math.abs((0, import_money.num)(m.quantity))}`),
      items: i.items.map((it) => ({ description: it.description, category: it.category, quantity: (0, import_money.num)(it.quantity), unitPrice: (0, import_money.num)(it.unitPrice), discount: (0, import_money.num)(it.discount), total: (0, import_money.num)(it.lineTotal), insurance: (0, import_money.num)(it.insuranceShare), patient: (0, import_money.num)(it.patientShare) })),
      subtotal: (0, import_money.num)(i.subtotal),
      discount: (0, import_money.num)(i.discountTotal),
      tax: (0, import_money.num)(i.taxTotal),
      total: (0, import_money.num)(i.total),
      insuranceShare: (0, import_money.num)(i.insuranceShare),
      patientShare: (0, import_money.num)(i.patientShare),
      paid: (0, import_money.num)(i.paidAmount),
      refunded: (0, import_money.num)(i.refundedAmount),
      balance: (0, import_money.num)(i.balance),
      payments: payments.map((p) => ({ date: p.paidAt, method: p.method.name, amount: (0, import_money.num)(p.amount), reference: p.reference, receipt: p.receiptNumber, by: user(p.receivedById)?.fullName ?? null })),
      refunds: refunds.map((p) => ({ date: p.paidAt, method: p.method.name, amount: (0, import_money.num)(p.amount), reference: p.reference, notes: p.notes })),
      methods: [...new Set(payments.map((p) => p.method.name))],
      references: payments.map((p) => p.reference).filter(Boolean),
      insurance: i.insuranceCompany ? { company: i.insuranceCompany.nameAr, program: i.insuranceContract?.name ?? null, memberId: i.patientInsurance?.memberId ?? null, cardNumber: i.patientInsurance?.cardNumber ?? null, policyNumber: i.patientInsurance?.policyNumber ?? null } : null,
      claim: i.claim ? { number: i.claim.claimNumber, status: i.claim.status, approved: (0, import_money.num)(i.claim.approvedAmount), paid: (0, import_money.num)(i.claim.paidAmount) } : null,
      diagnoses: (v?.diagnoses ?? []).map((d) => `${d.icd10Code ? `${d.icd10Code} ` : ""}${d.description}`),
      prescription: (v?.prescriptions ?? []).flatMap((p) => p.items.map((x) => [x.drugName, x.dose, x.frequency, x.duration, x.route].filter(Boolean).join(" \u2014 "))),
      reports: (v?.medicalReports ?? []).map((r) => ({ title: r.title, content: r.content })),
      examination: v?.consultation?.examination ?? null,
      treatmentPlan: v?.consultation?.treatmentPlan ?? null,
      vitals: vs ? [vs.bpSystolic && vs.bpDiastolic ? `\u0636\u063A\u0637 ${vs.bpSystolic}/${vs.bpDiastolic}` : null, vs.heartRate ? `\u0646\u0628\u0636 ${vs.heartRate}` : null, vs.temperature ? `\u062D\u0631\u0627\u0631\u0629 ${(0, import_money.num)(vs.temperature)}` : null, vs.oxygenSaturation ? `\u0623\u0643\u0633\u062C\u064A\u0646 ${vs.oxygenSaturation}%` : null].filter(Boolean).join("\u060C ") : null,
      labRevenue: r3(labItems.reduce((t, x) => t + (0, import_money.num)(x.lineTotal), 0)),
      labCost,
      materialsCost,
      einvoice: i.einvoices[0]?.status ?? null,
      notes: i.notes,
      cancelReason: i.cancelReason
    };
  });
}
invoiceDetailsRouter.get("/invoice-details", (0, import_auth.requirePerm)("reports.financial"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(query, req.query);
  const rows = await build(q);
  const sum = (k) => r3(rows.filter((r) => r.status !== "CANCELLED").reduce((t, r) => t + r[k], 0));
  const totals = { invoices: rows.length, cancelled: rows.filter((r) => r.status === "CANCELLED").length, total: sum("total"), discount: sum("discount"), insuranceShare: sum("insuranceShare"), patientShare: sum("patientShare"), paid: sum("paid"), balance: sum("balance"), labRevenue: sum("labRevenue"), labCost: sum("labCost"), materialsCost: sum("materialsCost") };
  if (q.format === "json") return res.json({ rows, totals, truncated: rows.length >= LIMIT });
  const dt = (d) => d ? new Date(d).toLocaleString("en-GB", { timeZone: "Asia/Amman", hour12: false }).replace(",", "") : "";
  const j = (a) => a.filter(Boolean).join(" | ");
  const cols = [
    ["\u0631\u0642\u0645 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629", "invoiceNumber"],
    ["\u0627\u0644\u062A\u0627\u0631\u064A\u062E \u0648\u0627\u0644\u0648\u0642\u062A", "date"],
    ["\u0627\u0644\u062D\u0627\u0644\u0629", "statusLabel"],
    ["\u0631\u0642\u0645 \u0627\u0644\u0632\u064A\u0627\u0631\u0629", "visitNumber"],
    ["\u0646\u0648\u0639 \u0627\u0644\u0632\u064A\u0627\u0631\u0629", "visitType"],
    ["\u0631\u0642\u0645 \u0627\u0644\u0645\u0644\u0641", "file"],
    ["\u0627\u0633\u0645 \u0627\u0644\u0645\u0631\u064A\u0636", "name"],
    ["\u0627\u0644\u0647\u0627\u062A\u0641", "phone"],
    ["\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0645\u064A\u0644\u0627\u062F", "dob"],
    ["\u0627\u0644\u0639\u0645\u0631", "age"],
    ["\u0627\u0644\u062C\u0646\u0633", "gender"],
    ["\u0627\u0644\u0631\u0642\u0645 \u0627\u0644\u0648\u0637\u0646\u064A", "nid"],
    ["\u0627\u0644\u0637\u0628\u064A\u0628", "doctor"],
    ["\u0627\u0644\u0645\u0645\u0631\u0636", "nurses"],
    ["\u0627\u0644\u0634\u0643\u0648\u0649", "chiefComplaint"],
    ["\u0627\u0644\u0639\u0644\u0627\u0645\u0627\u062A \u0627\u0644\u062D\u064A\u0648\u064A\u0629", "vitals"],
    ["\u0627\u0644\u062A\u0634\u062E\u064A\u0635", "diagnoses"],
    ["\u0627\u0644\u062E\u062F\u0645\u0627\u062A (\u0643\u0634\u0641/\u0627\u0633\u062A\u0634\u0627\u0631\u0629)", "services"],
    ["\u0627\u0644\u0625\u062C\u0631\u0627\u0621\u0627\u062A", "procedures"],
    ["\u0627\u0644\u0641\u062D\u0648\u0635\u0627\u062A \u0627\u0644\u0645\u0641\u0648\u062A\u0631\u0629", "labTests"],
    ["\u0627\u0644\u0641\u062D\u0648\u0635\u0627\u062A \u0627\u0644\u0645\u0637\u0644\u0648\u0628\u0629", "orderedTests"],
    ["\u0627\u0644\u0645\u0648\u0627\u062F", "materials"],
    ["\u0627\u0644\u0645\u0648\u0627\u062F \u0627\u0644\u0645\u0635\u0631\u0648\u0641\u0629 \u0645\u0646 \u0627\u0644\u0645\u062E\u0632\u0648\u0646", "stock"],
    ["\u0627\u0644\u0645\u0628\u0644\u063A \u0642\u0628\u0644 \u0627\u0644\u062E\u0635\u0645", "subtotal", 1],
    ["\u0627\u0644\u062E\u0635\u0645", "discount", 1],
    ["\u0627\u0644\u0636\u0631\u064A\u0628\u0629", "tax", 1],
    ["\u0627\u0644\u0625\u062C\u0645\u0627\u0644\u064A", "total", 1],
    ["\u062D\u0635\u0629 \u0627\u0644\u062A\u0623\u0645\u064A\u0646", "insuranceShare", 1],
    ["\u062D\u0635\u0629 \u0627\u0644\u0645\u0631\u064A\u0636", "patientShare", 1],
    ["\u0627\u0644\u0645\u062F\u0641\u0648\u0639", "paid", 1],
    ["\u0627\u0644\u0645\u0631\u062A\u062C\u0639", "refunded", 1],
    ["\u0627\u0644\u0645\u062A\u0628\u0642\u064A", "balance", 1],
    ["\u0637\u0631\u064A\u0642\u0629 \u0627\u0644\u062F\u0641\u0639", "methods"],
    ["\u0631\u0642\u0645 \u0627\u0644\u0645\u0631\u062C\u0639", "references"],
    ["\u0623\u0631\u0642\u0627\u0645 \u0627\u0644\u0625\u064A\u0635\u0627\u0644\u0627\u062A", "receipts"],
    ["\u0627\u0644\u0645\u0633\u062A\u0644\u0645", "cashiers"],
    ["\u0627\u0644\u062C\u0647\u0629 \u0627\u0644\u062F\u0627\u0641\u0639\u0629", "payerLabel"],
    ["\u0634\u0631\u0643\u0629 \u0627\u0644\u062A\u0623\u0645\u064A\u0646", "company"],
    ["\u0628\u0631\u0646\u0627\u0645\u062C \u0627\u0644\u062A\u0623\u0645\u064A\u0646", "program"],
    ["\u0631\u0642\u0645 \u0627\u0644\u0645\u0646\u062A\u0641\u0639", "memberId"],
    ["\u0631\u0642\u0645 \u0627\u0644\u0628\u0637\u0627\u0642\u0629", "card"],
    ["\u0631\u0642\u0645 \u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629", "claim"],
    ["\u062D\u0627\u0644\u0629 \u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629", "claimStatus"],
    ["\u0627\u0644\u0631\u0648\u0634\u064A\u062A\u0629", "prescription"],
    ["\u0627\u0644\u062A\u0642\u0631\u064A\u0631 \u0627\u0644\u0637\u0628\u064A", "report"],
    ["\u0627\u0644\u0641\u062D\u0635 \u0627\u0644\u0633\u0631\u064A\u0631\u064A", "examination"],
    ["\u0627\u0644\u062E\u0637\u0629 \u0627\u0644\u0639\u0644\u0627\u062C\u064A\u0629", "treatmentPlan"],
    ["\u0642\u064A\u0645\u0629 \u0627\u0644\u0645\u062E\u062A\u0628\u0631 (\u0644\u0644\u0645\u0631\u064A\u0636)", "labRevenue", 1],
    ["\u0643\u0644\u0641\u0629 \u0627\u0644\u0645\u062E\u062A\u0628\u0631 \u0627\u0644\u062E\u0627\u0631\u062C\u064A", "labCost", 1],
    ["\u0643\u0644\u0641\u0629 \u0627\u0644\u0645\u0648\u0627\u062F", "materialsCost", 1],
    ["\u0627\u0644\u0641\u0648\u062A\u0631\u0629 \u0627\u0644\u0648\u0637\u0646\u064A\u0629", "einvoice"],
    ["\u0623\u0646\u0634\u0623\u0647\u0627", "createdBy"],
    ["\u0633\u0628\u0628 \u0627\u0644\u0625\u0644\u063A\u0627\u0621", "cancelReason"],
    ["\u0645\u0644\u0627\u062D\u0638\u0627\u062A", "notes"]
  ];
  const data = rows.map((r) => ({
    ...r,
    date: dt(r.issuedAt),
    file: r.patient.fileNumber,
    name: r.patient.name,
    phone: r.patient.phone,
    dob: r.patient.dateOfBirth,
    age: r.patient.age,
    gender: r.patient.gender,
    nid: r.patient.nationalId,
    nurses: j(r.nurses),
    diagnoses: j(r.diagnoses),
    services: j(r.services),
    procedures: j(r.procedures),
    labTests: j(r.labTests),
    orderedTests: j(r.orderedTests),
    materials: j(r.materials),
    stock: j(r.materialsFromStock),
    methods: j(r.methods),
    references: j(r.references),
    receipts: j(r.payments.map((p) => p.receipt)),
    cashiers: j([...new Set(r.payments.map((p) => p.by))]),
    company: r.insurance?.company,
    program: r.insurance?.program,
    memberId: r.insurance?.memberId,
    card: r.insurance?.cardNumber,
    claim: r.claim?.number,
    claimStatus: r.claim?.status,
    prescription: j(r.prescription),
    report: j(r.reports.map((x) => `${x.title}: ${x.content}`.slice(0, 2e3)))
  }));
  const wb = new import_exceljs.default.Workbook();
  const ws = (0, import_xlsx.addSheet)(wb, "\u0627\u0644\u0641\u0648\u0627\u062A\u064A\u0631 \u0627\u0644\u0645\u0641\u0635\u0644\u0629", cols.map(([header, key, m]) => ({ header, key, money: !!m, width: ["report", "prescription", "diagnoses", "services", "procedures", "labTests", "materials", "stock", "examination", "treatmentPlan", "orderedTests"].includes(key) ? 40 : void 0 })), data, { title: `\u062A\u0642\u0631\u064A\u0631 \u0627\u0644\u0641\u0648\u0627\u062A\u064A\u0631 \u0627\u0644\u0645\u0641\u0635\u0644 ${q.from} \u2192 ${q.to}`, totals: cols.filter((c) => c[2]).map((c) => c[1]) });
  ws.eachRow((row, n) => {
    if (n > 2) row.alignment = { vertical: "top", wrapText: true };
  });
  await (0, import_audit.audit)(import_prisma.prisma, req.ctx, { action: "report.export", entityType: "report", entityId: "invoice-details", summary: `\u062A\u0635\u062F\u064A\u0631 \u062A\u0642\u0631\u064A\u0631 \u0627\u0644\u0641\u0648\u0627\u062A\u064A\u0631 \u0627\u0644\u0645\u0641\u0635\u0644 ${q.from} \u2192 ${q.to} (${rows.length})` });
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="invoice-details-${q.from}-${q.to}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
}));
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  invoiceDetailsRouter
});
