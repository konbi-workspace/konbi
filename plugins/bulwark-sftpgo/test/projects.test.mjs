// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import * as React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { fakeApi } from '../test-utils/fake-api.mjs';
import { createPath, emailProjects, isInside, projectsClient } from '../src/lib/projects.js';
import { SAVE_FOLDER_KEY } from '../src/lib/save.js';
import { SaveDialog } from '../src/ui/save-dialog.js';
import { projectButton } from '../src/ui/folder-project.js';

const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
afterEach(cleanup);

const folders = [
  { slug: 'villa', name: 'Villa', tag: 'p-villa', path: '/konbi/Clients/Villa' },
  { slug: 'cafe', name: 'Café', tag: 'p-cafe', path: null },          // not visible to me
];
const service = {
  'proxy.accounts': async () => [{ credentialId: 'projects', connected: true, origin: 'http://svc' }],
  'proxy.fetch': async () => ({ status: 200, body: JSON.stringify(folders) }),
};

describe('projects', () => {
  it('knows an email\'s project folders', () => {
    expect(emailProjects(folders, ['$seen', '$label:p-villa', '$label:p-cafe']).map((p) => p.slug)).toEqual(['villa']);
    expect(emailProjects(folders, undefined)).toEqual([]);
  });
  it('paths', () => {
    expect(createPath('/Clients/Dupont villa')).toBe('new/folder/Clients/Dupont villa');
    expect(isInside('/a/b', '/a')).toBe(true); expect(isInside('/ab', '/a')).toBe(false);
  });
  it('is absent without the server credential', async () => {
    expect(await projectsClient(fakeApi({ handlers: { 'proxy.accounts': async () => [{ credentialId: 'sftpgo', connected: true, origin: 'x' }] } }))).toBeNull();
  });
  it('offers "Create project" on a free folder only, and links to a folder\'s project', async () => {
    const api = fakeApi({ translations: manifest.locales });
    expect(projectButton({ api, project: { state: 'taken' } })).toBeNull();
    expect(projectButton({ api, project: null })).toBeNull();
    render(React.createElement('div', null, projectButton({ api, project: { state: 'free', path: '/Clients/Villa' } })));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Create project' })); });
    expect(api.calls('ui.openAppPage')[0].args).toEqual(['projects', 'projects', 'new/folder/Clients/Villa']);
    cleanup();
    render(React.createElement('div', null, projectButton({ api, project: { state: 'inside', project: { slug: 'villa', name: 'Villa' } } })));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Project: Villa' })); });
    expect(api.calls('ui.openAppPage')[1].args[2]).toBe('p/villa');
  });
});

describe('saving from a project email', () => {
  const open = async (keywords) => {
    const api = fakeApi({ translations: manifest.locales, handlers: { ...service, 'email.get': async () => ({ keywords }) } });
    await api.storage.set(SAVE_FOLDER_KEY, '/Mail');
    const client = { list: async () => [] };
    await act(async () => { render(React.createElement(SaveDialog, { api, client, onResult: () => {}, kind: 'attachment', emailId: 'e', blobId: 'b', name: 'a.pdf', size: 1 })); });
    return api;
  };
  it('opens on the project\'s folder', async () => {
    await open(['$label:p-villa']);
    expect(screen.getByTestId('save-projects').textContent).toContain('Villa');
    expect(screen.getByTitle('/konbi/Clients/Villa')).toBeTruthy();
  });
  it('keeps the last folder otherwise', async () => {
    await open([]);
    expect(screen.queryByTestId('save-projects')).toBeNull();
    expect(screen.getByTitle('/Mail')).toBeTruthy();
  });
});
