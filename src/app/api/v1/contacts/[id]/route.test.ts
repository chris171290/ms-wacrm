import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireApiKey: vi.fn(),
  getContactById: vi.fn(),
  setContactTags: vi.fn(),
  resolveAuditUserId: vi.fn(),
  hasIntegratedDeal: vi.fn(),
}));

vi.mock('@/lib/auth/api-context', () => ({
  requireApiKey: mocks.requireApiKey,
}));

vi.mock('@/lib/api/v1/contacts', () => ({
  getContactById: mocks.getContactById,
  setContactTags: mocks.setContactTags,
  resolveAuditUserId: mocks.resolveAuditUserId,
  hasIntegratedDeal: mocks.hasIntegratedDeal,
  ContactError: class ContactError extends Error {
    status: number;
    constructor(message: string, status = 500) {
      super(message);
      this.status = status;
    }
  },
}));

import { PATCH } from './route';

const params = { params: Promise.resolve({ id: 'contact-1' }) };

function request(body: unknown) {
  return new Request('http://localhost/api/v1/contacts/contact-1', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('PATCH /api/v1/contacts/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasIntegratedDeal.mockResolvedValue(false);
  });

  it('rejects contact changes when the contact has an integrated deal', async () => {
    const supabase = {
      from: vi.fn(),
    };
    mocks.requireApiKey.mockResolvedValue({
      supabase,
      accountId: 'account-1',
    });
    mocks.getContactById.mockResolvedValue({ id: 'contact-1' });
    mocks.hasIntegratedDeal.mockResolvedValue(true);

    const response = await PATCH(request({ name: 'Updated name' }), params);

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { code: 'contact_locked' },
    });
    expect(mocks.hasIntegratedDeal).toHaveBeenCalledWith(
      supabase,
      'account-1',
      'contact-1',
    );
    expect(supabase.from).not.toHaveBeenCalled();
  });
});
