// Stand-ins for the host's components: they draw their words, so that screens can be tested.
import { createElement as h } from 'react';

const kit = (name) => ({ children, title, label, description, actions, subtitle }) => h('div', { 'data-kit': name }, title, label, description, subtitle, actions, children);
export const Alert = kit('Alert');
export const Breadcrumbs = kit('Breadcrumbs');
export const Button = ({ children, onClick, type = 'button' }) => h('button', { type, 'data-kit': 'Button', onClick }, children);
export const Card = kit('Card');
export const EmptyState = kit('EmptyState');
export const Field = kit('Field');
export const Icon = kit('Icon');
export const Input = ({ value, onChange, placeholder, maxLength, 'aria-label': label }) => h('input', { 'data-kit': 'Input', value, onChange, placeholder, maxLength, 'aria-label': label });
export const ListRow = kit('ListRow');
export const Loading = kit('Loading');
export const Page = kit('Page');
export const PageHeader = kit('PageHeader');
export const Segmented = kit('Segmented');
export const SettingRow = kit('SettingRow');
export const Switch = kit('Switch');
export const ToolbarButton = ({ label, onClick }) => h('button', { type: 'button', 'data-kit': 'ToolbarButton', 'aria-label': label, onClick }, label);
export const ToolbarSpacer = kit('ToolbarSpacer');
export const Select = kit('Select');
export const Section = kit('Section');
