<script lang="ts">
  import { player } from '../lib/player.svelte';
  import { store } from '../lib/store.svelte';
  import { look } from '../themes/index.svelte';

  // Speaker perforations; each column is a frequency band, lit from the bottom.
  const COLS = 26;
  const ROWS = 8;
  const STEP = 7;
  let canvas: HTMLCanvasElement;

  $effect(() => {
    const g = canvas.getContext('2d')!;
    const dpr = devicePixelRatio || 1;
    canvas.width = COLS * STEP * dpr;
    canvas.height = ROWS * STEP * dpr;
    g.scale(dpr, dpr);
    const css = getComputedStyle(canvas);
    const bins = new Uint8Array(512);
    const level = new Float32Array(COLS);
    const live = player.status === 'playing' && store.settings.spectrum;
    const { lights, grille } = look.now;
    void store.settings.theme;
    const off = css.getPropertyValue('--grille-off');
    let frame = 0;
    const draw = () => {
      if (live) player.analyser?.getByteFrequencyData(bins);
      const lit = css.getPropertyValue('--needle');
      g.clearRect(0, 0, COLS * STEP, ROWS * STEP);
      for (let c = 0; c < COLS; c++) {
        const a = Math.floor(2 * 170 ** (c / COLS));
        const b = Math.max(a + 1, Math.floor(2 * 170 ** ((c + 1) / COLS)));
        let peak = 0;
        for (let i = a; i < b; i++) peak = Math.max(peak, bins[i]);
        level[c] = Math.max((peak / 255) ** 1.4 * (0.85 + c / COLS / 2), level[c] - 0.03);
        for (let r = 0; r < ROWS; r++) {
          const picture = !live && grille?.ink[grille.rows[ROWS - 1 - r]?.[c]];
          g.fillStyle = live && level[c] * ROWS > r + 0.5 ? (lights?.[c % lights.length] ?? lit) : picture || off;
          g.beginPath();
          g.arc((c + 0.5) * STEP, (ROWS - r - 0.5) * STEP, 2.2, 0, 7);
          g.fill();
        }
      }
      if (live) frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  });
</script>

<canvas bind:this={canvas} style:width="{COLS * STEP}px" style:height="{ROWS * STEP}px" aria-hidden="true"></canvas>

<style>
  @media (max-width: 1080px) { canvas { display: none; } }
</style>
