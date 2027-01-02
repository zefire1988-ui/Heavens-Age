# Heavens Age — Asset Credits and Licences

ALL hero character art (armour, weapons, shield, cape, hair, face, eyes, skin, gem and cloth maps) is original and made in code for Heavens Age. Only the CC0 ambientCG and Poly Haven texture files listed below are third-party. No hero, name, logo, emblem or armour design is copied from any other game.

All third-party files used by the hero overhaul are CC0 (public domain dedication) and are stored locally in `public/hero/`.
Nothing is hotlinked at runtime. Textures were downscaled and converted to WebP to keep the download small.

## ambientCG (CC0 1.0 Universal)
Source: https://ambientcg.com — Licence: https://docs.ambientcg.com/license

| File in `public/hero/` | Asset | Used for | Processing |
| --- | --- | --- | --- |
| `leather_n.webp`, `leather_r.webp` | Leather037 (1K JPG) | Leather belt, straps, gloves: normal + roughness | 512×512, WebP |
| `fabric_n.webp`, `fabric_r.webp`, `fabric_c.webp`, `fabric_ao.webp` | Fabric030 (1K JPG) | Cloth and cape weave: normal, roughness, colour, ambient occlusion | 512×512 (AO 256×256), WebP |
| `metal_n.webp`, `metal_r.webp`, `metal_c.webp` (colour unused) | MetalPlates006 (1K JPG) | Forged gold, bronze and dark plate: worn plate normal + roughness | 512×512, WebP |

## Poly Haven (CC0 1.0 Universal)
Source: https://polyhaven.com/a/dikhololo_night — Licence: https://polyhaven.com/license

| File in `public/hero/` | Asset | Used for | Processing |
| --- | --- | --- | --- |
| `env_night.jpg` | Dikhololo Night HDRI (tonemapped JPG) | Night-sky environment reflections for the title showcase and the hero sheet stage | Resized 8192×4096 → 1024×512 JPEG (about 91 kB) |

## World assets (all CC0, stored in `public/world/`, total 1,036,232 bytes)
Nothing is hotlinked at runtime. Every map was downscaled to 512×512 WebP. Detail (`_d`) maps are luminance only (greyscale, mean normalised) so the game's biome and material colours tint them; `_n` maps are OpenGL tangent-space normal maps.

### ambientCG (CC0 1.0 Universal) — source https://ambientcg.com, licence https://docs.ambientcg.com/license
| Files in `public/world/` | Asset | Used for |
| --- | --- | --- |
| `terrain_grass_d.webp`, `terrain_grass_n.webp` | Grass004 (1K JPG) | Grass ground detail and normal, blended by terrain splat |
| `terrain_soil_d.webp`, `terrain_soil_n.webp` | Ground037 (1K JPG) | Soil ground detail and normal |
| `terrain_rock_d.webp`, `terrain_rock_n.webp` | Rock030 (1K JPG) | Rock ground detail and normal on steep or high terrain |
| `terrain_sand_d.webp`, `terrain_sand_n.webp` | Ground054 (1K JPG) | Sand ground detail and normal (desert and coast continents) |
| `terrain_snow_d.webp`, `terrain_snow_n.webp` | Snow006 (1K JPG) | Snow ground detail and normal (cold continents and high peaks) |
| `terrain_ice_d.webp`, `terrain_ice_n.webp` | Ice003 (1K JPG) | Ice detail set, stored for ice zones (terrain uses the snow set at runtime) |
| `cliff_d.webp`, `cliff_n.webp` | Rock023 (1K JPG) | Fractured boulders, citadel stone, town plinths |
| `bark_d.webp`, `bark_n.webp` | Bark001 (1K JPG) | Tree trunks |

### Poly Haven (CC0 1.0 Universal) — source https://polyhaven.com/textures, licence https://polyhaven.com/license
| Files in `public/world/` | Asset | Used for |
| --- | --- | --- |
| `wall_d.webp`, `wall_n.webp` | medieval_blocks_05 (1K) — https://polyhaven.com/a/medieval_blocks_05 | Town house and citadel walls: mortar lines, weathered blocks |
| `roof_d.webp`, `roof_n.webp` | roof_slates_02 (1K) — https://polyhaven.com/a/roof_slates_02 | Slate roofs on houses, citadel towers and caps |
| `wood_d.webp`, `wood_n.webp` | weathered_planks (1K) — https://polyhaven.com/a/weathered_planks | Timber beams, crates, barrels, fences |

### Generated in code for the world (no download)
- Terrain splat weights per vertex: `src/world/terrain.worker.ts`.
- Water ripple normal map, needle and leaf-card textures: `src/world/world.ts`.
- Fractured rock, layered conifer (wilderness trees only), leaf-card crown and snow cap geometry: `src/world/world.ts`.
- Merged crate, barrel and fence geometry: `src/world/props.ts`.
- Nine continent citadels (towers, curtain walls, gatehouses with portcullis, keeps, chapels, timber and kasbah houses, stalls, wells, waystones, minarets, pishtaqs, crystal clusters) and their static merge pass: `src/world/citadelKit.ts`, `src/world/citadel.ts`, art notes in `ART_DIRECTION.md`.
- Town texture set (original, generated in code, no download): seven tiling PBR map sets (stone, paving, roof, wood, plaster, metal, cloth; detail, normal and roughness) in `public/town4k/4k/` (4096 px) and `public/town4k/1k/` (1024 px, cloth light set 512 px). Generator `scripts/build-town4k.ts` (`npm run town4k:build`) writes the tiles and encodes WebP with ffmpeg; runtime loader and material hookup `src/core/townTex4k.ts`. Maps are shared per kind, loaded only near a capital, and the 1K set is used on low and medium (phone) tiers.
- Wild biome and sub-biome 4K look sets (original, generated in code, no download and no binary assets): nine continent sets and 45 sub-biome sets, each an albedo+roughness map and a normal map built lazily in a Web Worker and cached per quality tier. Generator `src/core/biomeTexGen.ts`, cache and materials `src/core/biomeTex4k.ts`, worker `src/core/biomeTex.worker.ts`, look data `shared/biomeLook.ts`. Art notes in `ART_DIRECTION.md`.
- Low-poly lantern and brazier cores (`lampCore`, an 8×6 sphere) folded into the merged citadel buckets: `src/world/buildings.ts`.
- Texture loading after boot and surface hookup: `src/core/worldTex.ts`.

## Generated in code (original work, no download)
- Sculpted head, face features, eyes, iris texture, hair strand and hair tile textures, skin pore normal and colour maps, eyebrows, lips, hands and fingers, armour plates, rivets, greatsword, shield, cape cloth wave: `src/entities/rig.ts`, `src/core/heroTex.ts`, `src/core/materials.ts`.
- No third-party character model was used. No clean CC0 or CC-BY AAA-realistic rigged human model with a direct, no-login download was found (Quaternius packs are not direct downloads and have conflicting licence text; Mixamo and Ready Player Me licence terms do not fit redistribution in a public game repo). The hero is therefore built procedurally at higher fidelity.
