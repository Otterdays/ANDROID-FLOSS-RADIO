<script lang="ts" module>
  // Artwork only.
</script>

<!-- Snow lying on the player, and a village asleep along its foot. -->
<svg class="drift" aria-hidden="true" width="100%" height="15">
  <defs>
    <pattern id="xmas-drift" width="640" height="30" patternUnits="userSpaceOnUse">
      <path class="shade" d="M0 9C40 3 80 3 128 8S210 12 262 6s96-5 140 1 92 6 134 1 72-4 104 1V15H0z" />
      <path class="snow" d="M0 7C40 1 80 1 128 6S210 10 262 4s96-5 140 1 92 6 134 1 72-4 104 1V11C600 14 560 9 520 12S430 14 390 11 300 13 250 11 150 14 100 11 30 13 0 11z" />
    </pattern>
  </defs>
  <rect width="100%" height="15" fill="url(#xmas-drift)" />
</svg>
<svg class="village" aria-hidden="true" width="100%" height="25">
  <defs>
    <pattern id="xmas-village" width="560" height="50" patternUnits="userSpaceOnUse">
      <path class="hill" d="M0 19C70 12 130 20 200 16s120-3 180 1 120-3 180 2V25H0z" />
      <!-- pines -->
      <path class="pine" d="M22 21l5-11 5 11zM36 22l4-8 4 8zM168 21l5-12 5 12zM182 22l4-8 4 8zM262 21l4-9 4 9zM352 21l5-12 5 12zM367 22l4-8 4 8zM470 21l5-11 5 11zM534 22l4-9 4 9z" />
      <path class="roof" d="M24.700 15l2.300-5 2.300 5-2.300-1.200zM170.500 15l2.500-6 2.500 6-2.500-1.200zM354.500 15l2.500-6 2.500 6-2.500-1.200zM472.700 15l2.300-5 2.300 5-2.300-1.200z" />
      <!-- houses -->
      <path class="wall" d="M62 13h24v11H62zM98 15h16v9H98zM206 13h20v11h-20zM236 15h16v9h-16zM300 12h16v12h-16zM316 15h20v9h-20zM400 13h26v11h-26zM440 15h16v9h-16zM500 14h20v10h-20zM304 6h8v7h-8z" />
      <path class="roof" d="M59 14l6-7h18l6 7zM95 16l11-7 11 7zM203 14l13-8 13 8zM233 16l5-6h12l5 6zM302 7l6-7 6 7zM314 16l4-5h16l5 5zM397 14l6-7h20l6 7zM437 16l11-7 11 7zM497 15l5-6h16l5 6z" />
      <path class="lit" d="M66 16.500h4v4h-4zM77 16.500h4v4h-4zM104 18h4v3.500h-4zM210 16.500h4v4h-4zM218 16.500h4v4h-4zM242 18h4v3.500h-4zM306 15h4v6h-4zM322 18h3.500v3.500H322zM329 18h3.500v3.500H329zM404 16.500h4v4h-4zM411 16.500h4v4h-4zM418 16.500h4v4h-4zM446 18h4v3.500h-4zM505 17h4v4h-4zM512 17h4v4h-4z" />
      <path class="ground" d="M0 23C60 20 130 24 210 22s130-1 190 0 100-1 160 1V25H0z" />
    </pattern>
  </defs>
  <rect width="100%" height="25" fill="url(#xmas-village)" />
</svg>

<style>
  svg { position: absolute; left: 0; pointer-events: none; }
  .drift { top: -9px; z-index: 12; }
  .snow { fill: light-dark(#fff, #eaf2f8); }
  .shade { fill: #a9c0d3; }
  .village { bottom: 0; }
  .hill { fill: #14243a; }
  .pine { fill: #1c4a3f; }
  .wall { fill: #24344c; }
  .roof { fill: #93a8bf; }
  .lit { fill: #ffc861; }
  .ground { fill: #c3d3e1; }
  @media (max-height: 699px) { .village { display: none; } }
</style>
