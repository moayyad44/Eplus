import { Router } from 'express';
import { z } from 'zod';
import { InvoiceStatus, Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { ah, nullableStr, optionalDate, pageQuery, paged, paginate, sortBy } from '../../lib/http';
import { parse } from '../../lib/validate';
import { audit } from '../../lib/audit';
import { badRequest, forbidden, notFound } from '../../lib/errors';
import { requireAnyPerm, requirePerm } from '../../middleware/auth';
import { ageFrom, rangeFromQuery } from '../../lib/dates';
import { flushInvoice } from '../einvoice/service';
import { addPayment, buildInvoice, cancelInvoice, changeInvoiceDate, changePaymentDate, editIssuedInvoice, issueInvoice, overpaidOf, recomputeInvoice, requestedInvoiceDate } from './service';
import { enqueueInvoicePayments } from '../accounting/link';
import { trackVisa } from '../accounting/visa';

export const billingRouter = Router();

const itemSchema = z.object({
  serviceId: z.string().uuid(),
  quantity: z.coerce.number().positive('الكمية يجب أن تكون أكبر من صفر').max(10000),
  unitPrice: z.coerce.number().min(0).max(1_000_000).nullable().optional(),
  discount: z.coerce.number().min(0).max(1_000_000).nullable().optional(),
  overrideApproval: z.boolean().optional(),
  insuranceShare: z.coerce.number().min(0).max(1_000_000).nullable().optional(),
});
const invoiceBody = z.object({
  patientId: z.string().uuid('اختر المريض'),
  visitId: z.string().uuid().nullable().optional(),
  doctorId: z.string().uuid().nullable().optional(),
  templateId: z.string().uuid().nullable().optional(),
  payerType: z.enum(['SELF_PAY', 'INSURANCE']).optional(),
  patientInsuranceId: z.string().uuid().nullable().optional(),
  items: z.array(itemSchema).max(100),
  invoiceDiscount: z.coerce.number().min(0).default(0),
  notes: nullableStr(1000),
  /** Invoice date (YYYY-MM-DD). Omitted or today = the moment of issue; earlier needs invoices.backdate. */
  invoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'تاريخ غير صالح').nullable().optional(),
  issue: z.boolean().default(true),
  payment: z
    .object({ amount: z.coerce.number().positive(), methodId: z.string().uuid(), reference: nullableStr(100), notes: nullableStr(300) })
    .nullable()
    .optional(),
});
const paymentBody = z.object({
  amount: z.coerce.number().positive('المبلغ يجب أن يكون أكبر من صفر').max(1_000_000),
  methodId: z.string().uuid('اختر طريقة الدفع'),
  reference: nullableStr(100),
  notes: nullableStr(300),
  paidAt: optionalDate,
});

const detailInclude = {
  patient: { select: { id: true, fullName: true, fileNumber: true, phone: true, gender: true, dateOfBirth: true, address: true } },
  doctor: { select: { id: true, fullName: true, specialty: true } },
  visit: { select: { id: true, visitNumber: true, arrivedAt: true, status: true } },
  template: { select: { id: true, name: true } },
  items: { orderBy: { sortOrder: 'asc' }, include: { authorization: { select: { id: true, requestNumber: true, approvalNumber: true } } } },
  insuranceCompany: { select: { id: true, nameAr: true, nameEn: true } },
  insuranceContract: { select: { id: true, name: true } },
  patientInsurance: { select: { id: true, memberId: true, cardNumber: true, policyNumber: true, priority: true, endDate: true, status: true } },
  claim: { select: { id: true, claimNumber: true, status: true, workflowStatus: true, submittedAmount: true, insuranceAmount: true, approvedAmount: true, rejectedAmount: true, paidAmount: true, transferredAmount: true, writtenOffAmount: true, outstandingAmount: true } },
  payments: { orderBy: { paidAt: 'asc' }, include: { method: { select: { id: true, name: true, code: true } } } },
} satisfies Prisma.InvoiceInclude;

async function loadInvoice(id: string) {
  const inv = await prisma.invoice.findUnique({ where: { id }, include: detailInclude });
  if (!inv) throw notFound('الفاتورة غير موجودة');
  const userIds = [inv.createdById, inv.cancelledById, ...inv.payments.flatMap((p) => [p.receivedById, p.voidedById])].filter(Boolean) as string[];
  const users = await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } });
  // An issued insurance invoice can be corrected in place while it was sent nowhere: no national e-invoicing
  // document and its claim not sent to the company (the server checks again on save).
  const c = inv.claim;
  const claimOpen = !c || c.status === 'CANCELLED' || (['DRAFT', 'READY'].includes(c.workflowStatus) && [c.approvedAmount, c.rejectedAmount, c.paidAmount, c.transferredAmount, c.writtenOffAmount, c.submittedAmount].every((v) => Number(v) === 0));
  const editableIssued = inv.payerType === 'INSURANCE' && !['DRAFT', 'CANCELLED'].includes(inv.status) && claimOpen
    && !(await prisma.eInvoice.count({ where: { invoiceId: inv.id, status: { not: 'VOID' } } }));
  return { ...inv, editableIssued, overpaid: overpaidOf(inv), patient: { ...inv.patient, age: ageFrom(inv.patient.dateOfBirth) }, userNames: Object.fromEntries(users.map((u) => [u.id, u.fullName])) };
}

// ── Invoices ──

billingRouter.get(
  '/invoices',
  requirePerm('invoices.view'),
  ah(async (req, res) => {
    const q = parse(
      pageQuery.extend({
        status: z.nativeEnum(InvoiceStatus).optional(), patientId: z.string().uuid().optional(), doctorId: z.string().uuid().optional(),
        visitId: z.string().uuid().optional(), from: z.string().optional(), to: z.string().optional(),
        payerType: z.enum(['SELF_PAY', 'INSURANCE']).optional(), insuranceCompanyId: z.string().uuid().optional(), noVisit: z.enum(['1']).optional(),
      }),
      req.query,
    );
    const where: Prisma.InvoiceWhereInput = {
      ...(q.status && { status: q.status }),
      ...(q.patientId && { patientId: q.patientId }),
      ...(q.doctorId && { doctorId: q.doctorId }),
      ...(q.visitId && { visitId: q.visitId }),
      ...(q.noVisit && { visitId: null }),
      ...(q.payerType && { payerType: q.payerType }),
      ...(q.insuranceCompanyId && { insuranceCompanyId: q.insuranceCompanyId }),
      // Period filter by invoice date (drafts without one by creation date).
      ...(q.from && (({ from, to }) => ({ AND: [{ OR: [{ issuedAt: { gte: from, lte: to } }, { issuedAt: null, createdAt: { gte: from, lte: to } }] }] }))(rangeFromQuery(q.from, q.to))),
      ...(q.q && { OR: [{ invoiceNumber: { contains: q.q, mode: 'insensitive' } }, { patient: { fullName: { contains: q.q, mode: 'insensitive' } } }, { patient: { phone: { contains: q.q } } }, { patient: { fileNumber: q.q } }] }),
    };
    const [items, total, sums] = await Promise.all([
      prisma.invoice.findMany({
        where, ...paginate(q),
        orderBy: sortBy(q.sort, ['createdAt', 'issuedAt', 'total', 'balance', 'invoiceNumber'] as const, 'createdAt', q.order),
        include: { patient: { select: { id: true, fullName: true, phone: true, fileNumber: true } }, doctor: { select: { fullName: true } }, template: { select: { name: true } }, insuranceCompany: { select: { nameAr: true } } },
      }),
      prisma.invoice.count({ where }),
      prisma.invoice.aggregate({ where: { ...where, status: where.status ?? { notIn: ['CANCELLED', 'DRAFT'] } }, _sum: { total: true, paidAmount: true, balance: true, insuranceShare: true, patientShare: true } }),
    ]);
    res.json({ ...paged(items, total, q), sums: sums._sum });
  }),
);

/** Outstanding (unpaid / partially paid / overdue) invoices with debt age and last payment. */
billingRouter.get(
  '/invoices/outstanding',
  requirePerm('invoices.view'),
  ah(async (req, res) => {
    const q = parse(pageQuery.extend({ doctorId: z.string().uuid().optional(), minAgeDays: z.coerce.number().int().min(0).optional() }), req.query);
    const where: Prisma.InvoiceWhereInput = {
      status: { in: ['ISSUED', 'PARTIALLY_PAID', 'OVERDUE'] },
      balance: { gt: 0 },
      ...(q.doctorId && { doctorId: q.doctorId }),
      ...(q.minAgeDays && { issuedAt: { lte: new Date(Date.now() - q.minAgeDays * 86_400_000) } }),
      ...(q.q && { OR: [{ invoiceNumber: { contains: q.q, mode: 'insensitive' } }, { patient: { fullName: { contains: q.q, mode: 'insensitive' } } }, { patient: { phone: { contains: q.q } } }] }),
    };
    const [items, total, sums] = await Promise.all([
      prisma.invoice.findMany({
        where, ...paginate(q),
        orderBy: sortBy(q.sort, ['issuedAt', 'balance', 'total'] as const, 'issuedAt', q.sort ? q.order : 'asc'),
        include: {
          patient: { select: { id: true, fullName: true, phone: true, fileNumber: true } },
          doctor: { select: { fullName: true } },
          payments: { where: { voidedAt: null, type: 'PAYMENT' }, orderBy: { paidAt: 'desc' }, take: 1, select: { paidAt: true, amount: true } },
        },
      }),
      prisma.invoice.count({ where }),
      prisma.invoice.aggregate({ where, _sum: { total: true, paidAmount: true, balance: true } }),
    ]);
    const now = Date.now();
    res.json({
      ...paged(items.map((i) => ({ ...i, ageDays: i.issuedAt ? Math.floor((now - i.issuedAt.getTime()) / 86_400_000) : 0, lastPayment: i.payments[0] ?? null, payments: undefined })), total, q),
      sums: sums._sum,
    });
  }),
);

/** Suggested lines for a visit: ordered lab tests and nursing procedures linked to a service (not yet billed). */
billingRouter.get(
  '/invoices/suggest',
  requirePerm('invoices.create'),
  ah(async (req, res) => {
    const q = parse(z.object({ visitId: z.string().uuid(), templateId: z.string().uuid().optional() }), req.query);
    const visit = await prisma.visit.findUnique({
      where: { id: q.visitId },
      include: {
        labOrders: { where: { status: { not: 'CANCELLED' } }, include: { items: { include: { labTest: { include: { service: true } } } } } },
        nursingNotes: { select: { services: { where: { service: { isActive: true, deletedAt: null } }, select: { serviceId: true, quantity: true } } } },
      },
    });
    if (!visit) throw notFound();
    // What the visit needs, minus what its invoices (not cancelled) already bill — by quantity, so a procedure
    // recorded after the first invoice (a second injection) is still suggested for the next one.
    const billed = await prisma.invoiceItem.groupBy({ by: ['serviceId'], where: { invoice: { visitId: visit.id, status: { not: 'CANCELLED' } } }, _sum: { quantity: true } });
    const billedQty = new Map(billed.map((b) => [b.serviceId, Number(b._sum.quantity ?? 0)]));
    const labServices = visit.labOrders.flatMap((o) => o.items.map((i) => i.labTest.service).filter(Boolean)) as { id: string }[];
    const qty = new Map<string, number>();
    for (const s of labServices) qty.set(s.id, 1);
    // Every recorded procedure adds its services with their quantities (two injections → quantity 2).
    for (const s of visit.nursingNotes.flatMap((n) => n.services)) qty.set(s.serviceId, (qty.get(s.serviceId) ?? 0) + Number(s.quantity));
    const items = [...qty].map(([serviceId, q]) => ({ serviceId, quantity: Math.round((q - (billedQty.get(serviceId) ?? 0)) * 100) / 100 })).filter((i) => i.quantity > 0);
    res.json({ patientId: visit.patientId, doctorId: visit.doctorId, alreadyInvoiced: billed.length > 0, items });
  }),
);

/** Dry run of an invoice: prices, insurance split per line and warnings — nothing is saved. */
billingRouter.post(
  '/invoices/preview',
  requireAnyPerm('invoices.create', 'invoices.update'),
  ah(async (req, res) => {
    const body = parse(invoiceBody.omit({ payment: true, issue: true }).extend({ draftId: z.string().uuid().optional() }), req.body);
    const built = await prisma.$transaction((tx) => buildInvoice(tx, req.ctx, { ...body, excludeInvoiceId: body.draftId }));
    res.json({ ...built.header, items: built.items, warnings: built.warnings, insurance: built.insurance });
  }),
);

billingRouter.get(
  '/invoices/:id',
  requirePerm('invoices.view'),
  ah(async (req, res) => res.json(await loadInvoice(req.params.id))),
);

billingRouter.post(
  '/invoices',
  requirePerm('invoices.create'),
  ah(async (req, res) => {
    const body = parse(invoiceBody, req.body);
    if (body.payment && !body.issue) throw badRequest('لا يمكن الدفع على مسودة');
    if (body.payment && !req.ctx.perms.has('payments.create')) throw badRequest('لا تملك صلاحية تسجيل الدفع');
    const id = await prisma.$transaction(async (tx) => {
      const built = await buildInvoice(tx, req.ctx, body);
      const issuedAt = requestedInvoiceDate(req.ctx, body.invoiceDate);
      const inv = await tx.invoice.create({
        data: { ...built.header, issuedAt, branchId: req.ctx.branchId, createdById: req.ctx.userId, items: { create: built.items } },
      });
      await audit(tx, req.ctx, { action: 'invoice.create', entityType: 'invoice', entityId: inv.id, summary: `فاتورة جديدة بقيمة ${inv.total}`, after: { ...built.header, items: built.items.map((i) => ({ d: i.description, q: i.quantity, p: i.unitPrice, t: i.lineTotal })) } });
      if (body.issue) await issueInvoice(tx, req.ctx, inv.id);
      if (body.payment) await addPayment(tx, req.ctx, inv.id, body.payment);
      return inv.id;
    });
    if (body.issue) await flushInvoice(id);
    res.status(201).json(await loadInvoice(id));
  }),
);

billingRouter.put(
  '/invoices/:id',
  requireAnyPerm('invoices.update', 'invoices.edit_issued'),
  ah(async (req, res) => {
    const body = parse(invoiceBody.omit({ payment: true }), req.body);
    const current = await prisma.invoice.findUnique({ where: { id: req.params.id }, select: { status: true } });
    if (!current) throw notFound();
    // An issued insurance invoice never sent anywhere can be corrected in place (same number).
    if (current.status !== 'DRAFT') {
      await prisma.$transaction((tx) => editIssuedInvoice(tx, req.ctx, req.params.id, body));
      res.json(await loadInvoice(req.params.id));
      return;
    }
    if (!req.ctx.perms.has('invoices.update')) throw forbidden();
    await prisma.$transaction(async (tx) => {
      const before = await tx.invoice.findUnique({ where: { id: req.params.id }, include: { items: true } });
      if (!before) throw notFound();
      if (before.status !== 'DRAFT') throw badRequest('لا يمكن تعديل فاتورة صادرة. يمكنك إلغاؤها وإصدار فاتورة جديدة');
      const built = await buildInvoice(tx, req.ctx, { ...body, excludeInvoiceId: before.id });
      await tx.invoiceItem.deleteMany({ where: { invoiceId: before.id } });
      const issuedAt = requestedInvoiceDate(req.ctx, body.invoiceDate, before.issuedAt);
      await tx.invoice.update({ where: { id: before.id }, data: { ...built.header, issuedAt, items: { create: built.items } } });
      await audit(tx, req.ctx, {
        action: 'invoice.update', entityType: 'invoice', entityId: before.id, summary: 'تعديل مسودة فاتورة',
        before: { total: before.total, items: before.items.map((i) => ({ d: i.description, q: i.quantity, p: i.unitPrice })) },
        after: { total: built.header.total, items: built.items.map((i) => ({ d: i.description, q: i.quantity, p: i.unitPrice })) },
      });
      if (body.issue) await issueInvoice(tx, req.ctx, before.id);
    });
    if (body.issue) await flushInvoice(req.params.id);
    res.json(await loadInvoice(req.params.id));
  }),
);

/** Changes the approved date of an invoice (back-dating). Permission is enforced here, not just hidden in the UI. */
billingRouter.put(
  '/invoices/:id/date',
  requirePerm('invoices.backdate'),
  ah(async (req, res) => {
    const body = parse(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'تاريخ غير صالح'), reason: nullableStr(300) }), req.body);
    const r = await prisma.$transaction((tx) => changeInvoiceDate(tx, req.ctx, req.params.id, body.date, body.reason ?? null));
    res.json({ ...r, invoice: await loadInvoice(req.params.id) });
  }),
);

/** History of date changes of one invoice, from the append-only audit log. */
billingRouter.get(
  '/invoices/:id/date-history',
  requirePerm('invoices.view'),
  ah(async (req, res) => {
    const [inv, rows] = await Promise.all([
      prisma.invoice.findUnique({ where: { id: req.params.id }, select: { invoiceNumber: true } }),
      prisma.auditLog.findMany({ where: { entityType: 'invoice', entityId: req.params.id, action: 'invoice.date_change' }, orderBy: { createdAt: 'desc' } }),
    ]);
    const day = (v: unknown) => (v as { invoiceDate?: string } | null)?.invoiceDate ?? null;
    res.json(rows.map((r) => ({
      id: r.id, at: r.createdAt, userName: r.userName, invoiceNumber: inv?.invoiceNumber ?? null, summary: r.summary,
      oldDate: day(r.before), newDate: day(r.after), reason: (r.after as { reason?: string | null } | null)?.reason ?? null,
    })));
  }),
);

billingRouter.post(
  '/invoices/:id/issue',
  requirePerm('invoices.create'),
  ah(async (req, res) => {
    await prisma.$transaction((tx) => issueInvoice(tx, req.ctx, req.params.id));
    await flushInvoice(req.params.id);
    res.json(await loadInvoice(req.params.id));
  }),
);

billingRouter.post(
  '/invoices/:id/cancel',
  requirePerm('invoices.cancel'),
  ah(async (req, res) => {
    const { reason } = parse(z.object({ reason: z.string().trim().min(3, 'يرجى ذكر سبب الإلغاء').max(300) }), req.body);
    await prisma.$transaction((tx) => cancelInvoice(tx, req.ctx, req.params.id, reason));
    await flushInvoice(req.params.id); // return invoices for what the national system had accepted
    res.json(await loadInvoice(req.params.id));
  }),
);

// ── Payments ──

billingRouter.post(
  '/invoices/:id/payments',
  requirePerm('payments.create'),
  ah(async (req, res) => {
    const body = parse(paymentBody, req.body);
    const result = await prisma.$transaction((tx) => addPayment(tx, req.ctx, req.params.id, { ...body, paidAt: body.paidAt ?? undefined }));
    res.status(201).json(result);
  }),
);

billingRouter.post(
  '/invoices/:id/refunds',
  requirePerm('payments.refund'),
  ah(async (req, res) => {
    const body = parse(paymentBody.extend({ notes: z.string().trim().min(3, 'يرجى ذكر سبب الإرجاع').max(300) }), req.body);
    const result = await prisma.$transaction((tx) => addPayment(tx, req.ctx, req.params.id, { ...body, paidAt: body.paidAt ?? undefined }, 'REFUND'));
    res.status(201).json(result);
  }),
);

/** Changes the date of a recorded receipt (back-dating). Permission is enforced here, not just hidden in the UI. */
billingRouter.put(
  '/payments/:id/date',
  requirePerm('payments.backdate'),
  ah(async (req, res) => {
    const body = parse(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'تاريخ غير صالح'), reason: nullableStr(300) }), req.body);
    res.json(await prisma.$transaction((tx) => changePaymentDate(tx, req.ctx, req.params.id, body.date, body.reason ?? null)));
  }),
);

/** Receipt date changes of one invoice's payments and refunds, from the append-only audit log. */
billingRouter.get(
  '/invoices/:id/payment-date-history',
  requirePerm('invoices.view'),
  ah(async (req, res) => {
    const payments = await prisma.payment.findMany({ where: { invoiceId: req.params.id }, select: { id: true, receiptNumber: true } });
    const receipt = new Map(payments.map((p) => [p.id, p.receiptNumber]));
    const rows = await prisma.auditLog.findMany({ where: { entityType: 'payment', entityId: { in: [...receipt.keys()] }, action: 'payment.date_change' }, orderBy: { createdAt: 'desc' } });
    const val = (v: unknown, k: string) => (v as Record<string, string | null> | null)?.[k] ?? null;
    res.json(rows.map((r) => ({ id: r.id, at: r.createdAt, userName: r.userName, receiptNumber: receipt.get(r.entityId!) ?? null, oldDate: val(r.before, 'paidAt'), newDate: val(r.after, 'paidAt'), reason: val(r.after, 'reason') })));
  }),
);

billingRouter.post(
  '/payments/:id/void',
  requirePerm('payments.void'),
  ah(async (req, res) => {
    const { reason } = parse(z.object({ reason: z.string().trim().min(3, 'يرجى ذكر السبب').max(300) }), req.body);
    const inv = await prisma.$transaction(async (tx) => {
      const p = await tx.payment.findUnique({ where: { id: req.params.id } });
      if (!p) throw notFound();
      if (p.voidedAt) throw badRequest('الدفعة ملغاة مسبقاً');
      await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${p.invoiceId} FOR UPDATE`;
      await tx.payment.update({ where: { id: p.id }, data: { voidedAt: new Date(), voidedById: req.ctx.userId, voidReason: reason } });
      const updated = await recomputeInvoice(tx, p.invoiceId);
      await enqueueInvoicePayments(tx, p.invoiceId);
      await trackVisa(tx, 'payment', p.id);
      await audit(tx, req.ctx, { action: 'payment.void', entityType: 'invoice', entityId: p.invoiceId, summary: `إلغاء الإيصال ${p.receiptNumber} (${p.amount}): ${reason}`, before: { status: 'active' }, after: { status: 'voided', invoiceStatus: updated.status } });
      return updated;
    });
    res.json(inv);
  }),
);

billingRouter.get(
  '/payments',
  requireAnyPerm('cashier.view', 'payments.create'),
  ah(async (req, res) => {
    const q = parse(pageQuery.extend({ from: z.string().optional(), to: z.string().optional(), methodId: z.string().uuid().optional(), type: z.enum(['PAYMENT', 'REFUND']).optional(), mine: z.enum(['true', 'false']).optional() }), req.query);
    const { from, to } = rangeFromQuery(q.from, q.to);
    const where: Prisma.PaymentWhereInput = {
      paidAt: { gte: from, lte: to },
      ...(q.methodId && { methodId: q.methodId }),
      ...(q.type && { type: q.type }),
      ...((q.mine === 'true' || !req.ctx.perms.has('cashier.view')) && { receivedById: req.ctx.userId }),
      ...(q.q && { OR: [{ receiptNumber: { contains: q.q, mode: 'insensitive' } }, { reference: { contains: q.q } }, { patient: { fullName: { contains: q.q, mode: 'insensitive' } } }, { invoice: { invoiceNumber: { contains: q.q, mode: 'insensitive' } } }] }),
    };
    const [items, total] = await Promise.all([
      prisma.payment.findMany({
        where, ...paginate(q), orderBy: { paidAt: 'desc' },
        include: { method: { select: { name: true } }, patient: { select: { id: true, fullName: true } }, invoice: { select: { id: true, invoiceNumber: true } } },
      }),
      prisma.payment.count({ where }),
    ]);
    res.json(paged(items, total, q));
  }),
);

/** Receipt print payload. */
billingRouter.get(
  '/payments/:id',
  requireAnyPerm('invoices.view', 'payments.create'),
  ah(async (req, res) => {
    const p = await prisma.payment.findUnique({
      where: { id: req.params.id },
      include: {
        method: true,
        patient: { select: { fullName: true, fileNumber: true, phone: true } },
        invoice: { select: { id: true, invoiceNumber: true, total: true, paidAmount: true, refundedAmount: true, patientShare: true, transferredFromInsurance: true, balance: true, status: true } },
      },
    });
    if (!p) throw notFound();
    const receiver = p.receivedById ? await prisma.user.findUnique({ where: { id: p.receivedById }, select: { fullName: true } }) : null;
    res.json({ ...p, invoice: { ...p.invoice, overpaid: overpaidOf(p.invoice) }, receivedBy: receiver?.fullName ?? null });
  }),
);
