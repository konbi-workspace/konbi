import { describe, it, expect } from 'vitest';
import { planImage, imageResultName, canReplace, isToolImage, sameFormat, canTurnInEditor, IMAGE_TOOLS } from '../src/lib/images.js';
import { wheel } from '../src/lib/zoom.js';

const src = { width: 4000, height: 3000, name: 'photo.jpg' };

describe('image tools', () => {
  it('knows which pictures', () => {
    expect(isToolImage({ name: 'a.PNG' })).toBe(true);
    expect(isToolImage({ name: 'a.svg' })).toBe(false);
    expect(sameFormat('a.gif')).toBe('image/png');
  });
  it('resizes', () => {
    expect(planImage('resize', { mode: 'percent', percent: '50' }, src)).toMatchObject({ width: 2000, height: 1500, type: 'image/jpeg' });
    expect(planImage('resize', { mode: 'box', width: '1920', height: '' }, src)).toMatchObject({ width: 1920, height: 1440 });
    expect(planImage('resize', { mode: 'box', width: '1000', height: '500' }, src)).toMatchObject({ width: 667, height: 500 });
  });
  it('converts, compresses', () => {
    expect(planImage('convert', { format: 'png' }, src)).toMatchObject({ type: 'image/png', quality: undefined });
    expect(planImage('convert', { format: 'webp', quality: '80' }, src)).toMatchObject({ type: 'image/webp', quality: 0.8 });
    expect(planImage('compress', { quality: '75', max: '2000' }, { ...src, name: 'a.png' })).toMatchObject({ type: 'image/webp', width: 2000, height: 1500 });
    expect(planImage('compress', { quality: '75', max: '0' }, src)).toMatchObject({ width: 4000 });
  });
  it('leaves crop, turn and mirror to the photo editor (konbi/infra#88)', () => {
    expect(IMAGE_TOOLS.map((t) => t.id)).toEqual(['resize', 'convert', 'compress', 'strip']);
    expect(canTurnInEditor({ name: 'a.gif', size: 10 })).toBe(true);
    expect(canTurnInEditor({ name: 'a.jpg', size: 60 * 1024 * 1024 })).toBe(false);
  });
  it('names results', () => {
    expect(imageResultName('photo.jpeg', 'resize', 'image/jpeg')).toBe('photo (resized).jpg');
    expect(imageResultName('photo.png', 'convert', 'image/webp')).toBe('photo.webp');
    expect(canReplace('photo.jpeg', 'resize', 'image/jpeg')).toBe(true);
    expect(canReplace('photo.png', 'compress', 'image/webp')).toBe(false);
    expect(canReplace('photo.png', 'convert', 'image/png')).toBe(false);
  });
});

describe('the wheel', () => {
  const turn = (more) => wheel({ deltaX: 0, deltaY: 100, deltaMode: 0, shiftKey: false, ctrlKey: false, ...more });
  it('moves the picture', () => {
    expect(turn({})).toEqual({ dx: 0, dy: -100 });
  });
  it('zooms with Shift, also when the browser reports it sideways, and with Ctrl', () => {
    expect(turn({ shiftKey: true }).factor).toBeLessThan(1);
    expect(turn({ shiftKey: true, deltaY: 0, deltaX: -100 }).factor).toBeGreaterThan(1);
    expect(turn({ ctrlKey: true }).factor).toBeLessThan(1);
  });
});
