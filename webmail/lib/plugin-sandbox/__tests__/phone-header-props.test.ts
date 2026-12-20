import { describe, expect, it } from 'vitest';
import { slotPropsFor } from '../permissions';
import type { InstalledPlugin } from '../../plugin-types';

describe('presses in the phone header', () => {
  it('reach the page: the frame is given them', () => {
    const plugin = { id: 'x', permissions: ['ui:app-page'] } as unknown as InstalledPlugin;
    const press = { n: 1, id: 'back' };
    expect(slotPropsFor(plugin, 'app-page', { pageId: 'p', menuTick: 1, headerPress: press })).toEqual({ pageId: 'p', menuTick: 1, headerPress: press });
  });
});
