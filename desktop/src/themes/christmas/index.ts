import type { Theme } from '../theme';
import Scenery from './Scenery.svelte';
import { stations } from './stations';
import Village from './Village.svelte';

/** Evergreen lacquer, a midnight dial and warm bulbs. */
export default {
  id: 'christmas',
  name: 'Christmas',
  colors: {
    '--shell': '#17513b',
    '--shell-deep': '#0e3a29',
    '--shell-ink': '#fdf6e6',
    '--nav-ink': '#17513b',
    '--key': '#c3202f',
    '--key-deep': '#8c1220',
    '--key-ink': '#fff6e4',
    '--glass': '#0b1626',
    '--glass-ink': '#f8efdc',
    '--glass-soft': '#9fb0c4',
    '--glass-raised': '#182840',
    '--glass-line': '#33465f',
    '--needle': '#ffcb57',
    '--mark-off': '#40526b',
    '--grille-off': '#22334b',
    '--accent': 'light-dark(#b01c2b, #ffcb57)',
    '--paper': 'light-dark(#f7faf9, #101d22)',
    '--raised': 'light-dark(#ffffff, #1a2a30)',
    '--ink': 'light-dark(#14241d, #f4efe2)',
    '--soft': 'light-dark(#546860, #9db2b0)',
    '--line': 'light-dark(#d8e3df, #263a40)',
    '--hover': 'light-dark(#ebf2ef, #182930)',
    '--border': 'light-dark(#b3c5be, #3d5860)',
    '--land': 'light-dark(#ffffff, #1b3238)',
    '--water': 'light-dark(#d5e4ec, #0b1626)',
  },
  lights: ['#ff5346', '#ffb938', '#45cf7c', '#58b0ff', '#fff0cf'],
  grille: {
    ink: { g: '#2f9e64', r: '#ff5346', y: '#ffcb57', b: '#58b0ff', w: '#dce8f3', t: '#8a5a3a' },
    rows: [
      '     y           w  w  w  ',
      '     g      y     w w w   ',
      '    ggg     g      www    ',
      '    grg    ggg   wwwwwww  ',
      '   ggggg   gyg     www    ',
      '   gbggg  ggggg   w w w   ',
      '  gggygrg grggb  w  w  w  ',
      'wwwwwtwwwwwwtwwwwwwwwwwwww',
    ],
  },
  scenery: Scenery,
  player: Village,
  season: {
    from: '12-01',
    to: '01-06',
    icon: 'M12 2.500L7.500 8.500h2.200L6 13.500h2.600L4.500 18.500h15L15.400 13.500H18L14.300 8.500h2.200zM12 18.500V22',
    greeting: 'Merry Christmas! The dial is strung with lights.',
    stations,
  },
} satisfies Theme as Theme;
