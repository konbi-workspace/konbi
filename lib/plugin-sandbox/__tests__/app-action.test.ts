// konbi: api.ui.runAppAction runs another plugin's message action, and nothing else.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requestAppAction, resetActions, setActionDispatcher, setPluginActions } from '../actions';

describe('requestAppAction', () => {
  const dispatch = vi.fn(async () => {});
  beforeEach(() => {
    setActionDispatcher(dispatch);
    setPluginActions('ai', 'AI', 'reader-actions', [{ id: 'add-event', label: 'Add to calendar' }]);
    setPluginActions('ai', 'AI', 'message-row-actions', [{ id: 'row-only', label: 'Row' }]);
  });
  afterEach(() => { resetActions(); setActionDispatcher(null); dispatch.mockClear(); });

  it('runs the action for the message, with nothing else of the caller\'s', () => {
    expect(requestAppAction('ai', 'add-event', { emailId: 'e1', accountId: 'a', other: 'x' })).toBe(true);
    expect(dispatch).toHaveBeenCalledWith('ai', 'reader-actions', 'add-event', { emailId: 'e1', accountId: 'a' });
  });
  it('says no for an action the reader doesn\'t offer', () => {
    for (const [plugin, action] of [['ai', 'row-only'], ['ai', 'other'], ['tasks', 'add-event']]) {
      expect(requestAppAction(plugin, action, { emailId: 'e1' })).toBe(false);
    }
    expect(dispatch).not.toHaveBeenCalled();
  });
  it('refuses a message without an id', () => {
    for (const message of [undefined, {}, { emailId: 7 }, { emailId: 'e', accountId: 5 }]) {
      expect(() => requestAppAction('ai', 'add-event', message)).toThrow('ui.runAppAction');
    }
    expect(dispatch).not.toHaveBeenCalled();
  });
});
