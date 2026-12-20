import { afterEach, describe, expect, it } from 'vitest';
import { checkPages, clearPluginPages, pageTakesFiles, setPluginPages } from '../pages';

describe('pages that take dropped files', () => {
  afterEach(() => clearPluginPages('drive'));

  it('takesFiles is a flag, kept only when true', () => {
    expect(checkPages([{ id: 'drive', title: 'Drive', takesFiles: true }])[0].takesFiles).toBe(true);
    expect(checkPages([{ id: 'drive', title: 'Drive', takesFiles: false }])[0].takesFiles).toBeUndefined();
    expect(() => checkPages([{ id: 'drive', title: 'Drive', takesFiles: 'yes' }])).toThrow(/takesFiles/);
  });

  it('the page on screen says whether the overlay should step aside', () => {
    setPluginPages('drive', 'Drive', checkPages([{ id: 'drive', title: 'Drive', takesFiles: true }]));
    expect(pageTakesFiles('/apps/drive')).toBe(true);
    expect(pageTakesFiles('/fr/apps/drive/files/docs')).toBe(true);
    expect(pageTakesFiles('/apps/other')).toBe(false);
    expect(pageTakesFiles('/mail')).toBe(false);
    expect(pageTakesFiles('/apps')).toBe(false);
  });

  it('a page without the flag leaves the overlay alone', () => {
    setPluginPages('drive', 'Drive', checkPages([{ id: 'drive', title: 'Drive' }]));
    expect(pageTakesFiles('/apps/drive')).toBe(false);
  });
});
