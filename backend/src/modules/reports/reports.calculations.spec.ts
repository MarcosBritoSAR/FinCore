import { describe, expect, it } from 'vitest';

import { agingBuckets, buildDreSection, cashCoverageMonths, margin, previousPeriod } from './reports.calculations';

const categories = [
  { id: 'root', name: 'Despesas operacionais', parentId: null },
  { id: 'rent', name: 'Aluguel', parentId: 'root' },
  { id: 'energy', name: 'Energia', parentId: 'root' },
  { id: 'tax', name: 'Impostos', parentId: null },
];

describe('buildDreSection', () => {
  it('sums by category, groups by root category and compares periods', () => {
    const section = buildDreSection(
      [
        { categoryId: 'rent', amount: '1000.10' },
        { categoryId: 'rent', amount: '0.20' },
        { categoryId: 'energy', amount: '300' },
        { categoryId: 'tax', amount: '50' },
      ],
      [
        { categoryId: 'rent', amount: '800' },
        { categoryId: 'legacy', amount: '10' },
      ],
      categories,
    );
    expect(section.total).toBe('1350.30');
    expect(section.previousTotal).toBe('810.00');
    expect(section.lines).toEqual([
      { categoryId: 'rent', name: 'Aluguel', groupName: 'Despesas operacionais', amount: '1000.30', previous: '800.00', variation: '25.0' },
      { categoryId: 'energy', name: 'Energia', groupName: 'Despesas operacionais', amount: '300.00', previous: '0.00', variation: null },
      { categoryId: 'tax', name: 'Impostos', groupName: 'Impostos', amount: '50.00', previous: '0.00', variation: null },
      { categoryId: 'legacy', name: 'Sem categoria', groupName: 'Sem categoria', amount: '0.00', previous: '10.00', variation: '-100.0' },
    ]);
  });

  it('survives cyclic category trees', () => {
    const cyclic = [
      { id: 'a', name: 'A', parentId: 'b' },
      { id: 'b', name: 'B', parentId: 'a' },
    ];
    expect(buildDreSection([{ categoryId: 'a', amount: '1' }], [], cyclic).lines[0]?.groupName).toBeTruthy();
  });
});

describe('report helpers', () => {
  it('computes margin with one decimal and handles zero revenue', () => {
    expect(margin('200', '3000')).toBe('6.7');
    expect(margin('-50', '200')).toBe('-25.0');
    expect(margin('10', '0')).toBeNull();
  });

  it('distributes outstanding balances into aging buckets', () => {
    expect(
      agingBuckets(
        [
          { dueAt: '2026-11-30', outstanding: '100' },
          { dueAt: '2026-11-29', outstanding: '10' },
          { dueAt: '2026-10-31', outstanding: '20' },
          { dueAt: '2026-09-30', outstanding: '30' },
          { dueAt: '2026-08-01', outstanding: '40' },
          { dueAt: '2026-08-01', outstanding: '0' },
        ],
        '2026-11-30',
      ),
    ).toEqual({
      notDue: '100.00',
      d1to30: '30.00',
      d31to60: '0.00',
      d61to90: '30.00',
      over90: '40.00',
      overdueTotal: '100.00',
      total: '200.00',
    });
  });

  it('computes cash coverage in months of average outflow', () => {
    expect(cashCoverageMonths('9000', '-9000', 3)).toBe('3.0');
    expect(cashCoverageMonths('1000', '0', 3)).toBeNull();
  });

  it('computes the previous period with the same length', () => {
    expect(previousPeriod('2026-10-01', '2026-10-31')).toEqual({ from: '2026-08-31', to: '2026-09-30' });
    expect(previousPeriod('2026-03-01', '2026-03-01')).toEqual({ from: '2026-02-28', to: '2026-02-28' });
  });
});
