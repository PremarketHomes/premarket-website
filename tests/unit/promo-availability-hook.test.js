// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

const authFetch = vi.fn();
vi.mock('../../src/app/utils/authFetch', () => ({ authFetch: (...a) => authFetch(...a) }));
import { usePromoAvailability } from '../../src/app/hooks/usePromoAvailability';

const reply = (body, ok = true) => Promise.resolve({ ok, json: async () => body });
beforeEach(() => authFetch.mockReset());

describe('usePromoAvailability', () => {
  it('hidden by default, shown only when the server says exactly available: true', async () => {
    authFetch.mockReturnValue(reply({ available: true }));
    const { result } = renderHook(() => usePromoAvailability({ userUid: 'u1', ownerUid: '' }));
    expect(result.current).toBe(false); // nothing flashes while checking
    await waitFor(() => expect(result.current).toBe(true));
    expect(authFetch).toHaveBeenCalledWith('/api/promo/availability');
  });

  it('hidden when no promotion is available, on errors, and on anything unexpected (fails closed)', async () => {
    // built lazily, so the rejected one is only created when the hook asks for it
    for (const make of [() => reply({ available: false }), () => reply({ error: 'x' }, false), () => Promise.reject(new Error('offline')), () => reply({ available: 'yes' })]) {
      authFetch.mockImplementationOnce(make);
      const { result } = renderHook(() => usePromoAvailability({ userUid: 'u1', ownerUid: '' }));
      await new Promise((res) => setTimeout(res, 10));
      expect(result.current).toBe(false);
    }
  });

  it('asks for the SELECTED agent and re-checks when the agent changes', async () => {
    // String(): vitest's own matchers may invoke the mock with no arguments while inspecting it
    authFetch.mockImplementation((url) => reply({ available: String(url ?? '').includes('agentA') }));
    const { result, rerender } = renderHook((p) => usePromoAvailability(p), { initialProps: { userUid: 'bso', ownerUid: 'agentA', needsOwner: true } });
    await waitFor(() => expect(result.current).toBe(true));
    rerender({ userUid: 'bso', ownerUid: 'agentB', needsOwner: true });
    expect(result.current).toBe(false); // hidden immediately on change
    await new Promise((res) => setTimeout(res, 10));
    expect(result.current).toBe(false);
    expect(authFetch).toHaveBeenLastCalledWith('/api/promo/availability?ownerUid=agentB');
  });

  it('a BSO sees nothing (and nothing is fetched) until an agent is chosen; nothing before the role is known', async () => {
    renderHook(() => usePromoAvailability({ userUid: 'bso', ownerUid: '', needsOwner: true }));
    renderHook(() => usePromoAvailability({ userUid: 'u1', ownerUid: '', ready: false }));
    await new Promise((res) => setTimeout(res, 10));
    expect(authFetch).not.toHaveBeenCalled();
  });
});
