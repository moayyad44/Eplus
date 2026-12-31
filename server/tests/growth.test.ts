import { beforeAll, describe, expect, it } from 'vitest';
import bcrypt from 'bcryptjs';
import { prisma } from '../src/lib/prisma';
import { recordContact } from '../src/modules/growth/leads';
import { emergencyHits, loadGrowthConfig } from '../src/modules/growth/config';
import { login, type Client } from './helpers';

/** AI Growth foundation: CRM without duplicates, knowledge that agents only see once approved, permissions. */
let admin: Client, reception: Client, doctor: Client, other: Client;
let receptionId: string;

beforeAll(async () => {
  const role = await prisma.role.create({ data: { key: 'growth_agent_staff', name: 'متابعة عملاء', permissions: { create: ['growth.access', 'growth.leads.view', 'growth.leads.manage'].map((permissionKey) => ({ permissionKey })) } } });
  await prisma.user.create({ data: { username: 'growth.other', fullName: 'موظف متابعة', passwordHash: await bcrypt.hash('Test@12345', 4), roleId: role.id } });
  [admin, reception, doctor, other] = await Promise.all([login('admin'), login('reception'), login('dr.ahmad'), login('growth.other')]);
  receptionId = (await prisma.user.findUniqueOrThrow({ where: { username: 'reception' } })).id;
});

describe('access', () => {
  it('needs growth.access; the receptionist has it by default, the doctor does not', async () => {
    expect((await doctor.get('/api/growth/leads')).status).toBe(403);
    expect((await reception.get('/api/growth/leads')).status).toBe(200);
  });
  it('staff cannot approve knowledge, change prices shown, or switch agents on', async () => {
    expect((await reception.post('/api/growth/services', { name: 'محاولة' })).status).toBe(403);
    expect((await reception.put('/api/growth/config', { agents: { social: { enabled: true } } })).status).toBe(403);
    expect((await reception.get('/api/growth/knowledge/agent-view')).status).toBe(403);
  });
});

describe('leads (CRM)', () => {
  it('one person = one record: the same phone in any format is refused as a duplicate', async () => {
    const a = await reception.post('/api/growth/leads', { fullName: 'سامي', phone: '0791234567', source: 'WHATSAPP' });
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    expect(a.body.phone).toBe('0791234567');
    const b = await reception.post('/api/growth/leads', { fullName: 'سامي ثاني', phone: '+962 79 123 4567', source: 'PHONE' });
    expect(b.status).toBe(409);
    expect(b.body.details?.leadId ?? b.body.error?.details?.leadId ?? JSON.stringify(b.body)).toContain(a.body.id);
  });

  it('a contact from another channel with the same phone joins the same lead and keeps the channel id', async () => {
    const r = await prisma.$transaction((tx) => recordContact(tx, { channel: 'PHONE', externalId: '+962791234567', actor: 'voice' }));
    expect(r.created).toBe(false);
    const again = await prisma.$transaction((tx) => recordContact(tx, { channel: 'INSTAGRAM', externalId: 'ig-555', displayName: 'sami.jo', actor: 'social' }));
    expect(again.created).toBe(true); // Instagram gives no phone: a separate record until staff merge them
    const merged = await admin.post(`/api/growth/leads/${again.lead.id}/merge`, { intoId: r.lead.id });
    expect(merged.status, JSON.stringify(merged.body)).toBe(200);
    // Next Instagram message lands on the kept record.
    const third = await prisma.$transaction((tx) => recordContact(tx, { channel: 'INSTAGRAM', externalId: 'ig-555', actor: 'social' }));
    expect(third.lead.id).toBe(r.lead.id);
    const detail = await admin.get(`/api/growth/leads/${r.lead.id}`);
    expect(detail.body.identities.map((i: { channel: string }) => i.channel).sort()).toEqual(['INSTAGRAM', 'PHONE']);
  });

  it('two simultaneous first contacts with one phone never create two leads', async () => {
    const results = await Promise.all([1, 2, 3].map(() => prisma.$transaction((tx) => recordContact(tx, { channel: 'WHATSAPP', externalId: '0781112223', actor: 'social' }))));
    expect(new Set(results.map((r) => r.lead.id)).size).toBe(1);
    expect(await prisma.growthLead.count({ where: { phone: '0781112223', mergedIntoId: null } })).toBe(1);
  });

  it('status flow records the dates; "not interested" needs a reason; visited counts in the overview', async () => {
    const l = (await reception.post('/api/growth/leads', { fullName: 'ليلى', phone: '0772223334', source: 'MESSENGER' })).body;
    expect((await reception.post(`/api/growth/leads/${l.id}/status`, { status: 'NOT_INTERESTED' })).status).toBe(400);
    expect((await reception.post(`/api/growth/leads/${l.id}/status`, { status: 'APPOINTMENT_CONFIRMED' })).status).toBe(200);
    expect((await reception.post(`/api/growth/leads/${l.id}/status`, { status: 'VISITED' })).status).toBe(200);
    const row = await prisma.growthLead.findUniqueOrThrow({ where: { id: l.id } });
    expect(row.confirmedAt).toBeTruthy();
    expect(row.visitedAt).toBeTruthy();
    const o = await admin.get('/api/growth/overview');
    expect(o.status).toBe(200);
    expect(o.body.visited).toBeGreaterThanOrEqual(1);
    expect(o.body.bySource.find((s: { source: string }) => s.source === 'MESSENGER').visited).toBeGreaterThanOrEqual(1);
  });

  it('staff without "view all" see only their own and unassigned leads', async () => {
    const l = (await admin.post('/api/growth/leads', { fullName: 'مسند للاستقبال', phone: '0795556667', source: 'PHONE' })).body;
    expect((await admin.post(`/api/growth/leads/${l.id}/assign`, { userId: receptionId })).status).toBe(200);
    expect((await reception.get(`/api/growth/leads/${l.id}`)).status).toBe(200);
    expect((await other.get(`/api/growth/leads/${l.id}`)).status).toBe(404);
    const list = await other.get('/api/growth/leads?pageSize=200');
    expect(list.body.items.map((i: { id: string }) => i.id)).not.toContain(l.id);
  });

  it('do-not-contact stops follow-up and withdraws marketing consent', async () => {
    const l = (await reception.post('/api/growth/leads', { fullName: 'لا تتواصل', phone: '0796667778', source: 'WHATSAPP', marketingConsent: true, nextFollowUpAt: new Date(Date.now() + 86400000).toISOString() })).body;
    expect((await reception.post(`/api/growth/leads/${l.id}/do-not-contact`, { value: true, note: 'طلب العميل' })).status).toBe(200);
    const row = await prisma.growthLead.findUniqueOrThrow({ where: { id: l.id } });
    expect(row).toMatchObject({ doNotContact: true, marketingConsent: false, nextFollowUpAt: null });
  });

  it('links to an existing patient by phone instead of creating a new file, and shows results since first contact', async () => {
    const p = await prisma.patient.findFirstOrThrow({ where: { deletedAt: null } });
    const created = await reception.post('/api/growth/leads', { fullName: p.fullName, phone: p.phone, source: 'WALK_IN' });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const l = created.body;
    const d = await reception.get(`/api/growth/leads/${l.id}`);
    expect(d.body.patientMatches.map((m: { id: string }) => m.id)).toContain(p.id);
    expect((await reception.post(`/api/growth/leads/${l.id}/link-patient`, { patientId: p.id })).status).toBe(200);
    const after = await reception.get(`/api/growth/leads/${l.id}`);
    expect(after.body.patient.id).toBe(p.id);
    expect(after.body.results).toMatchObject({ visits: expect.any(Number), revenue: expect.any(Number) });
  });
});

describe('knowledge base', () => {
  it('agents only see approved entries and only prices marked publishable', async () => {
    const svc = await prisma.service.findFirstOrThrow({ where: { deletedAt: null, isActive: true, price: { gt: 0 } } });
    const hidden = await prisma.service.findFirstOrThrow({ where: { deletedAt: null, isActive: true, id: { not: svc.id } } });
    const line = await admin.post('/api/growth/services', { name: 'العلاج الطبيعي', items: [{ serviceId: svc.id, publishPrice: true }, { serviceId: hidden.id, publishPrice: false }] });
    expect(line.status, JSON.stringify(line.body)).toBe(201);

    const draft = await reception.post('/api/growth/knowledge', { category: 'FAQ', title: 'هل يوجد موقف سيارات؟', content: 'نعم يوجد موقف أمام العيادة', approve: true });
    expect(draft.status).toBe(201);
    expect(draft.body.status).toBe('DRAFT'); // staff cannot approve, even when asking to
    const approved = await admin.post('/api/growth/knowledge', { category: 'HOURS', title: 'ساعات الدوام', content: 'يومياً من 9 صباحاً حتى 10 مساءً' });
    expect(approved.body.status).toBe('APPROVED');

    let view = (await admin.get('/api/growth/knowledge/agent-view')).body;
    expect(view.knowledge.map((k: { id: string }) => k.id)).toContain(approved.body.id);
    expect(view.knowledge.map((k: { id: string }) => k.id)).not.toContain(draft.body.id);
    const offerings = view.services.find((s: { name: string }) => s.name === 'العلاج الطبيعي').offerings;
    expect(offerings.find((o: { name: string }) => o.name === svc.name).price).toBe(Number(svc.price));
    expect(offerings.find((o: { name: string }) => o.name === hidden.name).price).toBeNull();

    // Staff cannot change an approved entry; an approver can, and archiving removes it from the agents.
    expect((await reception.put(`/api/growth/knowledge/${approved.body.id}`, { content: 'تغيير' })).status).toBe(403);
    expect((await admin.post(`/api/growth/knowledge/${approved.body.id}/archive`, {})).status).toBe(200);
    view = (await admin.get('/api/growth/knowledge/agent-view')).body;
    expect(view.knowledge.map((k: { id: string }) => k.id)).not.toContain(approved.body.id);
  });

  it('an unanswered question becomes approved knowledge once the manager answers it; repeats are counted once', async () => {
    const q1 = await reception.post('/api/growth/questions', { question: 'هل الحجامة متوفرة للنساء؟', channel: 'WHATSAPP' });
    const q2 = await reception.post('/api/growth/questions', { question: 'هل الحجامة متوفرة للنساء؟', channel: 'INSTAGRAM' });
    expect(q2.body.id).toBe(q1.body.id);
    expect(q2.body.askedCount).toBe(2);
    const a = await admin.post(`/api/growth/questions/${q1.body.id}/answer`, { content: 'نعم، تقدمها أخصائية' });
    expect(a.status, JSON.stringify(a.body)).toBe(200);
    const view = (await admin.get('/api/growth/knowledge/agent-view')).body;
    expect(view.knowledge.some((k: { content: string }) => k.content === 'نعم، تقدمها أخصائية')).toBe(true);
  });
});

describe('agents settings and safety rules', () => {
  it('each agent is off by default and switched on its own; changes are audited', async () => {
    const c = await admin.get('/api/growth/config');
    expect(c.body.agents).toMatchObject({ voice: { enabled: false }, social: { enabled: false }, cmo: { enabled: false } });
    const u = await admin.put('/api/growth/config', { agents: { social: { enabled: true } } });
    expect(u.status, JSON.stringify(u.body)).toBe(200);
    const cfg = await loadGrowthConfig();
    expect(cfg.agents.social.enabled).toBe(true);
    expect(cfg.agents.voice.enabled).toBe(false);
    expect(await prisma.auditLog.count({ where: { action: 'growth.config.update' } })).toBeGreaterThan(0);
    expect((await admin.put('/api/growth/config', { followUp: { delaysHours: [24], maxAttempts: 3 } })).status).toBe(400);
  });

  it('emergency words are caught by code whatever the spelling', () => {
    const kw = ['ألم بالصدر', 'ضيق نفس'];
    expect(emergencyHits('عندي الم بالصدر من الصبح', kw)).toEqual(['ألم بالصدر']);
    expect(emergencyHits('بدي احجز مساج', kw)).toEqual([]);
  });
});
