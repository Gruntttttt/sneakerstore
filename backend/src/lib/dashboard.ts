const hour = 3600000;
const day = 24 * hour;
const hcmOffset = 7 * hour;

export function dashboardPeriods(now: Date) {
  const local = new Date(now.getTime() + hcmOffset);
  const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - hcmOffset;
  const month = (offset: number) => Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + offset, 1) - hcmOffset;
  const interval = (start: number, end: number, prefix = "") => {
    const date = new Date(start + hcmOffset);
    return { start, end, label: prefix + `${date.getUTCDate()}/${date.getUTCMonth() + 1}` };
  };

  const daily = Array.from({ length: 7 }, (_, index) => interval(midnight + (index - 6) * day, midnight + (index - 5) * day));
  const weekly = Array.from({ length: 4 }, (_, index) => interval(midnight + (index * 7 - 27) * day, midnight + (index * 7 - 20) * day, "Tuần từ "));
  const monthly = Array.from({ length: 6 }, (_, index) => {
    const start = month(index - 5);
    const date = new Date(start + hcmOffset);
    return { start, end: month(index - 4), label: `T${date.getUTCMonth() + 1}/${date.getUTCFullYear()}` };
  });
  return { daily, weekly, monthly, from: new Date(month(-5)), through: now };
}

export function dashboardSeries(
  periods: ReturnType<typeof dashboardPeriods>["daily"],
  orders: { createdAt: Date }[],
  receipts: { amount: number; paidAt: Date | null }[],
) {
  return periods.map(({ start, end, label }) => {
    const within = (date: Date | null) => date !== null && date.getTime() >= start && date.getTime() < end;
    return {
      label,
      orders: orders.filter((order) => within(order.createdAt)).length,
      revenue: receipts.reduce((sum, receipt) => sum + (within(receipt.paidAt) ? receipt.amount : 0), 0),
    };
  });
}
