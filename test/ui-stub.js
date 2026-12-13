import { createElement as h } from 'react';
export const Icon = () => null;
export const Loading = () => h('p', null, 'loading');
export const Input = (props) => h('input', props);
export const Button = ({ children, icon, variant, ...props }) => h('button', props, children);
export const ToolbarButton = ({ label, icon, compact, active, ...props }) => h('button', { type: 'button', 'aria-label': label, ...props });
