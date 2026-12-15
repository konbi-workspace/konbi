import { createElement as h } from 'react';
export const Icon = () => null;
export const Loading = () => h('p', null, 'loading');
export const Input = (props) => h('input', props);
export const Button = ({ children, icon, variant, ...props }) => h('button', props, children);
