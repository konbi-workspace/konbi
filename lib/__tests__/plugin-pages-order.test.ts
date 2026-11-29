import { describe, it, expect, beforeEach } from 'vitest';
import { allPages, checkPages, resetPages, setPluginPageOrder, setPluginPages } from '../plugin-sandbox/pages';
import { sortByInstallOrder } from '@/hooks/use-plugin-pages';

describe('plugin page order', () => {
  beforeEach(() => { resetPages(); setPluginPageOrder([]); });
  it('follows install order, not the order setPages arrives in', () => {
    setPluginPageOrder(['drive', 'photos']);
    setPluginPages('photos', 'Photos', [{ id: 'photos', title: 'Photos' } as never]);
    setPluginPages('drive', 'Drive', [{ id: 'files', title: 'Drive' } as never]);
    expect(allPages().map((p) => p.pluginId)).toEqual(['drive', 'photos']);
  });
  it('puts a page that asks for a later place after the others, wherever it was installed', () => {
    const installed = ['projects', 'drive', 'chat'];
    setPluginPageOrder(installed);
    setPluginPages('projects', 'Projects', checkPages([{ id: 'projects', title: 'Projects', order: 100 }]));
    setPluginPages('chat', 'Chat', checkPages([{ id: 'chat', title: 'Chat' }]));
    setPluginPages('drive', 'Drive', checkPages([{ id: 'files', title: 'Drive' }]));
    expect(allPages().map((p) => p.pluginId)).toEqual(['drive', 'chat', 'projects']);
    expect(sortByInstallOrder(allPages(), installed).map((p) => p.pluginId)).toEqual(['drive', 'chat', 'projects']);
  });
  it('refuses an order that is not a small whole number', () => {
    for (const order of ['last', 1.5, 5000]) expect(() => checkPages([{ id: 'a', title: 'A', order }])).toThrow('order');
  });
});
