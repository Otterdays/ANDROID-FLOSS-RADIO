<script lang="ts" module>
  const P = {
    play: 'M8 5.2v13.6L19 12z',
    stop: 'M7 7h10v10H7z',
    pause: 'M7 5.5h3.6v13H7zM13.4 5.5H17v13h-3.6z',
    next: 'M5 6v12l9-6zM15.5 6H18v12h-2.5z',
    prev: 'M19 6v12l-9-6zM6 6h2.5v12H6z',
    star: 'M12 3.6l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 17l-5.2 2.8 1-5.9L3.500 9.800l5.900-.8z',
    record: 'M12 6a6 6 0 100 12 6 6 0 000-12z',
  };
  const L = {
    more: 'M5 12h.01M12 12h.01M19 12h.01',
    gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500v5M9 14.500v5',
    moon: 'M19.500 14.500A8 8 0 019.500 4.500a8 8 0 1010 10z',
    vol: 'M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4 4 0 010 6M18 6.500a8 8 0 010 11',
    mute: 'M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5',
    dice: 'M4 4h16v16H4zM8.500 8.500h.01M15.500 15.500h.01M15.500 8.500h.01M8.500 15.500h.01',
    up: 'M6 14l6-6 6 6',
    down: 'M6 10l6 6 6-6',
    close: 'M6 6l12 12M18 6L6 18',
    shuffle: 'M3 7h4l9 10h4M3 17h4l2.500-2.800M13 9.800L16 7h4M18 4.500L20.500 7 18 9.500M18 14.500l2.500 2.500-2.500 2.500',
    repeat: 'M4 11V9a2 2 0 012-2h13M16.500 4.500L19 7l-2.500 2.500M20 13v2a2 2 0 01-2 2H5M7.500 14.500L5 17l2.500 2.500',
    plus: 'M12 6v12M6 12h12',
    minus: 'M6 12h12',
    home: 'M12 4v3M12 17v3M4 12h3M17 12h3M12 8.500a3.500 3.500 0 100 7 3.500 3.500 0 000-7z',
  };
  export type IconName = keyof typeof P | keyof typeof L;
</script>

<script lang="ts">
  let { name, size = 20, outline = false }: { name: IconName; size?: number; outline?: boolean } = $props();
  const solid = $derived(name in P && !outline);
  const d = $derived((P as Record<string, string>)[name] ?? (L as Record<string, string>)[name]);
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill={solid ? 'currentColor' : 'none'} stroke="currentColor"
  stroke-width={name === 'more' ? 2.4 : name === 'dice' ? 2.6 : solid ? 1 : 1.8} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path {d} /></svg>
