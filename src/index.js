// SFTPGo for Bulwark Mail (konbi). See SPEC.md.
//
// Every request to SFTPGo goes through the webmail's secret proxy with the
// "sftpgo" credential (an SFTPGo user API key), so the key never reaches the
// plugin. Milestone M1: the connection and settings section (F1).

import { setApi } from './lib/host.js';
import { SettingsSection } from './ui/settings-section.js';

export async function activate(api) {
  setApi(api);
}

export const hooks = {};

export const slots = {
  'settings-section': { component: SettingsSection },
};
