<script lang="ts">
  import { menu } from './actions.svelte';
  let w = $state(0);
  let h = $state(0);
  let el = $state<HTMLElement>();
  let from: HTMLElement | null = null;
  const x = $derived(menu.at ? Math.max(8, Math.min(menu.at.x, innerWidth - w - 8)) : 0);
  const y = $derived(menu.at ? Math.max(8, Math.min(menu.at.y, innerHeight - h - 8)) : 0);
  function close() {
    menu.at = null;
    from?.focus();
  }
  $effect(() => {
    if (!menu.at || !el) return;
    from = document.activeElement as HTMLElement;
    el.querySelector('button')?.focus();
  });
  function keys(e: KeyboardEvent) {
    const all = [...el!.querySelectorAll('button')];
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape' || e.key === 'Tab') close();
    else if (e.key === 'ArrowDown') all[(at + 1) % all.length].focus();
    else if (e.key === 'ArrowUp') all[(at - 1 + all.length) % all.length].focus();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
</script>

{#if menu.at}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="back" onclick={close} oncontextmenu={(e) => { e.preventDefault(); close(); }}></div>
  <div class="menu" role="menu" tabindex="-1" bind:this={el} bind:clientWidth={w} bind:clientHeight={h} style:left="{x}px" style:top="{y}px" onkeydown={keys}>
    {#each menu.items as i}<button role="menuitem" class="clip" onclick={() => { close(); i.run(); }}>{i.label}</button>{/each}
  </div>
{/if}

<style>
  .back { position: fixed; inset: 0; z-index: 20; }
  .menu { position: fixed; z-index: 21; min-width: 200px; max-width: 300px; padding: 6px; border-radius: 12px; background: var(--raised); border: 1px solid var(--line); box-shadow: 0 10px 32px #0004; }
  button { display: block; width: 100%; text-align: left; padding: 8px 12px; border-radius: 7px; }
  button:hover, button:focus-visible { background: var(--hover); outline: 0; }
</style>
