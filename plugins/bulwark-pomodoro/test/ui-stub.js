import { createElement as h } from 'react';
export const Icon = () => null;
export const Loading = () => h('p', null, 'loading');
export const Input = (props) => h('input', props);
export const Button = ({ children, icon, variant, busy, size, ...props }) => h('button', { type: 'button', ...props }, children);
