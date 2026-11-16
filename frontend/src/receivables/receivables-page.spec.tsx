import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiClientError } from '@/lib/api-client';
import {
  createReceivableTitle,
  fetchAllReceivableTitles,
  fetchReceivableOptions,
  fetchReceivableTitle,
  fetchReceivableTitles,
} from './receivables-api';
import { ReceivablesPage } from './receivables-page';

vi.mock('./receivables-api', () => ({
  initialReceivableFilters: {
    q: '', store: '', agent: '', customer: '', documentSpecies: '', category: '',
    costCenter: '', holding: '', origin: '', issuedFrom: '', issuedTo: '',
    dueFrom: '', dueTo: '', paymentFrom: '', paymentTo: '',
    status: ['OPEN', 'PARTIALLY_SETTLED'], type: '', sort: 'DUE_DATE',
    order: 'asc', page: 1, pageSize: 20,
  },
  fetchReceivableOptions: vi.fn(),
  fetchReceivableTitles: vi.fn(),
  fetchAllReceivableTitles: vi.fn(),
  fetchReceivableTitle: vi.fn(),
  createReceivableTitle: vi.fn(),
  updateReceivableTitle: vi.fn(),
  settleReceivableTitle: vi.fn(),
  cancelReceivableTitle: vi.fn(),
  renegotiateReceivableTitle: vi.fn(),
  reverseReceivableSettlement: vi.fn(),
}));

const customerTitle = {
  id: 'title-1',
  documentNumber: 'NF-100',
  description: 'Venda faturada',
  type: 'EFFECTIVE' as const,
  status: 'OPEN' as const,
  issuedAt: '2026-03-01',
  competenceAt: '2026-03-01',
  dueAt: '2026-03-15',
  lastSettlementAt: null,
  nominalAmount: '1000.00',
  outstandingBalance: '1000.00',
  customer: { id: 'customer-1', code: 'CLI-1', name: 'Cliente Exemplo', personType: 'LEGAL_ENTITY' as const, taxDocument: null, holdingName: null },
  storeName: 'Loja Centro',
  agentName: null,
  categoryName: 'Vendas',
  costCenterName: null,
  documentSpeciesName: null,
  documentOriginName: 'Inserção manual',
  ourNumber: null,
  notes: null,
  settlements: [],
};

function fillNewTitleForm() {
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.change(dialog.getByLabelText('Número do documento'), { target: { value: 'NF-200' } });
  fireEvent.change(dialog.getByLabelText('Descrição'), { target: { value: 'Venda do mês' } });
  fireEvent.change(dialog.getByLabelText('Código do cliente'), { target: { value: 'CLI-2' } });
  fireEvent.change(dialog.getByLabelText('Cliente / sacado'), { target: { value: 'Novo Cliente' } });
  fireEvent.change(dialog.getByLabelText('Tipo de pessoa do cliente'), { target: { value: 'LEGAL_ENTITY' } });
  fireEvent.change(dialog.getByLabelText('Loja'), { target: { value: 'Loja Centro' } });
  fireEvent.change(dialog.getByLabelText('Valor nominal'), { target: { value: '3.000,00' } });
}

describe('ReceivablesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchReceivableOptions).mockResolvedValue({
      customers: [{ id: 'customer-1', code: 'CLI-1', name: 'Cliente Exemplo', personType: 'LEGAL_ENTITY', taxDocument: null, holdingName: null }],
      stores: [{ id: 'store-1', name: 'Loja Centro', holdingId: 'holding-1' }],
      agents: [],
      documentSpecies: [],
      categories: ['Vendas'],
      costCenters: [],
      holdings: [],
      financialHoldings: [],
      origins: ['Inserção manual'],
      accounts: [{ id: 'account-1', name: 'Banco principal', balance: '2000.00' }],
      paymentMethods: ['PIX'],
    });
    vi.mocked(fetchReceivableTitles).mockResolvedValue({
      items: [customerTitle],
      pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
    });
    vi.mocked(fetchAllReceivableTitles).mockResolvedValue([customerTitle]);
    vi.mocked(fetchReceivableTitle).mockResolvedValue(customerTitle);
    vi.mocked(createReceivableTitle).mockResolvedValue(customerTitle);
  });

  it('loads persisted titles and applies advanced filters to the API query', async () => {
    render(<ReceivablesPage canManage />);

    expect(await screen.findByText('Cliente Exemplo')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /filtros e relatório/i }));
    fireEvent.change(screen.getByLabelText('Loja'), { target: { value: 'Loja Centro' } });
    fireEvent.click(screen.getByRole('button', { name: /pesquisar/i }));

    await waitFor(() => {
      expect(fetchReceivableTitles).toHaveBeenLastCalledWith(
        expect.objectContaining({ store: 'Loja Centro' }),
      );
    });
  });

  it('sends a new title to the backend instead of adding it to frontend-only state', async () => {
    render(<ReceivablesPage canManage />);
    fireEvent.click((await screen.findAllByRole('button', { name: /novo título/i }))[0]);

    fillNewTitleForm();

    fireEvent.click(screen.getByRole('button', { name: /criar título/i }));

    await waitFor(() => {
      expect(createReceivableTitle).toHaveBeenCalledWith(
        expect.objectContaining({
          documentNumber: 'NF-200',
          customerCode: 'CLI-2',
          customerName: 'Novo Cliente',
          nominalAmount: '3000.00',
        }),
      );
    });
    expect(await screen.findByText('Título cadastrado.')).toBeInTheDocument();
  });

  it('shows backend validation details beside the affected field in the title modal', async () => {
    vi.mocked(createReceivableTitle).mockRejectedValue(new ApiClientError(
      'A requisição contém dados inválidos.',
      400,
      'VALIDATION_ERROR',
      [{ path: 'nominalAmount', code: 'custom', message: 'Informe um valor maior que zero.' }],
    ));
    render(<ReceivablesPage canManage />);
    fireEvent.click((await screen.findAllByRole('button', { name: /novo título/i }))[0]);
    fillNewTitleForm();
    fireEvent.click(screen.getByRole('button', { name: /criar título/i }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Informe um valor maior que zero.')).toBeInTheDocument();
    expect(within(dialog).getByText('Revise os campos destacados e tente novamente.')).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Valor nominal/)).toHaveAttribute('aria-invalid', 'true');
  });

  it('shows business-rule errors in the modal without marking an unrelated field', async () => {
    vi.mocked(createReceivableTitle).mockRejectedValue(new ApiClientError(
      'Já existe um título ativo com esse documento.',
      409,
      'DUPLICATE_FINANCIAL_OPERATION',
    ));
    render(<ReceivablesPage canManage />);
    fireEvent.click((await screen.findAllByRole('button', { name: /novo título/i }))[0]);
    fillNewTitleForm();
    fireEvent.click(screen.getByRole('button', { name: /criar título/i }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Já existe um título ativo com esse documento.')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Número do documento')).not.toHaveAttribute('aria-invalid', 'true');
  });
});
