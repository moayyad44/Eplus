import { normalizePhone } from '../../lib/phone';

/**
 * Message texts are written in EmergencyPlus with named variables ({patient_name}…). Meta only knows numbered ones
 * ({{1}}, {{2}}…), so each text becomes the exact template body to register with Meta, and the values are sent in
 * the same order. One source of truth: the text the manager edits here.
 */
export const VARIABLES = ['patient_name', 'clinic_name', 'birthday', 'last_visit', 'invoice_number', 'review_link'] as const;
export type VarName = (typeof VARIABLES)[number];
export type Vars = Partial<Record<VarName, string | null>>;

const VAR_RE = /\{([a-z_]+)\}/g;

/** Variables used by a text, in order of first appearance (unknown names are reported, not sent). */
export function variablesOf(text: string) {
  const used: VarName[] = [];
  const unknown: string[] = [];
  for (const m of text.matchAll(VAR_RE)) {
    const v = m[1];
    if ((VARIABLES as readonly string[]).includes(v)) { if (!used.includes(v as VarName)) used.push(v as VarName); }
    else if (!unknown.includes(v)) unknown.push(v);
  }
  return { used, unknown };
}

/** The body to register with Meta ({{1}}…), and Meta's rules that would get the template rejected. */
export function metaTemplate(text: string) {
  const { used, unknown } = variablesOf(text);
  const body = text.replace(VAR_RE, (all, v: string) => { const i = used.indexOf(v as VarName); return i < 0 ? all : `{{${i + 1}}}`; });
  const problems: string[] = [];
  if (unknown.length) problems.push(`متغيرات غير معروفة: ${unknown.map((u) => `{${u}}`).join('، ')}`);
  if (/^\s*\{\{\d+\}\}/.test(body)) problems.push('ميتا لا تقبل نصاً يبدأ بمتغير');
  if (/\{\{\d+\}\}\s*$/.test(body)) problems.push('ميتا لا تقبل نصاً ينتهي بمتغير');
  if (/\{\{\d+\}\}\s*\{\{\d+\}\}/.test(body)) problems.push('ميتا لا تقبل متغيرين متتاليين بدون كلام بينهما');
  if (body.length > 1024) problems.push('النص أطول من 1024 حرف');
  return { body, variables: used, problems };
}

/** Values of a text's variables in Meta's order; a missing value is reported (never sent empty). */
export function paramsFor(text: string, vars: Vars) {
  const { used } = variablesOf(text);
  const missing = used.filter((v) => !vars[v]);
  // Meta refuses new lines / tabs / long runs of spaces inside a value.
  const params = used.map((v) => String(vars[v] ?? '').replace(/[\n\t]+/g, ' ').replace(/ {4,}/g, '   ').trim());
  return { params, missing };
}

/** The text as the patient will read it. */
export const render = (text: string, vars: Vars) => text.replace(VAR_RE, (all, v: string) => (vars[v as VarName] ? String(vars[v as VarName]) : all));

/** International number for WhatsApp (962 7X XXX XXXX for Jordanian mobiles), or null when not usable. */
export function waNumber(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const p = normalizePhone(raw);
  if (/^07[789]\d{7}$/.test(p)) return `962${p.slice(1)}`;
  if (/^00\d{8,15}$/.test(p)) return p.slice(2);
  if (/^962(7[789]\d{7})$/.test(p)) return p;
  if (/^0/.test(p)) return null; // local landline / short number: no WhatsApp
  return /^[1-9]\d{9,14}$/.test(p) ? p : null;
}
