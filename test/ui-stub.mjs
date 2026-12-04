// Plain stand-ins for the webmail's UI kit, enough to drive the screens.
import { createElement as h } from 'react';

const box = ({ children }) => h('div', null, children);
export const Stack = box, Row = box;
export const Text = ({ children }) => h('p', null, children);
export const Badge = ({ children }) => h('span', null, children);
export const Alert = box;
export const Loading = ({ label }) => h('p', null, label);
export const Icon = () => null;
export const EmptyState = ({ title }) => h('p', null, title);
export const ProgressBar = () => null;
export const Segmented = () => null;
export const Button = ({ children, onClick, disabled }) => h('button', { type: 'button', onClick, disabled }, children);
export const ToolbarButton = ({ label, onClick }) => h('button', { type: 'button', onClick }, label);
export const Input = (props) => h('input', props);
export const SearchInput = ({ value, onChange, label }) => h('input', { value, onChange: (e) => onChange(e.target.value), 'aria-label': label });
export const Field = ({ label, children }) => h('label', null, label, children);
export const Checkbox = ({ checked, label, onChange }) => h('label', null, h('input', { type: 'checkbox', checked, onChange: (e) => onChange(e.target.checked) }), label);
export const ListRow = ({ title, subtitle, actions }) => h('div', null, h('span', null, title), h('small', null, subtitle), actions);
export const Tabs = ({ tabs, onChange }) => h('div', null, tabs.map((x) => h('button', { key: x.id, type: 'button', role: 'tab', onClick: () => onChange(x.id) }, x.label)));
