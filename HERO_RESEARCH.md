# Hero research: a cinematic high-fantasy hero in a browser engine

Short research notes for the Heavens Age hero pass. Sources are listed at the end. Costs are planning estimates for one visible hero in a Three.js r188 (WebGL2) scene, not benchmarks. A 60 fps frame is 16.7 ms, shared with the world, UI, shadows and post effects. On phones the pixel count and overdraw cost more than triangles.

## 1. What the reference style is (general terms only)

Order & Chaos Online is described as a colourful, stylized heroic-fantasy MMO with many races, classes and hero looks (Gameloft; Jeuxvideo review). The wider mobile-MMO genre uses a common visual language: heavy ornate plate with gold trim, enlarged shoulders, capes, glowing gems and magic accents, heroic (about 7.5-8 head) proportions and a silhouette that reads at thumbnail size. These are genre conventions, not one game's property. A readable silhouette separates head, shoulders, torso, hands, weapon and cape, keeps clear gaps between limbs and gear, and avoids a tangle of same-sized spikes.

**Originality line:** the hero copies no Order & Chaos hero, name, logo, emblem, armour plate layout, colour layout or weapon shape: Heavens Age uses its own northern "Sunward Vow" heraldry (a diamond-and-rays motif and a crossing star), a tall narrow-shouldered silhouette with a high gorget crest and a long split cloak, a red gem set in the chest keel, brow and shield boss, and a single-edged rune greatsword with a ring crossguard; all hero art is made in code for Heavens Age.

## 2. Techniques, cost and phone limits

| Technique | What to do | Cost (one hero) | Phone (WebGL2, 60 fps) |
| --- | --- | --- | --- |
| Layered hard-surface armour | Overlapping plates for pauldrons, fauld, tassets, greaves; bevelled edges on silhouette pieces only. Blender's bevel docs: bevel segments cost geometry, keep them where light catches them. | 5-25k tris; 1-4 draws if merged by material. | Fine at hero distance; drop small bevel loops and hidden faces first. |
| Baked AO / contact shadow | Vertex-colour AO in creases (GPU Gems 17); one soft blob shadow quad under the feet when real shadows are off. | 0 tris for baked data; 1 blended quad; minimal shader cost. | Cheap and good. Keep the blob small, do not stack many translucent quads (Arm: overdraw is costly). |
| PBR metal and rough cloth | `MeshStandardMaterial` metallic/roughness with normal + roughness maps; `MeshPhysicalMaterial` only for hero-critical cloth sheen/clearcoat (docs warn it costs more per pixel). | 1 draw per material group; maps are shared. | Standard PBR with shared maps is fine; keep physical extras few. |
| Cloth with folds | Authored fold shape plus cheap CPU vertex wave (no real cloth solver); double-sided; sheen. | 0.5-1.5k tris for a cape; 1-2 draws; a few hundred vertices updated per frame. | OK for the player; do not simulate many characters. |
| Hair: cards + shell | Alpha-tested strand cards for locks, an opaque strand-textured cap, and one alpha shell for volume. Real strands (three.js hair example) cost tens of thousands of segments. | Cards 1-3k tris, 2-3 draws; main cost is alpha-test overdraw. | Cards are the mobile choice; keep layers few and test alpha-test, not blending. |
| Eye shader + blink | Layered eye: sclera, iris shader (fibres, limbal ring, live pupil), cornea dome with clearcoat/highlight, upper/lower lid meshes moved for the blink. | About 0.5-1k tris; 2-4 draws. | Lid-mesh blink and a highlight are cheap; skip per-eye refraction. |
| Skin, warm subsurface look | Single-pass wrap/emissive warm tint + soft sheen (GPU Gems 16); no screen-space blur. | No extra tris; one draw. | Use only the cheap approximation. |
| Three-point lighting, rim follows camera | Warm key (sun), cool fill/hemisphere, and a directional rim placed behind the hero along the camera-to-hero axis. | No geometry; a few real-time lights per scene. | A small light count is fine; do not add shadow-casting lights. |
| Tone mapping + grade | ACES filmic in the renderer (AgX also exists in three.js); one output transform; optional grade pass. | Free in the renderer; grade is one full-screen pass. | Low cost; prefer a compact grade over many passes. |
| Armour reflections | Shared PMREM environment map for metals; SSR or cube cameras add extra passes. | Shared env texture, sampling cost per pixel. | Shared PMREM only; no SSR or per-hero cube capture. |
| Gold filigree trim | Trim sheet / generated map and geometry trim bands with rivets instead of per-detail decal materials (`DecalGeometry` adds draws and distorts on corners). | No extra draws when merged into the plate material. | Trim sheets and merged trim are efficient. |
| Selective bloom for gems/magic | `UnrealBloomPass` with high threshold so only HDR emissive gems/runes cross it (three.js selective bloom uses layers). | Several screen-space passes at reduced resolution. | Medium-high cost; low preset uses no post, only small additive glow sprites. |
| LOD + budgets | High hero under 60k tris; a lower-detail copy for remote players and distance; merge parts per material (InstancedMesh only for repeated identical geometry). | Planning targets: PC hero 40-100k, mobile LOD0 15-35k, distant 1-5k, 5-12 draws after batching. | Whole-scene draw calls matter (Arm: a few hundred per frame is already a lot for a phone). |

## 3. What Heavens Age does with this

- Armour is built in code as layered parts (pauldron dome + 3 lames + crest, rerebrace, couter, vambrace, gauntlet fingers, keeled cuirass, fauld lames, tassets, cuisses, poleyn, greaves, sabatons), bevelled via rounded boxes, with gold trim bands and rivets.
- All plate metals share one vertex-coloured PBR material, so gold, bronze and dark steel merge into one draw per body part. Cloth, cape, leather, fur, skin, lips, brows, hair cap, hair shell and hair cards keep their own materials.
- Detail presets: `high` (PC), `medium`, `low` (phone, and the distant copy for remote heroes, party allies and the arena bot). Triangle and draw counts are in the final report and enforced by `tests/hero.test.ts`.
- Contact shadow: one soft blob quad under the feet. Rim light: a directional light updated every frame from the camera-to-hero direction. Warm key: the world sun (0xfff1d0) and the showcase key. Reflections: the world's PMREM environment map. Bloom: the existing post chain, with the gem emissive above the bloom threshold and small additive glow sprites on all presets.
- Showcase mode: `?showcase=1` opens a turntable stage with turn, front, back and face views and live stats.
- Measured on the final build (mercenary tier 1, `rig.stats`): high 57,134 tris / 45 draws / 3 glow sprites, medium 40,172 tris / 45 draws, low 24,470 tris / 39 draws / 2 sprites. Every job line stays under 60k on high (archer 50,010, magician 50,354, summoner 50,354, priest 56,094); every low copy is 22.7-24.5k tris. The previous pass was 87,828 tris in 70 meshes.
- Showcase stage (`?showcase=1`) totals, including pedestal, backdrop and bloom passes: 77 draw calls / 59,786 tris on high, 52 calls / 27,066 tris on low (no post chain).
- Added download: +7.4 kB gzip for the whole build (1,444,987 -> 1,452,353 bytes gzip; the lazy showcase chunk is 4.1 kB gzip). Hero textures are generated at runtime; the one image the showcase loads (`public/hero/env_night.jpg`, 91 KB, CC0) was already shipped before this pass.
- Frame rates measured in the cloud browser are software WebGL (SwiftShader) numbers, not a phone or GPU result: 6-8 fps at 390x844 low, 2-3 fps at 1440x900 high on that renderer.
- Proof screenshots (not committed, kept in the working copy): `qa3-show-{low,high}-{turn,face,front,back}.png` on 390x844 and 1440x900, and `qa3-game-{low,high}-{town,combat}.png`.

## 4. Sources

- Three.js docs: MeshStandardMaterial, MeshPhysicalMaterial, InstancedMesh, DecalGeometry, UnrealBloomPass — https://threejs.org/docs/pages/MeshStandardMaterial.html , https://threejs.org/docs/pages/MeshPhysicalMaterial.html , https://threejs.org/docs/pages/UnrealBloomPass.html
- Three.js tone mapping example and selective bloom example — https://github.com/mrdoob/three.js/blob/dev/examples/webgl_tonemapping.html , https://github.com/mrdoob/three.js/blob/dev/examples/webgl_postprocessing_unreal_bloom_selective.html
- GPU Gems: ch. 16 Real-Time Approximations to Subsurface Scattering, ch. 17 Ambient Occlusion, ch. 19 Image-Based Lighting — https://developer.nvidia.com/gpugems/gpugems/part-iii-materials
- Arm mobile graphics guidance and Arm Mali GPU Best Practices (draw calls, overdraw) — https://documentation-service.arm.com/static/65952df1159ca73387227425 and https://armkeil.blob.core.windows.net/developer/Arm%20Developer%20Community/PDF/Arm%20Mali%20GPU%20Best%20Practices.pdf
- Blender manual: Bevel, Cloth — https://docs.blender.org/manual/en/latest/modeling/meshes/editing/edge/bevel.html , https://docs.blender.org/manual/en/latest/physics/cloth/introduction.html
- Epic Games: Subsurface Profile shading model, Skeletal Mesh LODs — https://dev.epicgames.com/documentation/unreal-engine/subsurface-profile-shading-model-in-unreal-engine , https://dev.epicgames.com/documentation/unreal-engine/skeletal-mesh-lods-in-unreal-engine
- Order & Chaos Online general style: Gameloft — https://www.gameloft.com/blog/players/join-thousands-of-players-in-a-war-of-order-chaos ; Jeuxvideo test — https://www.jeuxvideo.com/articles/0001/00016010-order-chaos-online-test.htm ; PocketGamer interview — https://www.pocketgamer.biz/feeding-the-fantasy-the-making-of-order-and-chaos-online
