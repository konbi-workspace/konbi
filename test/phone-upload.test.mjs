import { describe, expect, it } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
const { PhoneUploadButton } = await import('../src/ui/phone-upload.js');

describe('the phone upload button', () => {
  it('is the webmail\'s round button, fixed at the bottom right, named for screen readers', () => {
    const html = renderToStaticMarkup(h(PhoneUploadButton, { label: 'Upload', testid: 'up', onClick: () => {} }));
    expect(html).toContain('data-size="icon-lg"');
    expect(html).toContain('aria-label="Upload"');
    expect(html).toContain('position:fixed;inset-inline-end:16px;bottom:16px');
    expect(html).toContain('width:56px;height:56px');
  });
});
