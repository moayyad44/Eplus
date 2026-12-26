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
var chart_exports = {};
__export(chart_exports, {
  CHART_OF_ACCOUNTS: () => CHART_OF_ACCOUNTS,
  NATURE_OF: () => NATURE_OF
});
module.exports = __toCommonJS(chart_exports);
const A = "ASSET", L = "LIABILITY", E = "EQUITY", R = "REVENUE", X = "EXPENSE";
const CHART_OF_ACCOUNTS = [
  { code: "1", name: "\u0627\u0644\u0623\u0635\u0648\u0644", type: A, group: true },
  { code: "11", name: "\u0627\u0644\u0623\u0635\u0648\u0644 \u0627\u0644\u0645\u062A\u062F\u0627\u0648\u0644\u0629", type: A, group: true, parent: "1" },
  { code: "1101", name: "\u0627\u0644\u0646\u0642\u062F\u064A\u0629 \u0641\u064A \u0627\u0644\u0635\u0646\u0627\u062F\u064A\u0642", type: A, group: true, parent: "11", key: "CASH_GROUP" },
  { code: "110101", name: "\u0627\u0644\u0635\u0646\u062F\u0648\u0642 \u0627\u0644\u0631\u0626\u064A\u0633\u064A", type: A, parent: "1101", key: "CASH_MAIN" },
  { code: "1102", name: "\u0627\u0644\u062D\u0633\u0627\u0628\u0627\u062A \u0627\u0644\u0628\u0646\u0643\u064A\u0629", type: A, group: true, parent: "11", key: "BANK_GROUP" },
  { code: "1103", name: "\u0627\u0644\u0641\u064A\u0632\u0627 \u0642\u064A\u062F \u0627\u0644\u062A\u0633\u0648\u064A\u0629 (Visa Clearing)", type: A, parent: "11", key: "VISA_CLEARING" },
  { code: "1104", name: "CliQ \u0648\u0627\u0644\u062F\u0641\u0639 \u0627\u0644\u0625\u0644\u0643\u062A\u0631\u0648\u0646\u064A \u0642\u064A\u062F \u0627\u0644\u062A\u0633\u0648\u064A\u0629", type: A, parent: "11", key: "EPAY_CLEARING" },
  { code: "1105", name: "\u0627\u0644\u0634\u064A\u0643\u0627\u062A \u0627\u0644\u0648\u0627\u0631\u062F\u0629 \u0641\u064A \u0627\u0644\u062E\u0632\u0646\u0629", type: A, parent: "11", key: "CHEQUES_ON_HAND" },
  { code: "1106", name: "\u0627\u0644\u0634\u064A\u0643\u0627\u062A \u0627\u0644\u0645\u0648\u062F\u0639\u0629 \u0642\u064A\u062F \u0627\u0644\u062A\u062D\u0635\u064A\u0644", type: A, parent: "11", key: "CHEQUES_UNDER_COLLECTION" },
  { code: "1107", name: "\u0630\u0645\u0645 \u0627\u0644\u0645\u0631\u0636\u0649", type: A, parent: "11", key: "AR_PATIENTS" },
  { code: "1108", name: "\u0630\u0645\u0645 \u0634\u0631\u0643\u0627\u062A \u0627\u0644\u062A\u0623\u0645\u064A\u0646", type: A, parent: "11", key: "AR_INSURANCE" },
  { code: "1109", name: "\u0633\u0644\u0641 \u0627\u0644\u0645\u0648\u0638\u0641\u064A\u0646", type: A, parent: "11", key: "EMPLOYEE_ADVANCES" },
  { code: "1110", name: "\u0627\u0644\u0645\u062E\u0632\u0648\u0646", type: A, parent: "11", key: "INVENTORY" },
  { code: "1111", name: "\u0630\u0645\u0645 \u0645\u062F\u064A\u0646\u0629 \u0623\u062E\u0631\u0649", type: A, parent: "11", key: "AR_OTHER" },
  { code: "12", name: "\u0627\u0644\u0623\u0635\u0648\u0644 \u0627\u0644\u062B\u0627\u0628\u062A\u0629", type: A, group: true, parent: "1", key: "FIXED_ASSETS_GROUP" },
  { code: "1201", name: "\u0627\u0644\u0623\u062C\u0647\u0632\u0629 \u0648\u0627\u0644\u0645\u0639\u062F\u0627\u062A \u0627\u0644\u0637\u0628\u064A\u0629", type: A, parent: "12", key: "FA_MEDICAL" },
  { code: "1202", name: "\u0627\u0644\u0623\u062B\u0627\u062B", type: A, parent: "12", key: "FA_FURNITURE" },
  { code: "1203", name: "\u0623\u062C\u0647\u0632\u0629 \u0627\u0644\u0643\u0645\u0628\u064A\u0648\u062A\u0631", type: A, parent: "12", key: "FA_COMPUTERS" },
  { code: "1204", name: "\u0623\u0635\u0648\u0644 \u062B\u0627\u0628\u062A\u0629 \u0623\u062E\u0631\u0649", type: A, parent: "12", key: "FA_OTHER" },
  { code: "1209", name: "\u0645\u062C\u0645\u0639 \u0627\u0644\u0625\u0647\u0644\u0627\u0643", type: A, nature: "CREDIT", parent: "12", key: "ACCUM_DEPRECIATION" },
  { code: "2", name: "\u0627\u0644\u0627\u0644\u062A\u0632\u0627\u0645\u0627\u062A", type: L, group: true },
  { code: "21", name: "\u0627\u0644\u0627\u0644\u062A\u0632\u0627\u0645\u0627\u062A \u0627\u0644\u0645\u062A\u062F\u0627\u0648\u0644\u0629", type: L, group: true, parent: "2" },
  { code: "2101", name: "\u0627\u0644\u0645\u0648\u0631\u062F\u0648\u0646", type: L, parent: "21", key: "AP_SUPPLIERS" },
  { code: "2102", name: "\u0627\u0644\u0634\u064A\u0643\u0627\u062A \u0627\u0644\u0635\u0627\u062F\u0631\u0629", type: L, parent: "21", key: "CHEQUES_ISSUED" },
  { code: "2103", name: "\u0627\u0644\u0631\u0648\u0627\u062A\u0628 \u0627\u0644\u0645\u0633\u062A\u062D\u0642\u0629", type: L, parent: "21", key: "SALARIES_PAYABLE" },
  { code: "2104", name: "\u0627\u0644\u0645\u0635\u0631\u0648\u0641\u0627\u062A \u0627\u0644\u0645\u0633\u062A\u062D\u0642\u0629", type: L, parent: "21", key: "ACCRUED_EXPENSES" },
  { code: "2105", name: "\u0645\u0628\u0627\u0644\u063A \u0645\u062F\u0641\u0648\u0639\u0629 \u0628\u0627\u0644\u0632\u064A\u0627\u062F\u0629 \u0645\u0646 \u0627\u0644\u0645\u0631\u0636\u0649", type: L, parent: "21", key: "PATIENT_CREDITS" },
  { code: "2106", name: "\u0636\u0631\u064A\u0628\u0629 \u0627\u0644\u0645\u0628\u064A\u0639\u0627\u062A \u0627\u0644\u0645\u0633\u062A\u062D\u0642\u0629", type: L, parent: "21", key: "SALES_TAX" },
  { code: "2107", name: "\u0630\u0645\u0645 \u0627\u0644\u0645\u062E\u062A\u0628\u0631 \u0627\u0644\u062E\u0627\u0631\u062C\u064A", type: L, parent: "21", key: "AP_LAB" },
  { code: "2109", name: "\u0627\u0644\u062A\u0632\u0627\u0645\u0627\u062A \u0623\u062E\u0631\u0649", type: L, parent: "21", key: "OTHER_LIABILITIES" },
  { code: "3", name: "\u062D\u0642\u0648\u0642 \u0627\u0644\u0645\u0644\u0643\u064A\u0629", type: E, group: true },
  { code: "3101", name: "\u0631\u0623\u0633 \u0627\u0644\u0645\u0627\u0644", type: E, parent: "3", key: "CAPITAL" },
  { code: "3102", name: "\u0627\u0644\u0623\u0631\u0628\u0627\u062D \u0627\u0644\u0645\u062D\u062A\u062C\u0632\u0629", type: E, parent: "3", key: "RETAINED_EARNINGS" },
  { code: "3103", name: "\u0635\u0627\u0641\u064A \u0623\u0631\u0628\u0627\u062D \u0627\u0644\u0633\u0646\u0629", type: E, parent: "3", key: "CURRENT_YEAR_PROFIT" },
  { code: "3104", name: "\u0627\u0644\u0645\u0633\u062D\u0648\u0628\u0627\u062A \u0627\u0644\u0634\u062E\u0635\u064A\u0629", type: E, nature: "DEBIT", parent: "3", key: "DRAWINGS" },
  { code: "3105", name: "\u062D\u0633\u0627\u0628 \u0627\u0644\u0623\u0631\u0635\u062F\u0629 \u0627\u0644\u0627\u0641\u062A\u062A\u0627\u062D\u064A\u0629", type: E, parent: "3", key: "OPENING_BALANCES" },
  { code: "4", name: "\u0627\u0644\u0625\u064A\u0631\u0627\u062F\u0627\u062A", type: R, group: true },
  { code: "4101", name: "\u0625\u064A\u0631\u0627\u062F\u0627\u062A \u0627\u0644\u0643\u0634\u0641 \u0627\u0644\u0637\u0628\u064A", type: R, parent: "4", key: "REV_CONSULTATION" },
  { code: "4102", name: "\u0625\u064A\u0631\u0627\u062F\u0627\u062A \u0627\u0644\u062A\u062D\u0627\u0644\u064A\u0644 \u0627\u0644\u0645\u062E\u0628\u0631\u064A\u0629", type: R, parent: "4", key: "REV_LAB" },
  { code: "4103", name: "\u0625\u064A\u0631\u0627\u062F\u0627\u062A \u0627\u0644\u062E\u062F\u0645\u0627\u062A \u0627\u0644\u0637\u0628\u064A\u0629", type: R, parent: "4", key: "REV_SERVICES" },
  { code: "4104", name: "\u0625\u064A\u0631\u0627\u062F\u0627\u062A \u0627\u0644\u0623\u062F\u0648\u064A\u0629 \u0648\u0627\u0644\u0645\u0633\u062A\u0644\u0632\u0645\u0627\u062A", type: R, parent: "4", key: "REV_MEDICATION" },
  { code: "4109", name: "\u0625\u064A\u0631\u0627\u062F\u0627\u062A \u0623\u062E\u0631\u0649", type: R, parent: "4", key: "REV_OTHER" },
  { code: "4190", name: "\u062E\u0635\u0648\u0645\u0627\u062A \u0645\u0645\u0646\u0648\u062D\u0629 \u0644\u0644\u0645\u0631\u0636\u0649", type: R, nature: "DEBIT", parent: "4", key: "DISCOUNTS_GIVEN" },
  { code: "5", name: "\u0627\u0644\u0645\u0635\u0631\u0648\u0641\u0627\u062A", type: X, group: true },
  { code: "5101", name: "\u0627\u0644\u0631\u0648\u0627\u062A\u0628 \u0648\u0627\u0644\u0623\u062C\u0648\u0631", type: X, parent: "5", key: "SALARIES" },
  { code: "5102", name: "\u0627\u0644\u0625\u064A\u062C\u0627\u0631", type: X, parent: "5", key: "EXP_RENT" },
  { code: "5103", name: "\u0627\u0644\u0643\u0647\u0631\u0628\u0627\u0621 \u0648\u0627\u0644\u0645\u064A\u0627\u0647", type: X, parent: "5", key: "EXP_UTILITIES" },
  { code: "5104", name: "\u0627\u0644\u0625\u0646\u062A\u0631\u0646\u062A \u0648\u0627\u0644\u0627\u062A\u0635\u0627\u0644\u0627\u062A", type: X, parent: "5", key: "EXP_TELECOM" },
  { code: "5105", name: "\u0627\u0644\u0645\u0633\u062A\u0644\u0632\u0645\u0627\u062A \u0627\u0644\u0637\u0628\u064A\u0629", type: X, parent: "5", key: "EXP_MEDICAL_SUPPLIES" },
  { code: "5106", name: "\u0627\u0644\u0645\u0634\u062A\u0631\u064A\u0627\u062A", type: X, parent: "5", key: "EXP_PURCHASES" },
  { code: "5107", name: "\u0627\u0644\u0635\u064A\u0627\u0646\u0629", type: X, parent: "5", key: "EXP_MAINTENANCE" },
  { code: "5108", name: "\u0627\u0644\u062A\u0633\u0648\u064A\u0642 \u0648\u0627\u0644\u0625\u0639\u0644\u0627\u0646\u0627\u062A", type: X, parent: "5", key: "EXP_MARKETING" },
  { code: "5109", name: "\u0627\u0644\u0639\u0645\u0648\u0644\u0627\u062A \u0627\u0644\u0628\u0646\u0643\u064A\u0629", type: X, parent: "5", key: "BANK_CHARGES" },
  { code: "5110", name: "\u0645\u0635\u0631\u0648\u0641\u0627\u062A \u0627\u0644\u0641\u064A\u0632\u0627", type: X, parent: "5", key: "VISA_FEES" },
  { code: "5111", name: "\u0627\u0644\u0625\u0647\u0644\u0627\u0643", type: X, parent: "5", key: "DEPRECIATION" },
  { code: "5112", name: "\u0627\u0644\u0645\u0635\u0631\u0648\u0641\u0627\u062A \u0627\u0644\u0625\u062F\u0627\u0631\u064A\u0629", type: X, parent: "5", key: "EXP_ADMIN" },
  { code: "5113", name: "\u062A\u0643\u0644\u0641\u0629 \u0627\u0644\u0623\u062F\u0648\u064A\u0629 \u0648\u0627\u0644\u0645\u0633\u062A\u0644\u0632\u0645\u0627\u062A \u0627\u0644\u0645\u0628\u0627\u0639\u0629", type: X, parent: "5", key: "COGS" },
  { code: "5114", name: "\u062F\u064A\u0648\u0646 \u0645\u0634\u0637\u0648\u0628\u0629", type: X, parent: "5", key: "BAD_DEBTS" },
  { code: "5115", name: "\u0641\u0631\u0648\u0642\u0627\u062A \u0627\u0644\u062C\u0631\u062F", type: X, parent: "5", key: "COUNT_DIFFERENCES" },
  { code: "5116", name: "\u062A\u0643\u0644\u0641\u0629 \u062A\u062D\u0627\u0644\u064A\u0644 \u0627\u0644\u0645\u062E\u062A\u0628\u0631 \u0627\u0644\u062E\u0627\u0631\u062C\u064A", type: X, parent: "5", key: "EXP_LAB_COST" },
  { code: "5199", name: "\u0645\u0635\u0631\u0648\u0641\u0627\u062A \u0623\u062E\u0631\u0649", type: X, parent: "5", key: "EXP_OTHER" }
];
const NATURE_OF = { ASSET: "DEBIT", EXPENSE: "DEBIT", LIABILITY: "CREDIT", EQUITY: "CREDIT", REVENUE: "CREDIT" };
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  CHART_OF_ACCOUNTS,
  NATURE_OF
});
