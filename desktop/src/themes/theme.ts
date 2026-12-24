import type { Component } from 'svelte';
import type { Stream } from '../lib/types';

/** Every colour the interface uses. Defaults are in app.css; a theme sets the ones it changes. */
export type Token =
  | '--shell' | '--shell-deep' | '--shell-ink' // coloured bars and main buttons
  | '--nav-ink' // text on the selected tab
  | '--key' | '--key-deep' | '--key-ink' // the play button
  | '--glass' | '--glass-ink' | '--glass-soft' | '--glass-raised' | '--glass-line' // dial and player
  | '--needle' | '--mark-off' | '--grille-off' // needle, silent stations, unlit speaker holes
  | '--accent' | '--paper' | '--raised' | '--ink' | '--soft' | '--line' | '--hover' | '--border' // list and dialogs
  | '--land' | '--water'; // map

/** A tab in the header with the season's stations. */
export interface Stations {
  /** Lower-case words that mark a station as the season's by its name, and by its tags. */
  words: string[];
  tags: string[];
  /** Tagged stations to leave out, when their name doesn't mention the season. */
  skip?: RegExp;
  moods: { name: string; test: (s: Stream, text: string) => boolean }[];
}

export interface Theme {
  id: string;
  name: string;
  /** Use light-dark(day, night) for a colour that differs between light and dark. */
  colors: Partial<Record<Token, string>>;
  /** Hangs a string of lights on the dial: one bulb per station, in these colours. Also used on the map and speaker. */
  lights?: string[];
  /** A picture in the speaker holes while they're unlit: 8 rows of 26, each character a key of `ink`, or a space. */
  grille?: { rows: string[]; ink: Record<string, string> };
  /** Drawn over the whole window. Gets `moving`. */
  scenery?: Component<{ moving: boolean }>;
  /** Drawn behind the player's controls. */
  player?: Component;
  /** Gives the theme its own on/off button in the header between two dates (MM-DD, may span New Year). */
  season?: { from: string; to: string; icon: string; greeting: string; stations?: Stations };
}

export function inSeason(t: Theme, now = new Date()): boolean {
  if (!t.season) return false;
  const day = `${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const { from, to } = t.season;
  return from <= to ? day >= from && day <= to : day >= from || day <= to;
}
