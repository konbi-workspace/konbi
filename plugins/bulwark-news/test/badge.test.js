import { describe, expect, it, vi } from 'vitest';
import { feedPage, refreshCount, showCount } from '../src/lib/badge.js';

const api = () => ({ i18n: { t: (key) => key }, ui: { setPages: vi.fn() } });

describe('the count on the icon', () => {
  it('sets the whole page entry with the number', async () => {
    const a = api();
    await showCount(a, 12);
    expect(a.ui.setPages).toHaveBeenCalledWith([feedPage(a, 12)]);
    await showCount(a, undefined);
    expect(a.ui.setPages).toHaveBeenCalledTimes(1);
  });
  it('keeps what is shown while the server prepares or fails', async () => {
    const a = api();
    await refreshCount(a, { count: async () => ({ ready: false, total: 0 }) });
    await refreshCount(a, { count: async () => { throw new Error('down'); } });
    expect(a.ui.setPages).not.toHaveBeenCalled();
    await refreshCount(a, { count: async () => ({ ready: true, total: 3 }) });
    expect(a.ui.setPages).toHaveBeenCalledWith([feedPage(a, 3)]);
  });
});
