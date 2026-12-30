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
var settings_exports = {};
__export(settings_exports, {
  getAllSettings: () => getAllSettings,
  getSetting: () => getSetting,
  settingSchemas: () => settingSchemas
});
module.exports = __toCommonJS(settings_exports);
var import_zod = require("zod");
var import_prisma = require("./prisma");
const settingSchemas = {
  clinic: import_zod.z.object({
    name: import_zod.z.string().min(1).max(120).default("EmergencyPlus"),
    nameEn: import_zod.z.string().max(120).default("EmergencyPlus Clinic"),
    logoKey: import_zod.z.string().max(200).nullable().default(null),
    address: import_zod.z.string().max(300).default(""),
    phone: import_zod.z.string().max(40).default(""),
    email: import_zod.z.string().max(120).default(""),
    website: import_zod.z.string().max(120).default(""),
    workingHours: import_zod.z.string().max(300).default(""),
    taxNumber: import_zod.z.string().max(60).default(""),
    reportFooter: import_zod.z.string().max(500).default("")
  }),
  financial: import_zod.z.object({
    currency: import_zod.z.string().min(1).max(10).default("JOD"),
    currencySymbol: import_zod.z.string().max(10).default("\u062F.\u0623"),
    decimals: import_zod.z.number({ invalid_type_error: "\u0623\u062F\u062E\u0644 \u0631\u0642\u0645\u0627\u064B" }).int("\u0631\u0642\u0645 \u0635\u062D\u064A\u062D \u0641\u0642\u0637").min(0, "\u0644\u0627 \u064A\u0642\u0644 \u0639\u0646 0").max(3, "\u0627\u0644\u062D\u062F \u0627\u0644\u0623\u0642\u0635\u0649 3 \u062E\u0627\u0646\u0627\u062A \u0639\u0634\u0631\u064A\u0629 (\u0627\u0644\u0645\u0628\u0627\u0644\u063A \u062A\u064F\u062D\u0641\u0638 \u0628\u0640 3 \u062E\u0627\u0646\u0627\u062A)").default(3),
    /** How dates are shown and typed everywhere: DMY = dd/mm/yyyy, MDY = mm/dd/yyyy, YMD = yyyy-mm-dd. */
    dateFormat: import_zod.z.enum(["DMY", "MDY", "YMD"]).default("DMY"),
    defaultTaxRate: import_zod.z.number().min(0).max(100).default(0),
    invoicePrefix: import_zod.z.string().max(12).default("INV-"),
    /** Invoice numbers restart at 1 each year from this year on (INV-2027-000001), by the invoice date; earlier years keep the one continuous serial. 0 = always continuous. */
    invoiceYearlyFrom: import_zod.z.number({ invalid_type_error: "\u0623\u062F\u062E\u0644 \u0631\u0642\u0645\u0627\u064B" }).int().refine((v) => v === 0 || v >= 2e3 && v <= 2100, "\u0633\u0646\u0629 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629 (\u0623\u0648 0 \u0644\u0644\u062A\u0631\u0642\u064A\u0645 \u0627\u0644\u0645\u0633\u062A\u0645\u0631)").default(2027),
    receiptPrefix: import_zod.z.string().max(12).default("RCP-"),
    invoiceDueDays: import_zod.z.number().int().min(0).max(365).default(30),
    invoiceFooter: import_zod.z.string().max(500).default("\u0634\u0643\u0631\u0627\u064B \u0644\u062B\u0642\u062A\u0643\u0645"),
    thermalReceipt: import_zod.z.boolean().default(false),
    /** An invoice must come from a visit; only holders of invoices.without_visit may invoice without one. */
    requireVisit: import_zod.z.boolean().default(false)
  }),
  medical: import_zod.z.object({
    defaultAppointmentMinutes: import_zod.z.number().int().min(5).max(240).default(15),
    prescriptionFooter: import_zod.z.string().max(500).default(""),
    /** Doctor name printed at the end of every medical report form, whoever wrote it. */
    reportDoctorName: import_zod.z.string().max(120).default("Dr. Mus\u2019ab Odeh"),
    /** Quick nursing procedures shown in the visit; their linked services (with quantities) are added to the visit's invoice. */
    nursingProcedures: import_zod.z.array(import_zod.z.preprocess(
      // Lists saved by the single-service version ({ serviceId }) are read as one service.
      (v) => {
        const o = v;
        return o && typeof o === "object" && o.services === void 0 && "serviceId" in o ? { name: o.name, services: o.serviceId ? [{ serviceId: o.serviceId, quantity: 1 }] : [] } : v;
      },
      import_zod.z.object({ name: import_zod.z.string().trim().min(2).max(100), services: import_zod.z.array(import_zod.z.object({ serviceId: import_zod.z.string().uuid(), quantity: import_zod.z.number().positive().max(100).default(1) })).max(15).default([]) })
    )).max(60).default(["\u062D\u0642\u0646\u0629 \u0639\u0636\u0644", "\u062D\u0642\u0646\u0629 \u0648\u0631\u064A\u062F", "\u062A\u0631\u0643\u064A\u0628 \u0643\u0627\u0646\u064A\u0648\u0644\u0627", "\u062A\u0631\u0643\u064A\u0628 \u0645\u062D\u0644\u0648\u0644 \u0648\u0631\u064A\u062F\u064A", "\u062C\u0644\u0633\u0629 \u0628\u062E\u0627\u0631", "\u063A\u064A\u0627\u0631 \u062C\u0631\u062D", "\u0642\u064A\u0627\u0633 \u0633\u0643\u0631", "\u062A\u062E\u0637\u064A\u0637 \u0642\u0644\u0628 ECG", "\u0633\u062D\u0628 \u0639\u064A\u0646\u0629 \u062F\u0645"].map((name) => ({ name, services: [] })))
  }),
  /** EmergencyPlus Accounting */
  accounting: import_zod.z.object({
    /** Entries by users without the approve permission wait for approval (else they post on save). */
    requireApproval: import_zod.z.boolean().default(true),
    /** Operations of EmergencyPlus from this day on are posted automatically (null = not started yet). */
    startDate: import_zod.z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
    currency: import_zod.z.string().default("JOD"),
    /** PERPETUAL: every stock movement is valued in the books (inventory / cost of sales). PERIODIC: purchases go to expenses. */
    inventoryMethod: import_zod.z.enum(["PERPETUAL", "PERIODIC"]).default("PERPETUAL"),
    /** A reason must be given when editing an entry or a voucher. */
    requireReason: import_zod.z.boolean().default(false),
    /** Alerts: card payments not reaching the bank after N days; cheques due within N days; under collection longer than N days. */
    visaLateDays: import_zod.z.number().int().min(1).max(60).default(3),
    chequeDueDays: import_zod.z.number().int().min(1).max(60).default(7),
    collectionLateDays: import_zod.z.number().int().min(1).max(90).default(10),
    /** Account chosen for each role used by the automatic entries (empty = the starting account of that role). */
    accountMap: import_zod.z.record(import_zod.z.string(), import_zod.z.string().uuid()).default({}),
    /** Account that receives each payment method (cash box, bank, Visa clearing…). */
    methodAccounts: import_zod.z.record(import_zod.z.string(), import_zod.z.string().uuid()).default({}),
    /** Expense account of each expense category. */
    expenseAccounts: import_zod.z.record(import_zod.z.string(), import_zod.z.string().uuid()).default({}),
    /** Revenue account of each service type. */
    revenueAccounts: import_zod.z.record(import_zod.z.string(), import_zod.z.string().uuid()).default({}),
    /** Receivable sub-account of each insurance company (used when «ذمم شركات التأمين» is a main account with sub-accounts). */
    insuranceAccounts: import_zod.z.record(import_zod.z.string(), import_zod.z.string().uuid()).default({}),
    /** Each employee's own current account (salary credited, advances and payments debited). Optional: an employee
     *  without one uses «الرواتب المستحقة» and «سلف الموظفين». */
    employeeAccounts: import_zod.z.record(import_zod.z.string(), import_zod.z.string().uuid()).default({}),
    /** Each supplier's own payable sub-account. Optional: a supplier without one uses «الموردون». */
    supplierAccounts: import_zod.z.record(import_zod.z.string(), import_zod.z.string().uuid()).default({}),
    /** Payment methods and expense categories that existed when strict mapping began were pinned to the account they
     *  used; from then on one without its own account is not posted (it waits, «متعثرة», until it is mapped). */
    mappingPinned: import_zod.z.boolean().default(false)
  }),
  inventory: import_zod.z.object({
    expiryAlertDays: import_zod.z.number().int().min(1).max(365).default(60),
    defaultMinQuantity: import_zod.z.number().min(0).default(5),
    /** Warehouse stock sold through invoices comes out of (null = the default warehouse). */
    saleWarehouseId: import_zod.z.string().uuid().nullable().default(null)
  }),
  /** Staff, attendance and payroll policies (Settings → الدوام والرواتب). Each policy is independent of the others. */
  attendance: import_zod.z.object({
    /** CLOCK: the employee's check-in/out are the source of the worked time. SCHEDULE: the shift schedule is the
     *  source; actual check-in/out (when recorded) only measure lateness, early leave and overtime. ROSTER: the schedule
     *  alone — every scheduled shift is worked as written; check-in/out play no part (absence = a manager's mark or the
     *  shift taken off the schedule, overtime = a manual entry). */
    method: import_zod.z.enum(["CLOCK", "SCHEDULE", "ROSTER"]).default("CLOCK"),
    graceMinutes: import_zod.z.number().int().min(0).max(120).default(10),
    /** A scheduled shift with nothing recorded the next day: ABSENT automatically, or NO_RECORD (needs review). */
    autoAbsent: import_zod.z.boolean().default(true),
    late: import_zod.z.object({
      deduct: import_zod.z.boolean().default(false),
      /** MINUTE / Q15 / Q30 / HOUR: each started block counts in full. */
      rounding: import_zod.z.enum(["MINUTE", "Q15", "Q30", "HOUR"]).default("MINUTE"),
      /** HOUR_VALUE: the late time × the hour value; FIXED: an amount per late arrival; PERCENT: % of the day's wage per late arrival. */
      method: import_zod.z.enum(["HOUR_VALUE", "FIXED", "PERCENT"]).default("HOUR_VALUE"),
      fixedAmount: import_zod.z.number().min(0).max(1e3).default(0),
      percent: import_zod.z.number().min(0).max(100).default(0),
      /** AUTO: deducted when the payroll is prepared; APPROVAL: only lateness a manager approved for deduction. */
      mode: import_zod.z.enum(["AUTO", "APPROVAL"]).default("AUTO"),
      allowExemption: import_zod.z.boolean().default(true),
      allowExcuse: import_zod.z.boolean().default(true)
    }).default({}),
    early: import_zod.z.object({
      /** Early leave uses the lateness rounding and method. */
      deduct: import_zod.z.boolean().default(false)
    }).default({}),
    overtime: import_zod.z.object({
      enabled: import_zod.z.boolean().default(false),
      /** Overtime is proven only by an actual leave time; otherwise a shift extension recorded at handover also counts. */
      requireCheckout: import_zod.z.boolean().default(true),
      minMinutes: import_zod.z.number().int().min(0).max(240).default(30),
      method: import_zod.z.enum(["HOUR_VALUE", "MULTIPLIER", "FIXED"]).default("MULTIPLIER"),
      multiplier: import_zod.z.number().min(1).max(5).default(1.25),
      fixedRate: import_zod.z.number().min(0).max(1e3).default(0),
      holidayEnabled: import_zod.z.boolean().default(false),
      holidayMultiplier: import_zod.z.number().min(1).max(5).default(1.5),
      /** Weekly rest days (0 = Sunday … 6 = Saturday) and official holidays (YYYY-MM-DD). */
      holidayWeekdays: import_zod.z.array(import_zod.z.number().int().min(0).max(6)).max(7).default([5]),
      holidays: import_zod.z.array(import_zod.z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(100).default([]),
      needsApproval: import_zod.z.boolean().default(true)
    }).default({}),
    payroll: import_zod.z.object({
      /** Pay type proposed for a new salary profile (each employee keeps his own). */
      defaultPayType: import_zod.z.enum(["MONTHLY", "HOURLY"]).default("MONTHLY"),
      /** Day value = monthly salary ÷ dayDivisor; hour value = day value ÷ dailyHours. */
      dayDivisor: import_zod.z.number().int().min(20).max(31).default(30),
      dailyHours: import_zod.z.number().min(1).max(24).default(8),
      absenceAffects: import_zod.z.boolean().default(true),
      autoAllowances: import_zod.z.boolean().default(true),
      adjustmentsNeedApproval: import_zod.z.boolean().default(false),
      lockOnApproval: import_zod.z.boolean().default(true),
      /** Social security rates (% of the basic salary): the employee's share deducted, the clinic's share added. */
      ssEmployeeRate: import_zod.z.number().min(0).max(50).default(7.5),
      ssEmployerRate: import_zod.z.number().min(0).max(50).default(14.25)
    }).default({}),
    leaves: import_zod.z.object({
      needsApproval: import_zod.z.boolean().default(true),
      /** Effect of each leave type and of a justified / unjustified absence: PAID (no deduction), HALF, UNPAID (a day's wage). */
      pay: import_zod.z.object({
        ANNUAL: import_zod.z.enum(["PAID", "HALF", "UNPAID"]).default("PAID"),
        SICK: import_zod.z.enum(["PAID", "HALF", "UNPAID"]).default("PAID"),
        UNPAID: import_zod.z.enum(["PAID", "HALF", "UNPAID"]).default("UNPAID"),
        EMERGENCY: import_zod.z.enum(["PAID", "HALF", "UNPAID"]).default("PAID"),
        OTHER: import_zod.z.enum(["PAID", "HALF", "UNPAID"]).default("PAID")
      }).default({}),
      excusedAbsence: import_zod.z.enum(["PAID", "HALF", "UNPAID"]).default("PAID"),
      unexcusedAbsence: import_zod.z.enum(["PAID", "HALF", "UNPAID"]).default("UNPAID"),
      annualDays: import_zod.z.number().int().min(0).max(60).default(14),
      sickDays: import_zod.z.number().int().min(0).max(60).default(14)
    }).default({})
  }),
  /** E Coin: doctors' virtual coins (no cash value). Earned on lab invoices, spent on shifts. */
  ecoin: import_zod.z.object({
    enabled: import_zod.z.boolean().default(true),
    /** Coins per issued invoice containing lab tests (one per invoice, whatever the number of tests). */
    coinsPerLabInvoice: import_zod.z.number().int().min(0).max(100).default(1),
    /** Each coin expires this many days after it was earned. */
    expiryDays: import_zod.z.number().int().min(1).max(3650).default(30),
    /** Warn the doctor this many days before coins expire. */
    expiryWarnDays: import_zod.z.number().int().min(0).max(60).default(5),
    /** Price for a doctor to secure (protect) a shift distributed to him. */
    securePrice: import_zod.z.number().int().min(0).max(100).default(1),
    /** Default price by shift length; a duration not listed uses otherPrice. Per-shift rules override these. */
    durationPrices: import_zod.z.array(import_zod.z.object({ hours: import_zod.z.number().min(0.5).max(24), price: import_zod.z.number().int().min(0).max(100) })).max(20).default([{ hours: 8, price: 2 }, { hours: 12, price: 3 }]),
    otherPrice: import_zod.z.number().int().min(0).max(100).default(2),
    /** No purchase when the shift starts within this many minutes (or has started). */
    purchaseLeadMinutes: import_zod.z.number().int().min(0).max(1440).default(60),
    /** Incentive rule: after N worked shifts with fewer than minCoins earned, the next purchases cost less. */
    penaltyEnabled: import_zod.z.boolean().default(true),
    penaltyWindowShifts: import_zod.z.number().int().min(1).max(50).default(5),
    penaltyMinCoins: import_zod.z.number().int().min(1).max(100).default(1),
    penaltyDiscount: import_zod.z.number().int().min(0).max(100).default(1),
    penaltyUses: import_zod.z.number().int().min(1).max(50).default(5)
  }),
  /** Shift exchange between staff (doctors and nurses): swaps, release, partial coverage. */
  shiftExchange: import_zod.z.object({
    swapEnabled: import_zod.z.boolean().default(true),
    releaseEnabled: import_zod.z.boolean().default(true),
    coverEnabled: import_zod.z.boolean().default(true),
    /** Swaps and releases close this many minutes before the shift starts. */
    changeLeadMinutes: import_zod.z.number().int().min(0).max(1440).default(60),
    minCoverMinutes: import_zod.z.number().int().min(5).max(720).default(15),
    maxCoverMinutes: import_zod.z.number().int().min(5).max(720).default(180)
  })
};
async function getSetting(key, db = import_prisma.prisma) {
  const row = await db.setting.findUnique({ where: { key } });
  const schema = settingSchemas[key];
  const parsed = schema.safeParse(row?.value ?? {});
  return parsed.success ? parsed.data : schema.parse({});
}
async function getAllSettings(db = import_prisma.prisma) {
  const out = {};
  for (const key of Object.keys(settingSchemas)) out[key] = await getSetting(key, db);
  return out;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  getAllSettings,
  getSetting,
  settingSchemas
});
