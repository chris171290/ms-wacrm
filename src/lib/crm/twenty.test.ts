import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTwentyOpportunity, type CreateOpportunityInput } from './twenty';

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
