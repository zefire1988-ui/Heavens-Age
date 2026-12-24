# Heavens Age — Asset Credits and Licences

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

## Generated in code (original work, no download)
- Sculpted head, face features, eyes, iris texture, hair strand and hair tile textures, skin pore normal and colour maps, eyebrows, lips, hands and fingers, armour plates, rivets, greatsword, shield, cape cloth wave: `src/entities/rig.ts`, `src/core/heroTex.ts`, `src/core/materials.ts`.
- No third-party character model was used. No clean CC0 or CC-BY AAA-realistic rigged human model with a direct, no-login download was found (Quaternius packs are not direct downloads and have conflicting licence text; Mixamo and Ready Player Me licence terms do not fit redistribution in a public game repo). The hero is therefore built procedurally at higher fidelity.
