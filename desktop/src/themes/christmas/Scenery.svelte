<script lang="ts">
  // Falling snow. Near flakes are larger, brighter and quicker than far ones.
  let { moving }: { moving: boolean } = $props();
  let canvas = $state<HTMLCanvasElement>();
  let w = $state(0);
  let h = $state(0);

  $effect(() => {
    if (!moving || !canvas || !w || !h) return;
    const g = canvas.getContext('2d')!;
    const dpr = devicePixelRatio || 1;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    g.scale(dpr, dpr);
    g.fillStyle = '#fff';
    const flakes = Array.from({ length: Math.min(130, Math.round((w * h) / 9000)) }, () => {
      const near = Math.random() ** 2;
      return { x: Math.random() * w, y: Math.random() * h, r: 0.9 + near * 1.9, v: 14 + near * 34, sway: Math.random() * 7, alpha: 0.3 + near * 0.5 };
    });
    let last = performance.now();
    let frame = requestAnimationFrame(function fall(now) {
      frame = requestAnimationFrame(fall);
      if (now - last < 30) return; // half speed is smooth enough for snow
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      g.clearRect(0, 0, w, h);
      for (const f of flakes) {
        f.y += f.v * dt;
        f.x += Math.sin(now / 1800 + f.sway) * f.v * 0.4 * dt;
        if (f.y > h + 4) [f.x, f.y] = [Math.random() * w, -4];
        g.globalAlpha = f.alpha;
        g.beginPath();
        g.arc(f.x, f.y, f.r, 0, 7);
        g.fill();
      }
    });
    return () => cancelAnimationFrame(frame);
  });
</script>

<svelte:window bind:innerWidth={w} bind:innerHeight={h} />
{#if moving}<canvas bind:this={canvas} aria-hidden="true"></canvas>{/if}

<style>
  canvas { position: fixed; inset: 0; width: 100%; height: 100%; z-index: 10; pointer-events: none; }

  /* It falls behind the words and controls. */
  :global(:root[data-look='christmas'] :is(.shell > *, .glass > :not(svg), .pane)) { z-index: 11; }

  /* A knitted border along the header. */
  :global(:root[data-look='christmas'] [data-part='header']) {
    padding-bottom: 20px;
    background: repeat-x left bottom 3px / 28px 12px
      url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 14 6' shape-rendering='crispEdges'%3E%3Cpath fill='%23fdf6e6' d='M2 0h1v1h-1zM1 1h1v1h-1zM2 1h1v1h-1zM3 1h1v1h-1zM2 2h1v1h-1zM1 3h1v1h-1zM2 3h1v1h-1zM3 3h1v1h-1zM0 4h1v1h-1zM1 4h1v1h-1zM2 4h1v1h-1zM3 4h1v1h-1zM4 4h1v1h-1zM2 5h1v1h-1z'/%3E%3Cpath fill='%23ff6b6b' d='M9 0h1v1h-1zM8 1h1v1h-1zM10 1h1v1h-1zM7 2h1v1h-1zM11 2h1v1h-1zM8 3h1v1h-1zM10 3h1v1h-1zM9 4h1v1h-1z'/%3E%3Cpath fill='%23ffcb57' d='M9 2h1v1h-1z'/%3E%3C/svg%3E"),
      var(--shell);
  }
  :global(:root[data-look='christmas'] [data-part='find']) { background: var(--key); color: var(--key-ink); }

  /* Snow on the preset keys. */
  :global(:root[data-look='christmas'] [data-part='preset']) { position: relative; }
  :global(:root[data-look='christmas'] [data-part='preset'])::before {
    content: ''; position: absolute; inset: -4px 0 auto; height: 11px; pointer-events: none;
    background: no-repeat center / 100% 100%
      url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 200 11' preserveAspectRatio='none'%3E%3Cpath fill='%23a9c0d3' d='M1 8C2 3 14 3 30 3s40-2 66 0 50-2 70 0 32 0 33 5c-6 5-14 0-24 1s-14 3-24 1-24 1-36 0-18 2-30 0-20 2-32 0-16 1-26 0S6 12 1 8z'/%3E%3Cpath fill='%23fff' d='M1 7C2 2 14 2 30 2s40-2 66 0 50-2 70 0 32 0 33 5c-6 4-14-1-24 0s-14 3-24 1-24 1-36 0-18 2-30 0-20 2-32 0-16 1-26 0S6 11 1 7z'/%3E%3C/svg%3E");
  }
  :global(:root[data-look='christmas'] [data-part='preset']:nth-child(even))::before { transform: scaleX(-1); }

  /* The play button is a glass bauble with a gold cap. */
  :global(:root[data-look='christmas'] [data-part='play']) {
    position: relative;
    background: radial-gradient(circle at 32% 26%, #ffd9d2 0 3%, #f0606a 9%, var(--key) 42%, var(--key-deep) 100%);
    box-shadow: inset 0 -5px 9px #4d0610, 0 0 18px #c3202f59;
  }
  :global(:root[data-look='christmas'] [data-part='play'])::before {
    content: ''; position: absolute; left: 50%; top: -6px; width: 16px; height: 8px; margin-left: -8px;
    border-radius: 2px 2px 1px 1px; background: linear-gradient(90deg, #a8781f, #ffe39a 40%, #c79232);
  }

  /* A star rides the scale under the needle. */
  :global(:root[data-look='christmas'] [data-part='needle'])::after {
    content: ''; position: absolute; left: 50%; bottom: -5px; width: 19px; height: 19px; margin-left: -9.5px; background: var(--needle);
    clip-path: polygon(50% 0, 60% 36%, 100% 50%, 60% 64%, 50% 100%, 40% 64%, 0 50%, 40% 36%);
  }
</style>
