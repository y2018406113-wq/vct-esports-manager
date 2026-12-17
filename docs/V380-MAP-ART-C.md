# V3.8 · Group C miniature stage art

Group C is a client render layer over the existing Corrode, Summit, Fracture and Pearl tactical maps. The 2D grids, map IDs, site polygons, nav graph, collision, simulation and truesight inputs are unchanged. Architectural lots are keyed to the local read-only collision rectangles, and the map's own walkability mask clips floor textures, site decals and incidental lettering. The sampled elevation is also fed to tokens and FX by the shared renderer. It does not change the depth or range of a shot.

| Map | Original miniature focal points | Intentional approximation |
|---|---|---|
| Corrode | Weathered limestone fort, slate turrets, rust gantry crane, evaporating salt trays, casting sheds and ground rail marks | Crane is just off the local A Crane approach in a safe non-walkable lot. Salt pans and fort silhouettes are editorial landmarks, not exact Riot meshes. |
| Summit | Swept jade glazed eaves, vermilion columns, garden ponds, wind-shaped pines and terraced cloud spires | Hill skirts and roof heights only. Original minimap solids are immutable; the native game's droppable-wall interaction is not simulated by this art. |
| Fracture | Separate green laboratory wing and dry copper-rock wing, broken radar dish, split reactor rim, open shaded chasm | Research equipment is rebuilt as an original silhouette; no zipline or crossing added to the original rules. |
| Pearl | Calçada ribbon paving, cream façades with blue ceramic courses, café awning, B-side museum relief, a partial geodome rim beneath the walk surface | Museum, cafés and glass-like roof accents reference underwater Lisbon, not surveyed building heights or imported textures. |

Primary design references (visual inspiration; not runtime dependencies or packaged assets):

- [Riot Games, VALORANT maps](https://playvalorant.com/en-us/maps/) (the official Corrode, Summit, Fracture and Pearl themes).
- [Riot Games, patch 11.00](https://playvalorant.com/en-us/news/game-updates/valorant-patch-notes-11-00/) (Corrode, layered salt-crystallized fortifications).
- [Riot Games, patch 13.00](https://playvalorant.com/en-gb/news/game-updates/valorant-patch-notes-13-00/) (Summit, training halls and mountain gardens).

Geometry is batched once per original collision lot. Textures and all architectural contours are procedural; no art is copied from the reference pages. Under-floor scenery never enters a playable height and Fracture's chasm omits a platform cap. Only bulky authored buildings receive a small in-bounds camera cutaway proxy.

## Regression

- `vitest run src/components/canvas/holo/mapArtGroupC.test.ts`: test all authored primitive envelopes against original rectangular display solids; verify vision mask and map inputs are unmodified; verify the exterior is below legal walk height.
- The shared sampled raycast audit additionally tests actual Three.js triangles (not primitive assumptions) at multiple heights, following all 251 original nav links and valid grid-neighbor rays. This pass checked 125,682 rays, with no intersections and 8/8 site decals on playable ground; height interpolation error at sampled route nodes was at most 0.0505 map units.
- Browser polish should be judged from native screenshot pixels of a real match, not a mocked static board. Compare the elevation attachment, A/B readability, render-only mode switch and contrast to the accepted Ascent sample; the reference art is not intended as a 1:1 replica.
