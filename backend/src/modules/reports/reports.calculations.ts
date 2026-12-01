import Decimal from 'decimal.js';

export interface CategoryInfo {
  id: string;
  name: string;
  parentId: string | null;
}

export interface CategoryAmount {
  categoryId: string;
  amount: Decimal.Value;
}

export interface DreLine {
  categoryId: string;
  name: string;
  groupName: string;
  amount: string;
  previous: string;
  variation: string | null;
}

export interface DreSection {
  total: string;
  previousTotal: string;
  lines: DreLine[];
}

function percentChange(current: Decimal, previous: Decimal): string | null {
  if (previous.isZero()) return null;
  return current.minus(previous).dividedBy(previous.abs()).times(100).toFixed(1);
}

function sumByCategory(values: readonly CategoryAmount[]): Map<string, Decimal> {
  const totals = new Map<string, Decimal>();
  for (const value of values) {
    totals.set(value.categoryId, (totals.get(value.categoryId) ?? new Decimal(0)).plus(value.amount));
  }
  return totals;
}

/** Builds a DRE section grouped by root category, comparing the current and previous periods. */
export function buildDreSection(
  current: readonly CategoryAmount[],
  previous: readonly CategoryAmount[],
  categories: readonly CategoryInfo[],
): DreSection {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const rootName = (categoryId: string): string => {
    let category = byId.get(categoryId);
    const visited = new Set<string>();
    while (category?.parentId && !visited.has(category.id)) {
      visited.add(category.id);
      const parent = byId.get(category.parentId);
      if (!parent) break;
      category = parent;
    }
    return category?.name ?? 'Sem categoria';
  };

  const currentTotals = sumByCategory(current);
  const previousTotals = sumByCategory(previous);
  const ids = new Set([...currentTotals.keys(), ...previousTotals.keys()]);
  const lines: DreLine[] = [...ids].map((categoryId) => {
    const amount = currentTotals.get(categoryId) ?? new Decimal(0);
    const before = previousTotals.get(categoryId) ?? new Decimal(0);
    return {
      categoryId,
      name: byId.get(categoryId)?.name ?? 'Sem categoria',
      groupName: rootName(categoryId),
      amount: amount.toFixed(2),
      previous: before.toFixed(2),
      variation: percentChange(amount, before),
    };
  });
  lines.sort((a, b) => a.groupName.localeCompare(b.groupName, 'pt-BR') || new Decimal(b.amount).comparedTo(a.amount));

  const total = [...currentTotals.values()].reduce((sum, value) => sum.plus(value), new Decimal(0));
  const previousTotal = [...previousTotals.values()].reduce((sum, value) => sum.plus(value), new Decimal(0));
  return { total: total.toFixed(2), previousTotal: previousTotal.toFixed(2), lines };
}

export function margin(result: Decimal.Value, revenue: Decimal.Value): string | null {
  const base = new Decimal(revenue);
  if (base.isZero()) return null;
  return new Decimal(result).dividedBy(base).times(100).toFixed(1);
}

export interface AgingInput {
  dueAt: string;
  outstanding: Decimal.Value;
}

export interface AgingBuckets {
  notDue: string;
  d1to30: string;
  d31to60: string;
  d61to90: string;
  over90: string;
  overdueTotal: string;
  total: string;
}

export function agingBuckets(items: readonly AgingInput[], today: string): AgingBuckets {
  const buckets = {
    notDue: new Decimal(0),
    d1to30: new Decimal(0),
    d31to60: new Decimal(0),
    d61to90: new Decimal(0),
    over90: new Decimal(0),
  };
  const todayTime = Date.parse(`${today}T00:00:00Z`);
  for (const item of items) {
    const value = new Decimal(item.outstanding);
    if (value.lte(0)) continue;
    const days = Math.floor((todayTime - Date.parse(`${item.dueAt}T00:00:00Z`)) / 86_400_000);
    if (days <= 0) buckets.notDue = buckets.notDue.plus(value);
    else if (days <= 30) buckets.d1to30 = buckets.d1to30.plus(value);
    else if (days <= 60) buckets.d31to60 = buckets.d31to60.plus(value);
    else if (days <= 90) buckets.d61to90 = buckets.d61to90.plus(value);
    else buckets.over90 = buckets.over90.plus(value);
  }
  const overdue = buckets.d1to30.plus(buckets.d31to60).plus(buckets.d61to90).plus(buckets.over90);
  return {
    notDue: buckets.notDue.toFixed(2),
    d1to30: buckets.d1to30.toFixed(2),
    d31to60: buckets.d31to60.toFixed(2),
    d61to90: buckets.d61to90.toFixed(2),
    over90: buckets.over90.toFixed(2),
    overdueTotal: overdue.toFixed(2),
    total: overdue.plus(buckets.notDue).toFixed(2),
  };
}

/** Months of average outflow covered by the current balance; null when there is no outflow history. */
export function cashCoverageMonths(balance: Decimal.Value, outflowLastPeriod: Decimal.Value, months: number): string | null {
  const monthlyOutflow = new Decimal(outflowLastPeriod).abs().dividedBy(months);
  if (monthlyOutflow.isZero()) return null;
  return new Decimal(balance).dividedBy(monthlyOutflow).toFixed(1);
}

/** Previous period with the same number of days, ending the day before `from`. */
export function previousPeriod(from: string, to: string): { from: string; to: string } {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  const days = Math.round((end - start) / 86_400_000) + 1;
  const previousEnd = new Date(start - 86_400_000);
  const previousStart = new Date(start - days * 86_400_000);
  return { from: previousStart.toISOString().slice(0, 10), to: previousEnd.toISOString().slice(0, 10) };
}
