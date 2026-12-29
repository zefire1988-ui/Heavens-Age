# Art direction — the nine continent citadels

Each capital of Heavens Age is a working castle-town, built from original geometry in `src/world/citadelKit.ts`
and assembled per continent in `src/world/citadel.ts` (`buildCitadel`, `CITADEL_STYLES`, `CITADEL_DESIGNS`).
Every shape is generated in code: nothing is copied or traced from a game, and no new texture was downloaded.
The only maps used are the existing CC0 stone (`wall_*`), slate (`roof_*`), timber (`wood_*`), bark and rock
(`cliff_*`) maps in `public/world/` (see `CREDITS.md`).

## Research notes (real medieval buildings, links)

The pages below were read for shapes, proportions and colour families only. The designs are original.

| Continent | Real tradition | Reference pages | Shapes taken |
| --- | --- | --- | --- |
| 0 Vardfjell | Norse stone keep and timber great hall | [Bergenhus Fortress (Wikipedia)](https://en.wikipedia.org/wiki/Bergenhus_Fortress), [Borgund Stave Church (Wikipedia)](https://en.wikipedia.org/wiki/Borgund_Stave_Church), [Historic England: medieval castles glossary](https://www.historicengland.org.uk/listing/the-list/) | Square curtain wall, square machicolated towers, steep gable keep, tarred timber hall, dragon-head gable finials on the stave spire |
| 1 Sylvanor | Welsh hilltop castle of round towers | [Conwy Castle (Cadw)](https://cadw.gov.wales/visit/places-to-visit/conwy-castle), [Caerphilly Castle (Cadw)](https://cadw.gov.wales/visit/places-to-visit/caerphilly-castle), [Beaumaris Castle (Cadw)](https://cadw.gov.wales/visit/places-to-visit/beaumaris-castle), [World History Encyclopedia: Conwy Castle](https://www.worldhistory.org/Conwy_Castle/) | Concentric round curtain wall, drum towers with conical slate roofs, round donjon, twin-towered gatehouse, barbican turrets |
| 2 Mirefen | Harbour fortress with a chain gate and wharf houses | [Kyrenia Castle and the Chain Tower (Wikipedia)](https://en.wikipedia.org/wiki/Kyrenia_Castle), [Bryggen wharf (Wikipedia)](https://en.wikipedia.org/wiki/Bryggen), [Historic England: town walls](https://www.historicengland.org.uk/listing/the-list/) | Low square sea-gate towers, chain boom across the harbour mouth, gabled jettied wharf houses, a beacon tower on a mole |
| 3 Solmara | Desert kasbah of mud brick with domes and a wind tower | [Aït-Ben-Haddou (UNESCO)](https://whc.unesco.org/en/list/150/), [Badgir wind catcher (Wikipedia)](https://en.wikipedia.org/wiki/Badgir), [Agadez (UNESCO)](https://whc.unesco.org/en/list/1268/) | Tapered mud-brick towers with projecting beam ends, stepped plaster bands, flat roofs with battlements, domes, wind-catcher tower |
| 4 Frostspine | Ice-highland castle with blue-slate cones and a crystal crown | [Kemi SnowCastle (Wikipedia)](https://en.wikipedia.org/wiki/Kemi_SnowCastle), [Olavinlinna Castle (Wikipedia)](https://en.wikipedia.org/wiki/Olavinlinna), [Historic England: castle terms](https://www.historicengland.org.uk/listing/the-list/) | Pale frost-white stone with heavy buttresses, round towers carrying tall blue-slate cones, round ice keep crowned with crystal clusters |
| 5 Emberreach | Volcanic basalt fortress with iron bands and a lava causeway | [Qasr Azraq (Wikipedia)](https://en.wikipedia.org/wiki/Qasr_Azraq), [Castello Ursino (Wikipedia)](https://en.wikipedia.org/wiki/Castello_Ursino), [Dunluce Castle (Wikipedia)](https://en.wikipedia.org/wiki/Dunluce_Castle) | Dark basalt blocks, square towers with iron strap bands, stone bridge over a glowing trench, forge chimneys and fire bowls |
| 6 Stormreach | Cliff monastery with a great bell tower | [Mont-Saint-Michel (UNESCO)](https://whc.unesco.org/en/list/80/), [Haghpat Monastery (UNESCO)](https://whc.unesco.org/en/list/777/), [Rock of Cashel (Wikipedia)](https://en.wikipedia.org/wiki/Rock_of_Cashel), [Sacra di San Michele (Wikipedia)](https://en.wikipedia.org/wiki/Sacra_di_San_Michele) | Tall rock plinth, buttressed walls, monastery chapel with belfry, open bell tower with needle spire, lanterns along the causeway |
| 7 Sah'Rim / Qasr Aman | Desert palace with a great pishtaq, iwan, domes and minarets | [Ribat-i Sharaf (Wikipedia)](https://en.wikipedia.org/wiki/Ribat-i_Sharaf), [Aq Saray palace (Wikipedia)](https://en.wikipedia.org/wiki/Aq_Saray_Palace), [Timurid architecture (Wikipedia)](https://en.wikipedia.org/wiki/Timurid_architecture) | Tall open pointed-arch portal (pishtaq) with glazed tile bands, flanking minarets, domed palace block, courtyard walls and outer portal |
| 8 Aetheris | Arcane gate citadel of pointed Gothic arches and crystal spires | [Torres de Serranos (Wikipedia)](https://en.wikipedia.org/wiki/Torres_de_Serranos), [Porte Bergère (Wikipedia)](https://fr.wikipedia.org/wiki/Porte_Berg%C3%A8re), [Metz city walls (Wikipedia)](https://en.wikipedia.org/wiki/Metz_city_walls), [Gothic spire (Wikipedia)](https://en.wikipedia.org/wiki/Spire) — see also the paper *The geometry of Gothic spires* (Huylebrouck & Labbé, 2012) | Pointed-arch passage between twin tall towers, octagonal turrets with slender spires, crocketed pinnacles, crystal cluster skyline, floating rings |

## Design table

| # | Capital | Citadel name | Tradition / shape | Colour set | Far landmark |
| --- | --- | --- | --- | --- | --- |
| 0 | Hearthvale (Vardfjell) | **Hragnstad Hold** — The Dragon-Roofed Hold | Norse square keep + timber great hall; square curtain wall, square machicolated towers, square barbican gate | stone `#9a8c78`, slate `#2e4a6a`, tarred timber, gold `#ffc23a`, lantern `#ffd58a` | Dragon-roofed stave spire behind the keep |
| 1 | Elderwood (Sylvanor) | **Eldcrown** — The Green Crown | Welsh round-tower castle; round curtain wall, eight conical-roofed drum towers, round donjon, twin round gate towers | moss-grey stone `#8a8f7a`, forest slate `#2f6b3a`, gold leaf `#c8b060`, lantern `#ffe6a0` | A 45 m round crown tower flanked by two lesser towers |
| 2 | Mudgate (Mirefen) | **Chainharbour** — The Chain Gate | Harbour fortress; low sea-gate towers, a chain boom across the gate, jettied wharf houses, beacon on a mole | mire stone `#5a5f52`, dark slate `#3a4a34`, pale brass `#b8a868`, green glow `#9cff6a` | The Beacon Light tower on the harbour mole |
| 3 | Sunspire (Solmara) | **Kasbah of Sunspire** — The Sunbaked Kasbah | Mud-brick kasbah; tapered towers with beam ends, flat battlemented roofs, domes, wind-catcher tower | mud brick `#d2a35a`, ochre `#a8783e`, gold `#ffd75a`, turquoise tile `#2e8a9a` | The wind tower above the sun dome |
| 4 | Icehold (Frostspine) | **Frostcrown Keep** — The Frost Crown | Ice-highland castle; pale stone, round towers with tall blue-slate cones, crystal-crowned round keep | pale ice stone `#b8c8d8`, blue slate `#4a7aa8`, frost `#d8f0ff`, crystal `#a8e0ff` | The Frost Crown: a 45 m round tower crowned with ice crystals |
| 5 | Cinderhold (Emberreach) | **Basalt Gate** — The Cinder Spire | Volcanic basalt fortress; iron bands, basalt bridge over a lava trench, forge chimneys | basalt `#4a3f3c`, black rock `#2f2829`, iron `#1c1e24`, ember `#ff8a3a`, lava `#ff7a2a` | The Cinder Spire: a 40 m forge chimney with iron rings and fire bowls |
| 6 | Stormharbor (Stormreach) | **Cloister on the Crag** — The Lantern Bell Tower | Cliff monastery; tall rock plinth, buttressed chapel and belfry, open bell tower | storm stone `#6a7a74`, slate `#48545f`, storm blue `#1e3a5a`, salt light `#bfe8ff` | The Lantern Bell Tower: a 49 m open-belfry tower with a needle spire |
| 7 | Qasr Aman (Sah'Rim) | **Palace of Qasr Aman** — The Great Pishtaq | Desert palace; open pointed-arch great gate with glazed tile bands, minarets, domed palace block, outer portal and court | pale sand `#e8dcc4`, sandstone `#cdb894`, turquoise dome `#2e8a9a`, blue tile `#2a6a8a`, gold `#ffc23a` | The Great Pishtaq: a 22 m tile portal between twin 36 m minarets and a turquoise dome |
| 8 | Astral Gate (Aetheris) | **Astral Gate** — The Astral Needle | Arcane Gothic gate citadel; pointed-arch passage between twin spired towers, crystal pylons, floating rings | pale violet `#6a62a8`, deep violet `#413c70`, slate `#5a52b0`, crystal `#9fe8ff`, glow `#bca8ff` | The Astral Needle: a 48 m crystal spire between two slowly turning rings |

## Shared shapes (kit)

The kit in `src/world/citadelKit.ts` supplies the reusable pieces, each built from textured blocks (never a single plain box):

- **Curtain wall** `curtainRing`: stone plinth course, textured wall panels, flat wall-walk, merlons and crenels, arrow slits, wall lanterns.
- **Towers** `towerRound` / `towerSquare`: splayed base, string-course bands, quoins (square) or block rings (round), arrow slits, machicolation corbels under the parapet, then cone, spire, dome, pyramid, gable or battlemented roof.
- **Gatehouse** `gateBlock`: two towers, a battered gate block with a real stepped arch infill and a voussoir ring (round, pointed or horseshoe), a raised portcullis with teeth, machicolation corbels, merlons, banner poles, lanterns and braziers.
- **Barbican / outer works** `outerGate`, `chainSpan`, `floatRing`: a lower outer gate with its own arch ring and battlements, wings, a harbour chain between two piers, and the floating crystal rings.
- **Keep / donjon** `keepTower`: square, round or tapered, with arched door, lancet windows, lanterns and the continent roof.
- **Chapel** `chapel`: buttresses, steep roof, stepped gable or open belfry tower, lancet and rose windows, arched door.
- **Houses** `timberHouse`, `kasbahHouse`: jettied storeys on corbel beams, timber frame, lit windows, gable roof with overhang, chimney stack, hoist beam or roof beams.
- **Town pieces** `marketStall`, `townWell`, `waystone`, `windTower`, `minaret`, `pishtaq` (open or blind), `crystalCluster`, `gableRoof`, `steppedGable`, `merlonRun`, `ringMerlons`, `squareMerlons`, `dome`.

## Town look: no town trees, 4K maps

- **No trees inside any citadel.** All nine citadels share the town code, so the festival tree and every other town tree or planter are gone. The winter and new-year centrepiece is a stepped stone plinth with a glowing ice-crystal cluster and a gold star lantern. Wilderness trees stay outside the walls, and the tree scatter keeps a clear radius around each citadel (the full capital plateau radius for capitals, 90 m for small towns); rocks and grass still use the old 90 m rule.
- **4K town maps.** `src/core/townTex4k.ts` loads seven original procedural PBR sets (stone, paving, roof, wood, plaster, metal, cloth) on demand when the player comes near a capital. High and ultra use 4096 px maps; low and medium (phones) use 1024 px maps (cloth light set 512 px). The maps are shared per kind (21 textures, no per-material clones) and the old 512 world maps never overwrite them. Textures use WebP and a mobile-safe byte budget (about 7.0 MB for the full 4K set on disk, 0.86 MB for the 1K set).
- **Metre-true UVs.** At merge time `mergeCitadel` box-projects the UVs of every town-textured piece in citadel space at a fixed tile size per kind, so long curtain walls, avenues and roofs get a uniform texel density and never stretch a 0..1 box face. Plaster walls, dressed stone, slate, timber, paving, iron, gold trim and the woven banner cloth carry the new maps; the nine central monuments use them too.
- **Town light.** Inside the capital court the sun and ambient light rise slightly, fog pulls back and the environment reflection lifts (smooth 0..1 blend), and the sky shader dithers to remove banding.

## Performance

`mergeCitadel(root, spin)` bakes every static textured piece into a handful of per-material buckets (`mergeGeometries`,
non-indexed, transformed to the citadel root). Sprites, decor groups (NPCs, owner banner, holiday decorations) and
spinning objects stay separate. Lantern and brazier frames and their low-poly cores (`lampCore`, 8×6 sphere) are
folded into the shared buckets and their glow sprites are dropped; the lamp positions stay as `userData.lanternMerged`
groups for the night-glow pass. Before/after draw calls and triangle counts are in the hand-off report.
