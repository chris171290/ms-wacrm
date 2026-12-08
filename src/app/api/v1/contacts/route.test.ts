import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireApiKey: vi.fn(),
  findOrCreateContact: vi.fn(),
  setContactTags: vi.fn(),
  getContactById: vi.fn(),
  resolveAuditUserId: vi.fn(),
  hasIntegratedDeal: vi.fn(),
}));

vi.mock('@/lib/auth/api-context', () => ({
  requireApiKey: mocks.requireApiKey,
}));

vi.mock('@/lib/api/v1/contacts', () => ({
  CONTACT_SELECT: '*, contact_tags(tags(*))',
  findOrCreateContact: mocks.findOrCreateContact,
  setContactTags: mocks.setContactTags,
  getContactById: mocks.getContactById,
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

import { POST } from './route';

function request(body: unknown) {
  return new Request('http://localhost/api/v1/contacts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/v1/contacts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('does not replace tags on an existing contact linked to an integrated deal', async () => {
    const supabase = {};
    mocks.requireApiKey.mockResolvedValue({
      supabase,
      accountId: 'account-1',
    });
    mocks.resolveAuditUserId.mockResolvedValue('user-1');
    mocks.findOrCreateContact.mockResolvedValue({
      id: 'contact-1',
      created: false,
    });
    mocks.hasIntegratedDeal.mockResolvedValue(true);

    const response = await POST(
      request({ phone: '+14155550123', tags: ['Priority'] }),
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { code: 'contact_locked' },
    });
    expect(mocks.hasIntegratedDeal).toHaveBeenCalledWith(
      supabase,
      'account-1',
      'contact-1',
    );
    expect(mocks.setContactTags).not.toHaveBeenCalled();
    expect(mocks.getContactById).not.toHaveBeenCalled();
  });
});
