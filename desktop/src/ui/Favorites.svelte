<script lang="ts">
  import { store } from '../lib/store.svelte';
  import StationList from './StationList.svelte';
</script>

<div class="pane full">
  {#if store.favorites.length}
    <div class="bar"><h1>Presets</h1><p class="soft">The first eight sit under the dial. Press 1 to 8 to play them.</p></div>
    <StationList items={store.favorites} numbered />
  {:else}
    <div class="empty">
      <h2>No presets yet</h2>
      <p>Select the star beside any station to keep it here. Your first eight also get a button under the dial.</p>
      <button class="btn" onclick={() => store.go(store.area ? 'near' : 'world')}>Find stations</button>
    </div>
  {/if}
</div>
