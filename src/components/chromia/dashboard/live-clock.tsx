'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { formatPlantDate, formatPlantTime, PLANT_TIME_ZONE } from '@/lib/chromia/plant-time';

const WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: PLANT_TIME_ZONE });

/** "14:35" and "Monday 21 Dec 2026", in IST, 24-hour. */
const read = (at: Date) => ({ time: formatPlantTime(at), day: `${WEEKDAY.format(at)} ${formatPlantDate(at)}` });

/** How often the open dashboard reads its figures again. */
const REFRESH_MS = 60_000;

/**
 * The Production dashboard's clock (21 Dec 2026). It starts from the
 * moment the server read the figures, so the first paint matches the server's
 * exactly, then keeps the plant's time while the page stays open.
 *
 * It is also what makes the board's "Live" true: once a minute, while the tab
 * is in view, it asks the server for the page again (router.refresh), so the
 * twelve KPIs and the ring follow the floor without a reload. A hidden tab
 * reads nothing, and catches up the moment it is shown again.
 */
export function LiveClock({ startedAt }: { startedAt: string }) {
  const router = useRouter();
  const [now, setNow] = useState(() => read(new Date(startedAt)));

  useEffect(() => {
    let last = Date.now();
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      last = Date.now();
      router.refresh();
    };
    const timer = window.setInterval(refresh, REFRESH_MS);
    const onShow = () => {
      if (Date.now() - last >= REFRESH_MS) refresh();
    };
    document.addEventListener('visibilitychange', onShow);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [router]);

  useEffect(() => {
    const tick = () => setNow((shown) => {
      const next = read(new Date());
      return next.time === shown.time && next.day === shown.day ? shown : next;
    });
    tick();
    const timer = window.setInterval(tick, 10_000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="text-right">
      <p className="m-0 text-2xl leading-none font-semibold tracking-[-0.01em] text-[#101828] tabular-nums sm:text-[28px]">{now.time}</p>
      <p className="text-muted m-0 mt-1 text-[12.5px]">{now.day}</p>
    </div>
  );
}
