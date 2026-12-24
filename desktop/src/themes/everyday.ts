import type { Theme } from './theme';

export const everyday: Theme[] = [
  { id: 'tomato', name: 'Tomato', colors: {} },
  {
    id: 'cobalt', name: 'Cobalt',
    colors: { '--shell': '#1d4fc4', '--shell-deep': '#163f9f', '--accent': 'light-dark(#1d4fc4, #86a8ff)', '--needle': '#6f9bff' },
  },
  {
    id: 'ivory', name: 'Ivory',
    colors: { '--shell': '#e9e2d2', '--shell-deep': '#d8cfbb', '--shell-ink': '#231f1a', '--nav-ink': '#fff', '--accent': 'light-dark(#9a4a00, #f0b26b)', '--needle': '#ff9d3c' },
  },
  {
    id: 'black', name: 'Black',
    colors: { '--shell': '#2b2928', '--shell-deep': '#1d1b1a', '--key': '#4a4543', '--accent': 'light-dark(#b32512, #ff6a4d)' },
  },
];
