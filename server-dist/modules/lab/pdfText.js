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
var pdfText_exports = {};
__export(pdfText_exports, {
  pdfLines: () => pdfLines
});
module.exports = __toCommonJS(pdfText_exports);
const esm = new Function("m", "return import(m)");
async function loadPdfjs() {
  try {
    return await esm("pdfjs-dist/legacy/build/pdf.mjs");
  } catch {
    return await import("pdfjs-dist/legacy/build/pdf.mjs");
  }
}
async function pdfLines(data) {
  const pdfjs = await loadPdfjs();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data), useSystemFonts: false, isEvalSupported: false, disableFontFace: true, verbosity: 0 }).promise;
  const out = [];
  try {
    for (let p = 1; p <= Math.min(doc.numPages, 30); p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      const rows = [];
      for (const it of tc.items) {
        const s = it.str.normalize("NFKC").replace(/[‎‏‪-‮]/g, "");
        if (!s.trim()) continue;
        const x = it.transform[4], y = it.transform[5];
        let row = rows.find((r) => Math.abs(r.y - y) < 3);
        if (!row) {
          row = { y, words: [] };
          rows.push(row);
        }
        row.words.push({ x, x2: x + it.width, s: s.trim() });
      }
      rows.sort((a, b) => b.y - a.y);
      for (const r of rows) {
        r.words.sort((a, b) => a.x - b.x);
        const words = [];
        for (const w of r.words) {
          const last = words[words.length - 1];
          if (last && w.x - last.x2 < 2.5) {
            last.s += (w.x - last.x2 > 0.8 ? " " : "") + w.s;
            last.x2 = w.x2;
          } else words.push({ ...w });
        }
        out.push({ page: p, y: r.y, words, text: words.map((w) => w.s).join(" ") });
      }
      page.cleanup();
    }
  } finally {
    await doc.destroy();
  }
  return out;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  pdfLines
});
