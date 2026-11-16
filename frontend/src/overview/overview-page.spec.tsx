import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CashflowPage, OverviewPage } from './overview-page';
import { fetchOverview } from './overview-api';

vi.mock('./overview-api', () => ({
  fetchOverview: vi.fn(),
}));

const overview = {
  asOf: '2026-11-15',
  accounts: { balance: '700.00', activeCount: 1 },
  month: {
    realizedOutflow: '600.00',
    netCashMovement: '-300.00',
    payablesDue: '445.00',
    receivablesDue: '400.00',
    income: '300.00',
    result: '-300.00',
    startDate: '2026-11-01',
    endDate: '2026-11-15',
  },
  cashflow: [
    { date: '2026-11-14', balance: '1000.00', kind: 'REALIZED' as const },
    { date: '2026-11-15', balance: '400.00', kind: 'REALIZED' as const },
    { date: '2026-11-15', balance: '655.00', kind: 'PROJECTED' as const },
    { date: '2026-12-15', balance: '655.00', kind: 'PROJECTED' as const },
  ],
  nextDue: [{
    id: 'title-1',
    documentNumber: 'NF-123',
    description: 'Compra de estoque',
    direction: 'PAYABLE' as const,
    counterparty: 'Fornecedor Exemplo',
    dueAt: '2026-11-15',
    outstandingBalance: '445.00',
    overdue: false,
  }],
};

describe('overview and cashflow pages', () => {
  beforeEach(() => {
    vi.mocked(fetchOverview).mockResolvedValue(overview);
  });

  it('renders persisted overview values and routes to the real cashflow page', async () => {
    const onNavigate = vi.fn();
    render(
      <OverviewPage companyName="Loja Exemplo" userName="Ana Financeira" onNavigate={onNavigate} />,
    );

    expect(await screen.findByText('R$ 700,00')).toBeInTheDocument();
    expect(screen.getByText('R$ 600,00')).toBeInTheDocument();
    expect(screen.getByText('Fornecedor Exemplo · NF-123')).toBeInTheDocument();
    expect(screen.getByText('R$ 300,00')).toBeInTheDocument();
    expect(screen.getByText('R$ -300,00')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /ver detalhes/i }));
    expect(onNavigate).toHaveBeenCalledWith('Fluxo de caixa');
  });

  it('shows projected balance based on the returned cashflow series', async () => {
    render(<CashflowPage />);

    expect(await screen.findByText('R$ 655,00')).toBeInTheDocument();
    expect(screen.getAllByText('R$ 445,00').length).toBeGreaterThan(0);
    expect(screen.getByText(/soma recebimentos e deduz pagamentos/i)).toBeInTheDocument();
  });
});
