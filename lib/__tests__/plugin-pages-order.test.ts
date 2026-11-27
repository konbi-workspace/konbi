import { describe, it, expect, beforeEach } from 'vitest';
import { allPages, resetPages, setPluginPageOrder, setPluginPages } from '../plugin-sandbox/pages';

describe('plugin page order', () => {
  beforeEach(() => { resetPages(); setPluginPageOrder([]); });
  it('follows install order, not the order setPages arrives in', () => {
    setPluginPageOrder(['drive', 'photos']);
    setPluginPages('photos', 'Photos', [{ id: 'photos', title: 'Photos' } as never]);
    setPluginPages('drive', 'Drive', [{ id: 'files', title: 'Drive' } as never]);
    expect(allPages().map((p) => p.pluginId)).toEqual(['drive', 'photos']);
  });
});
