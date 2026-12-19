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
export const Segmented = ({ value, options = [], onChange, label }) => h("div", { role: "radiogroup", "aria-label": label }, options.map((o) => h("button", { key: o.value, type: "button", role: "radio", "aria-checked": o.value === value, onClick: () => onChange?.(o.value) }, o.label)));
export const Button = ({ children, onClick, disabled, type = 'button' }) => h('button', { type, onClick, disabled }, children);
export const ToolbarButton = ({ label, onClick }) => h('button', { type: 'button', onClick }, label);
export const Input = (props) => h('input', props);
export const SearchInput = ({ value, onChange, label }) => h('input', { value, onChange: (e) => onChange(e.target.value), 'aria-label': label });
export const Field = ({ label, children }) => h('label', null, label, children);
export const Checkbox = ({ checked, label, onChange }) => h('label', null, h('input', { type: 'checkbox', checked, onChange: (e) => onChange(e.target.checked) }), label);
export const ListRow = ({ title, subtitle, actions, onClick }) => h('div', { onClick }, h('span', null, title), h('small', null, subtitle), h('span', { onClick: (e) => e.stopPropagation() }, actions));
export const Tabs = ({ tabs, onChange }) => h('div', null, tabs.map((x) => h('button', { key: x.id, type: 'button', role: 'tab', onClick: () => onChange(x.id) }, x.label)));
// Home > Administration > Mail server
export const Card = ({ title, actions, children }) => h('section', null, title ? h('h2', null, title) : null, actions, children);
export const SettingRow = ({ label, description, children }) => h('div', null, h('span', null, label), description ? h('small', null, description) : null, children);
export const Switch = ({ checked, onChange, label, disabled }) => h('input', { type: 'checkbox', role: 'switch', 'aria-label': label, checked, disabled, onChange: (e) => onChange?.(e.target.checked) });
export const Select = ({ value, options = [], onChange, disabled, ...rest }) => h('select', { value, disabled, 'aria-label': rest['aria-label'], onChange: (e) => onChange?.(e.target.value) }, options.map((o) => h('option', { key: o.value, value: o.value }, o.label)));
export const Table = ({ columns, rows }) => h('table', null, h('tbody', null, rows.map((r, i) => h('tr', { key: r.key ?? i }, columns.map((c) => h('td', { key: c.key }, r[c.key]))))));
