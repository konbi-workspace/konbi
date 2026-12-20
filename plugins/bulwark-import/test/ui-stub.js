// Stands in for the webmail's UI kit in tests: plain elements.
import { createElement as h } from 'react';
const box = ({ children }) => h('div', null, children);
export const Alert = box, Stack = box, Text = box;
export const Loading = () => h('div', null, 'loading');
export const Field = ({ label, hint, children }) => h('label', null, label, children, hint);
export const Input = (p) => h('input', p);
export const Button = ({ children, disabled, type }) => h('button', { disabled, type }, children);
