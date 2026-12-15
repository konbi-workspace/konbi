// Stand-ins for the host's components: they draw their words, so that screens can be tested.
import { createElement as h } from 'react';

const kit = (name) => ({ children, title, label, description, actions, subtitle }) => h('div', { 'data-kit': name }, title, label, description, subtitle, actions, children);
export const Alert = kit('Alert');
export const Breadcrumbs = kit('Breadcrumbs');
export const Button = ({ children, onClick }) => h('button', { type: 'button', 'data-kit': 'Button', onClick }, children);
export const Card = kit('Card');
export const EmptyState = kit('EmptyState');
export const Field = kit('Field');
export const Icon = kit('Icon');
export const Input = kit('Input');
export const ListRow = kit('ListRow');
export const Loading = kit('Loading');
export const Page = kit('Page');
export const PageHeader = kit('PageHeader');
export const Segmented = kit('Segmented');
export const SettingRow = kit('SettingRow');
export const Switch = kit('Switch');
export const ToolbarButton = kit('ToolbarButton');
export const ToolbarSpacer = kit('ToolbarSpacer');
export const Select = kit('Select');
export const Section = kit('Section');
