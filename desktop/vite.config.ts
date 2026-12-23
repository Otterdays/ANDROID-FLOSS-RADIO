import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

// Relative base: the app is served under a random path on a local port.
export default defineConfig({ base: './', plugins: [svelte()], build: { target: 'es2022', chunkSizeWarningLimit: 900 } });
