import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createTwentyOpportunity,
  TwentyInvoiceSyncError,
  updateTwentyOpportunity,
  type CreateOpportunityInput,
} from './twenty';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('createTwentyOpportunity', () => {
  it("sends the contact phone in Twenty's telefono field separately from celularAsignado", async () => {
    const fetchMock = vi.fn<typeof fetch>(
      async () =>
        new Response(
          JSON.stringify({ data: { createOpportunity: { id: 'opp-1' } } })
        )
    );
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('MAJOIS_CRM_API_TOKEN', 'test-token');

    const input: CreateOpportunityInput = {
      contactName: 'Jane Doe',
      pointOfContactId: 'person-1',
      contactPhone: '0999178675',
      productoId: 'product-1',
      amount: 25,
      currency: 'USD',
      formaDePago: 'Efectivo',
      direccionCompleta: 'Quito',
      ordenDeVenta: 'OV-1',
      ownerId: 'owner-1',
      tipoDeVenta: 'Línea Nueva',
      operadora: 'Claro',
      fechaAlta: '2026-12-03',
      ci: '0912345678',
      celularAsignado: '0991234567',
    };

    await createTwentyOpportunity(input);

    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body.telefono).toEqual({
      primaryPhoneNumber: '999178675',
      primaryPhoneCountryCode: 'EC',
      primaryPhoneCallingCode: '+593',
      additionalPhones: [],
    });
    expect(body.celularAsignado).toBe('0991234567');
  });
});

describe('updateTwentyOpportunity', () => {
  const input: CreateOpportunityInput = {
    contactName: 'Jane Doe',
    pointOfContactId: 'person-1',
    contactPhone: '0999178675',
    productoId: 'product-1',
    amount: 25,
    currency: 'USD',
    formaDePago: 'Efectivo',
    direccionCompleta: 'Quito',
    ordenDeVenta: 'OV-2',
    ownerId: 'owner-1',
    tipoDeVenta: 'Línea Nueva',
    operadora: 'Claro',
    fechaAlta: '2026-12-03',
    ci: '0912345678',
  };

  it('updates related invoices before updating the opportunity', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      if (init?.method === 'GET') {
        return new Response(JSON.stringify({
          data: {
            facturas: [
              { id: 'invoice-1', ordenDeVenta: 'OV-1' },
              { id: 'invoice-2', ordenDeVenta: 'OV-1' },
            ],
          },
        }));
      }
      return new Response(JSON.stringify({ data: { updateOpportunity: { id: 'opp-1' } } }));
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('MAJOIS_CRM_API_TOKEN', 'test-token');

    await updateTwentyOpportunity('opp-1', input);

    expect(fetchMock.mock.calls.map(([url, init]) => [String(url), init?.method])).toEqual([
      [
        'https://ecufonemire.majoissolutions.com/rest/facturas?filter=ventaRelacionadaId%5Beq%5D%3A%22opp-1%22',
        'GET',
      ],
      ['https://ecufonemire.majoissolutions.com/rest/facturas/invoice-1', 'PATCH'],
      ['https://ecufonemire.majoissolutions.com/rest/facturas/invoice-2', 'PATCH'],
      ['https://ecufonemire.majoissolutions.com/rest/opportunities/opp-1', 'PATCH'],
    ]);
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      ordenDeVenta: 'OV-2',
    });
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toEqual({
      ordenDeVenta: 'OV-2',
    });
  });

  it('does not update the opportunity if an invoice update fails and reverts prior updates', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      if (init?.method === 'GET') {
        return new Response(JSON.stringify({
          data: {
            facturas: [
              { id: 'invoice-1', ordenDeVenta: 'OV-1' },
              { id: 'invoice-2', ordenDeVenta: 'OV-1' },
            ],
          },
        }));
      }
      if (String(url).endsWith('/facturas/invoice-2')) {
        return new Response('CRM unavailable', { status: 500 });
      }
      return new Response('{}');
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('MAJOIS_CRM_API_TOKEN', 'test-token');

    await expect(updateTwentyOpportunity('opp-1', input)).rejects.toBeInstanceOf(
      TwentyInvoiceSyncError,
    );

    expect(fetchMock.mock.calls.map(([url, init]) => [String(url), init?.method])).toEqual([
      [
        'https://ecufonemire.majoissolutions.com/rest/facturas?filter=ventaRelacionadaId%5Beq%5D%3A%22opp-1%22',
        'GET',
      ],
      ['https://ecufonemire.majoissolutions.com/rest/facturas/invoice-1', 'PATCH'],
      ['https://ecufonemire.majoissolutions.com/rest/facturas/invoice-2', 'PATCH'],
      ['https://ecufonemire.majoissolutions.com/rest/facturas/invoice-1', 'PATCH'],
    ]);
    expect(JSON.parse(String(fetchMock.mock.calls[3]?.[1]?.body))).toEqual({
      ordenDeVenta: 'OV-1',
    });
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/opportunities/'))).toBe(
      false,
    );
  });
});
