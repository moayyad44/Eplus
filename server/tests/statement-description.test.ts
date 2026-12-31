import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { processPending } from '../src/modules/accounting/link';
import { login, type Client } from './helpers';

/** A cash account statement reads on its own: each row shows what the movement was, not just «نقداً (Cash)». */
let admin: Client;
const Y = new Date().getFullYear();
let saved: unknown;
let cash: string, other: string;
const stmt = async (from: string, to: string) => (await admin.get(`/api/accounting/reports/statement?accountId=${cash}&from=${from}&to=${to}`)).body;

beforeAll(async () => {
  admin = await login('admin');
  saved = (await prisma.setting.findUniqueOrThrow({ where: { key: 'accounting' } })).value;
  const cur = saved as Record<string, unknown>;
  if (!cur.startDate) await prisma.setting.update({ where: { key: 'accounting' }, data: { value: { ...cur, startDate: `${Y}-01-01` } } });
  cash = (await prisma.account.findUniqueOrThrow({ where: { systemKey: 'CASH_MAIN' } })).id;
  other = (await prisma.account.findUniqueOrThrow({ where: { systemKey: 'EXP_OTHER' } })).id;
});
afterAll(async () => { await prisma.setting.update({ where: { key: 'accounting' }, data: { value: saved as object } }); });

describe('account statement descriptions', () => {
  it('an older entry whose cash line only says «نقداً (Cash)» shows the entry statement, the label as a note', async () => {
    const r = await admin.post('/api/accounting/journal', { date: `${Y}-04-14`, description: 'مصروف: زيارة منزلية — أجور الدكتور فيصل', lines: [{ accountId: other, debit: 5 }, { accountId: cash, credit: 5, description: 'نقداً (Cash)' }] });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const row = (await stmt(`${Y}-04-14`, `${Y}-04-14`)).rows.find((x: { entryId: string }) => x.entryId === r.body.id);
    expect([row.description, row.note]).toEqual(['مصروف: زيارة منزلية — أجور الدكتور فيصل', 'نقداً (Cash)']);
  });

  it('a new expense paid in cash carries its full statement on the cash line', async () => {
    const cat = await prisma.expenseCategory.findFirstOrThrow({ where: { name: 'صيانة' } });
    const e = await admin.post('/api/expenses', { categoryId: cat.id, amount: 12, expenseDate: `${Y}-04-15`, description: 'صيانة المكيف' });
    expect(e.status, JSON.stringify(e.body)).toBe(201);
    await processPending(5000);
    const entry = await prisma.journalEntry.findUniqueOrThrow({ where: { sourceKey: `expense:${e.body.id}` }, include: { lines: true } });
    expect(entry.lines.find((l) => l.accountId === cash)!.description).toBe('مصروف: صيانة — صيانة المكيف (نقداً)');
    const row = (await stmt(`${Y}-04-15`, `${Y}-04-15`)).rows.find((x: { entryId: string }) => x.entryId === entry.id);
    expect([row.description, row.note]).toEqual(['مصروف: صيانة — صيانة المكيف (نقداً)', null]);
  });
});
