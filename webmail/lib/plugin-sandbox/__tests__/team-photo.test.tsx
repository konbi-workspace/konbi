import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { Avatar } from '../ui-kit/components';
import { setTeamPhotoResolver } from '../ui-kit/team-photo';
import { teamPhoto } from '../team-photo-host';
import { avatarHooks } from '../../plugin-hooks';

afterEach(() => { cleanup(); setTeamPhotoResolver(null); });

describe('the photo set in Settings, in the apps', () => {
  it('comes before the picture a plugin gives', async () => {
    const ask = vi.fn(async () => 'data:image/jpeg;base64,AAAA');
    setTeamPhotoResolver(ask);
    const { container } = render(<><Avatar name="A B" email="a@b.test" src="data:image/png;base64,BBBB" /><Avatar email="a@b.test" /></>);
    await waitFor(() => expect([...container.querySelectorAll('img')].map((i) => i.getAttribute('src'))).toEqual(['data:image/jpeg;base64,AAAA', 'data:image/jpeg;base64,AAAA']));
    expect(ask).toHaveBeenCalledTimes(1);
  });
  it('leaves the plugin’s own picture or the initials without one', async () => {
    setTeamPhotoResolver(async () => null);
    const { container } = render(<Avatar name="A B" email="c@d.test" />);
    await waitFor(() => expect(container.textContent).toBe('AB'));
    expect(container.querySelector('img')).toBeNull();
  });
  it('is only ever a picture held in the address itself', async () => {
    const give = vi.spyOn(avatarHooks.onAvatarResolve, 'transform').mockResolvedValue('https://elsewhere.test/me.png');
    vi.spyOn(avatarHooks.onAvatarResolve, 'size', 'get').mockReturnValue(1);
    expect(await teamPhoto('a@b.test')).toBeNull();
    give.mockResolvedValue('data:image/jpeg;base64,AAAA');
    expect(await teamPhoto('a@b.test')).toBe('data:image/jpeg;base64,AAAA');
    expect(await teamPhoto('not an address')).toBeNull();
    vi.restoreAllMocks();
  });
});
