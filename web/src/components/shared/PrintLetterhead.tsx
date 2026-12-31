import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDateTime, fmtDay } from '@/lib/format';

type Clinic = { name: string; nameEn: string; address: string; phone: string; email: string; taxNumber: string; logoKey: string | null };

/** Clinic header for reports printed straight from their page (hidden on screen). */
export function PrintLetterhead({ title, subtitle, from, to, asOf }: { title: string; subtitle?: string; from?: string; to?: string; asOf?: string }) {
  const { t } = useTranslation();
  const { me } = useAuth();
  const s = useQuery({ queryKey: ['settings-public'], queryFn: () => api.get<{ clinic: Clinic }>('/settings/public'), staleTime: 5 * 60_000 });
  const c = s.data?.clinic;
  return (
    <div className="mb-3 hidden text-black print:block">
      <header className="flex items-start justify-between gap-4 border-b-2 border-primary-400 pb-2">
        <div className="flex items-center gap-3">
          {c?.logoKey ? <img src="/api/public/logo" alt="" className="h-12" /> : (
            <span className="grid h-11 w-11 place-items-center rounded-xl bg-primary-400"><svg viewBox="0 0 24 24" className="h-6 w-6" fill="white"><path d="M9.5 3h5v6.5H21v5h-6.5V21h-5v-6.5H3v-5h6.5z" /></svg></span>
          )}
          <div>
            <p className="text-lg font-extrabold">{c?.name ?? me?.clinic.name}</p>
            {c?.nameEn && <p className="text-xs text-gray-600" dir="ltr">{c.nameEn}</p>}
          </div>
        </div>
        <div className="text-end text-xs text-gray-700">
          {c?.address && <p>{c.address}</p>}
          {c?.phone && <p dir="ltr">{c.phone}</p>}
          {c?.taxNumber && <p>TAX: {c.taxNumber}</p>}
        </div>
      </header>
      <h1 className="mt-3 text-center text-lg font-bold">{title}</h1>
      {subtitle && <p className="text-center text-sm font-semibold">{subtitle}</p>}
      <p className="text-center text-xs text-gray-700">
        {[
          from && to ? `${t('common.from')} ${fmtDay(from)} ${t('common.to')} ${fmtDay(to)}` : from ? `${t('common.from')} ${fmtDay(from)}` : to ? `${t('common.to')} ${fmtDay(to)}` : '',
          asOf ? `${t('acc.bs.asOf')} ${fmtDay(asOf)}` : '',
          `${t('common.generatedAt')}: ${fmtDateTime(new Date())}`,
          `${t('common.printedBy')}: ${me?.user.fullName ?? ''}`,
        ].filter(Boolean).join(' · ')}
      </p>
    </div>
  );
}
