import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createTwentyOpportunity,
  deleteTwentyOpportunity,
  findTwentyWorkspaceMemberByEmail,
  TwentyInvoiceSyncError,
  updateTwentyOpportunity,
  type CreateOpportunityInput,
} from './twenty';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function invoice(overrides: Record<string, unknown> = {}) {
  return {
    id: 'invoice-1',
    ordenDeVenta: 'OV-1',
    name: 'Jane Old',
    ci: '0987654321',
    ejecutivoDeVentas: 'Old Executive',
    formaDePago: 'OTROS',
    monto: { amountMicros: 100_000_000 },
    nombreDelContacto: 'Jane Old',
    supervisorDeVentas: 'Old Supervisor',
    telefono: { primaryPhoneNumber: '999111111' },
    telefonoAsignado: { primaryPhoneNumber: '999000000' },
    ...overrides,
  };
}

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
      salesExecutiveName: 'Alex Agent',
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

describe('findTwentyWorkspaceMemberByEmail', () => {
  it('returns the CRM member id and concatenated first and last name', async () => {
    const fetchMock = vi.fn<typeof fetch>(
      async () =>
        new Response(
          JSON.stringify({
            data: {
              workspaceMembers: [
                { id: 'member-1', name: { firstName: 'Alex', lastName: 'Agent' } },
              ],
            },
          }),
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('MAJOIS_CRM_API_TOKEN', 'test-token');

    await expect(findTwentyWorkspaceMemberByEmail('alex@example.com')).resolves.toEqual({
      id: 'member-1',
      name: 'Alex Agent',
    });
  });
});

describe('deleteTwentyOpportunity', () => {
  it('deletes related invoices and then the opportunity', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      if (init?.method === 'GET') {
        return new Response(JSON.stringify({
          data: { facturas: [{ id: 'invoice-1' }, { id: 'invoice-2' }] },
        }));
      }
      return new Response('{}');
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('MAJOIS_CRM_API_TOKEN', 'test-token');

    await deleteTwentyOpportunity('opp-1');

    expect(fetchMock.mock.calls.map(([url, init]) => [String(url), init?.method])).toEqual([
      [
        'https://ecufonemire.majoissolutions.com/rest/facturas?filter=ventaRelacionadaId%5Beq%5D%3A%22opp-1%22',
        'GET',
      ],
      ['https://ecufonemire.majoissolutions.com/rest/facturas/invoice-1', 'DELETE'],
      ['https://ecufonemire.majoissolutions.com/rest/facturas/invoice-2', 'DELETE'],
      ['https://ecufonemire.majoissolutions.com/rest/opportunities/opp-1', 'DELETE'],
    ]);
  });

  it('treats already deleted Twenty records as successful', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (_url, init) => {
      if (init?.method === 'GET') {
        return new Response(JSON.stringify({ data: { facturas: [{ id: 'invoice-1' }] } }));
      }
      return new Response('', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('MAJOIS_CRM_API_TOKEN', 'test-token');

    await expect(deleteTwentyOpportunity('opp-1')).resolves.toBeUndefined();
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
    celularAsignado: '0991234567',
    salesExecutiveName: 'Alex Agent',
  };

  it('updates related invoices before updating the opportunity', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      if (init?.method === 'GET') {
        return new Response(JSON.stringify({
          data: { facturas: [invoice(), invoice({ id: 'invoice-2' })] },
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
    const expectedInvoicePatch = {
      ordenDeVenta: 'OV-2',
      name: 'Jane Doe',
      ci: '0912345678',
      ejecutivoDeVentas: 'Alex Agent',
      formaDePago: 'EFECTIVO',
      monto: { amountMicros: 25_000_000 },
      nombreDelContacto: 'Jane Doe',
      supervisorDeVentas: 'Alfredo Pinto',
      telefono: {
        primaryPhoneNumber: '999178675',
        primaryPhoneCountryCode: 'EC',
        primaryPhoneCallingCode: '+593',
        additionalPhones: [],
      },
      telefonoAsignado: {
        primaryPhoneNumber: '991234567',
        primaryPhoneCountryCode: 'EC',
        primaryPhoneCallingCode: '+593',
        additionalPhones: [],
      },
    };
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual(expectedInvoicePatch);
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toEqual(expectedInvoicePatch);
  });

  it('uses Ecuador country fields for a nine-digit invoice phone', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      if (init?.method === 'GET') {
        return new Response(JSON.stringify({
          data: { facturas: [invoice()] },
        }));
      }
      return new Response(JSON.stringify({ data: { updateOpportunity: { id: 'opp-1' } } }));
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('MAJOIS_CRM_API_TOKEN', 'test-token');

    await updateTwentyOpportunity('opp-1', {
      ...input,
      contactPhone: '969425222',
    });

    const invoiceBody = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body));
    expect(invoiceBody.telefono).toEqual({
      primaryPhoneNumber: '969425222',
      primaryPhoneCountryCode: 'EC',
      primaryPhoneCallingCode: '+593',
      additionalPhones: [],
    });
  });

  it('does not patch invoices when their values already match the deal', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      if (init?.method === 'GET') {
        return new Response(JSON.stringify({
          data: {
            facturas: [
              invoice({
                ordenDeVenta: 'OV-2',
                name: 'Jane Doe',
                ci: '0912345678',
                ejecutivoDeVentas: 'Alex Agent',
                formaDePago: 'EFECTIVO',
                monto: { amountMicros: 25_000_000 },
                nombreDelContacto: 'Jane Doe',
                supervisorDeVentas: 'Alfredo Pinto',
                telefono: {
                  primaryPhoneNumber: '999178675',
                  primaryPhoneCountryCode: 'EC',
                  primaryPhoneCallingCode: '+593',
                  additionalPhones: [],
                },
                telefonoAsignado: {
                  primaryPhoneNumber: '991234567',
                  primaryPhoneCountryCode: 'EC',
                  primaryPhoneCallingCode: '+593',
                  additionalPhones: [],
                },
              }),
            ],
          },
        }));
      }
      return new Response(JSON.stringify({ data: { updateOpportunity: { id: 'opp-1' } } }));
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('MAJOIS_CRM_API_TOKEN', 'test-token');

    await updateTwentyOpportunity('opp-1', input);

    expect(fetchMock.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'PATCH']);
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain('/opportunities/opp-1');
  });

  it('does not update the opportunity if an invoice update fails and reverts prior updates', async () => {
    let failedInvoicePatchCount = 0;
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      if (init?.method === 'GET') {
        return new Response(JSON.stringify({
          data: { facturas: [invoice(), invoice({ id: 'invoice-2' })] },
        }));
      }
      if (
        String(url).endsWith('/facturas/invoice-2') &&
        failedInvoicePatchCount++ === 0
      ) {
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
      ['https://ecufonemire.majoissolutions.com/rest/facturas/invoice-2', 'PATCH'],
      ['https://ecufonemire.majoissolutions.com/rest/facturas/invoice-1', 'PATCH'],
    ]);
    expect(JSON.parse(String(fetchMock.mock.calls[3]?.[1]?.body))).toEqual({
      ordenDeVenta: 'OV-1',
      name: 'Jane Old',
      ci: '0987654321',
      ejecutivoDeVentas: 'Old Executive',
      formaDePago: 'OTROS',
      monto: { amountMicros: 100_000_000 },
      nombreDelContacto: 'Jane Old',
      supervisorDeVentas: 'Old Supervisor',
      telefono: { primaryPhoneNumber: '999111111' },
      telefonoAsignado: { primaryPhoneNumber: '999000000' },
    });
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/opportunities/'))).toBe(
      false,
    );
  });
});
