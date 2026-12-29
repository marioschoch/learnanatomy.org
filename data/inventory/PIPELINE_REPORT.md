skeletal delivered: 2026-10-29T01:20:35Z (public/models: manifest + skeletal.glb, assets:validate passed)
full delivered: 2026-10-29T05:53:10Z (8 systems published, insertions held pending side review; assets:build + assets:validate passed)

# Pipeline report

_Generated 2026-12-29T21:11:25.410Z by `pipeline/manifest.mjs`. Systems in this build: skeletal, insertions, joints, visceral, cardiovascular, lymphoid, nervous, muscular, regions._

Source: `Startup.blend`, Blender 4.5.0, export 2026-10-30T05:09:51Z. Export settings: {"subsurfCap":1,"curveResolutionCap":6,"bevelResolutionCap":2,"tissue":{"tendon":{"materials":["Tendon"],"systems":["muscular"]},"cartilage":{"materials":["Cartilage"],"systems":["skeletal"]},"occlusion":{"systems":["muscular","skeletal"],"voxel":0.002,"distance":{"muscular":0.015,"skeletal":0.02},"rays":16,"span":[0.1,0.75]},"fibres":{"systems":["muscular"],"plain":"orbicularis|diaphragm|gloss|sphincter|constrictor|levator ani|pubo|coccyg|bucinator|intercostal|transversus thoracis|multifidus|rotatores|interspinales|intertransversarii|levatores|arytenoid|cricothyroid|tarsus|trochlea|fascia\\b|septum|aponeurosis|sheath|retinaculum|ligament|linea alba|bursa|bursae|tendinous ring|tendinous arch|iliopectineal arch|iliotibial tract"}}}. Body height (all systems) 1.7437 m; normalization offset (Y-up) [0,-0.000382,-0.001348].

## Stats

| system | structures | groups | landmarks | triangles (inventory, original settings) | triangles exported | triangles published | reduction | bytes per file | languages | with definition | NC |
|---|---|---|---|---|---|---|---|---|---|---|---|
| skeletal | 279 | 63 | 882 | 702,465 | 702,359 | 449,018 | 36.1 % | skeletal.glb: 2.29 MiB | la, en, fr, es, pt | 90.7 % | 0 |
| insertions | 705 | 0 | 0 | 931,484 | 916,812 | 289,986 | 68.4 % | insertions.glb: 1.98 MiB | la, en, fr, es, pt | 95.2 % | 0 |
| joints | 419 | 113 | 0 | 358,326 | 362,273 | 268,411 | 25.9 % | joints.glb: 1.71 MiB | la, en, fr, es, pt | 76.1 % | 0 |
| visceral | 136 | 37 | 133 | 715,043 | 466,445 | 345,773 | 25.9 % | visceral.glb: 1.49 MiB | la, en, fr, es, pt | 95.6 % | 4 |
| cardiovascular | 681 | 30 | 0 | 3,843,768 | 1,353,048 | 819,844 | 39.4 % | cardiovascular.glb: 3.85 MiB | la, en, fr, es, pt | 69.8 % | 4 |
| lymphoid | 170 | 45 | 11 | 128,353 | 140,790 | 113,440 | 19.4 % | lymphoid.glb: 623.6 KiB | la, en, fr, es, pt | 67.1 % | 0 |
| nervous | 666 | 92 | 36 | 2,408,368 | 1,726,808 | 946,393 | 45.2 % | nervous.glb: 4.43 MiB | la, en, fr, es, pt | 85.0 % | 4 |
| muscular | 705 | 105 | 0 | 2,324,365 | 2,343,695 | 2,098,669 | 10.5 % | muscular.glb: 10.64 MiB | la, en, fr, es, pt | 81.3 % | 0 |
| regions | 256 | 34 | 9 | 136,121 | 132,660 | 124,302 | 6.3 % | regions.glb: 895.8 KiB | la, en, fr, es, pt | 57.0 % | 0 |
| **total** | 4017 | 519 | 1071 | 11,548,293 | 8,144,890 | 5,455,836 | 33.0 % | 27.87 MiB | la, en, fr, es, pt | 80.8 % | 12 |

Largest file: muscular.glb (10.64 MiB). The startup download is checked by the validator (section "Validation" below).

Timings (s): manifest 10.3, process skeletal 3.9, process insertions 4.5, process joints 2.1, process visceral 2.3, process cardiovascular 5.9, process lymphoid 0.8, process nervous 7.0, process muscular 12.8, process regions 0.8.

## Simplification

meshoptimizer `simplify` with `ErrorAbsolute` + `LockBorder` (no pruning), error 0.05 mm (curves × 0.5), structures under 64 triangles untouched; a result is rejected when its bounding box moves by more than 2 × error. Quantization (scene volume per file): skeletal 16-bit, insertions 16-bit, joints 16-bit, visceral 16-bit, cardiovascular 16-bit, lymphoid 16-bit, nervous 16-bit, muscular 16-bit, regions 16-bit positions; normals octahedral 8-bit (meshopt level `high`).

| system | simplified primitives | skipped (reason) |
|---|---|---|
| skeletal | 277 | none: 2 |
| insertions | 702 | bbox: 3 |
| joints | 252 | none: 48, small: 116, bbox: 3 |
| visceral | 132 | none: 4 |
| cardiovascular | 662 | none: 18, bbox: 1 |
| lymphoid | 168 | none: 2 |
| nervous | 599 | none: 64, bbox: 1, small: 2 |
| muscular | 665 | none: 31, bbox: 6, small: 3 |
| regions | 172 | small: 34, none: 50 |

## TA2 mapping

| system | type | unique match | ambiguous | no match | Latin filled from TA2 |
|---|---|---|---|---|---|
| skeletal | structure | 279 | 0 | 0 | 0 |
| skeletal | group | 63 | 0 | 0 | 0 |
| skeletal | landmark | 882 | 0 | 0 | 4 |
| insertions | structure | 705 | 0 | 0 | 0 |
| joints | structure | 417 | 0 | 2 | 0 |
| joints | group | 113 | 0 | 0 | 0 |
| visceral | structure | 136 | 0 | 0 | 0 |
| visceral | group | 37 | 0 | 0 | 0 |
| visceral | landmark | 133 | 0 | 0 | 0 |
| cardiovascular | structure | 650 | 0 | 31 | 0 |
| cardiovascular | group | 30 | 0 | 0 | 0 |
| lymphoid | structure | 167 | 0 | 3 | 0 |
| lymphoid | group | 44 | 0 | 1 | 0 |
| lymphoid | landmark | 11 | 0 | 0 | 0 |
| nervous | structure | 599 | 0 | 67 | 2 |
| nervous | group | 91 | 0 | 1 | 0 |
| nervous | landmark | 36 | 0 | 0 | 0 |
| muscular | structure | 681 | 0 | 24 | 6 |
| muscular | group | 105 | 0 | 0 | 0 |
| regions | structure | 256 | 0 | 0 | 0 |
| regions | group | 34 | 0 | 0 | 0 |
| regions | landmark | 9 | 0 | 0 | 0 |

## Sides

Applied side swaps (approved in `pipeline/config/overrides.json`):

- `Eyelashes.l` → right (`eyelashes-r`)
- `Eyelashes.r` → left (`eyelashes-l`)
- `Lateral temporomandibular ligament.l` → right (`lateral-temporomandibular-ligament-r`)
- `Lateral temporomandibular ligament.r` → left (`lateral-temporomandibular-ligament-l`)
- `Pectineus muscle.el` → right (`pectineus-muscle-insertion-r`)
- `Piriformis muscle.el` → right (`piriformis-muscle-insertion-r`)
- `Piriformis muscle.ol` → right (`piriformis-muscle-origin-r`)
- `Piriformis muscle.or` → left (`piriformis-muscle-origin-l`)
- `Plantar interossei muscles.e1l` → right (`plantar-interossei-muscles-insertion-1-r`)
- `Plantar interossei muscles.e2l` → right (`plantar-interossei-muscles-insertion-2-r`)
- `Plantar interossei muscles.el` → right (`plantar-interossei-muscles-insertion-r`)
- `Plantar interossei muscles.o1l` → right (`plantar-interossei-muscles-origin-1-r`)
- `Plantar interossei muscles.o2l` → right (`plantar-interossei-muscles-origin-2-r`)
- `Plantar interossei muscles.ol` → right (`plantar-interossei-muscles-origin-r`)
- `Procerus muscle.ol` → right (`procerus-muscle-origin-r`)
- `Procerus muscle.or` → left (`procerus-muscle-origin-l`)
- `Pronator quadratus.el` → right (`pronator-quadratus-insertion-r`)
- `Pronator quadratus.ol` → right (`pronator-quadratus-origin-r`)
- `Rectus anterior capitis muscle.el` → right (`rectus-anterior-capitis-muscle-insertion-r`)
- `Rectus anterior capitis muscle.er` → left (`rectus-anterior-capitis-muscle-insertion-l`)
- `Rectus anterior capitis muscle.ol` → right (`rectus-anterior-capitis-muscle-origin-r`)
- `Rectus anterior capitis muscle.or` → left (`rectus-anterior-capitis-muscle-origin-l`)
- `Rectus lateralis capitis muscle.ol` → right (`rectus-lateralis-capitis-muscle-origin-r`)
- `Rectus lateralis capitis muscle.or` → left (`rectus-lateralis-capitis-muscle-origin-l`)
- `Rectus posterior major capitis muscle.el` → right (`rectus-posterior-major-capitis-muscle-insertion-r`)
- `Rectus posterior major capitis muscle.er` → left (`rectus-posterior-major-capitis-muscle-insertion-l`)
- `Rectus posterior major capitis muscle.ol` → right (`rectus-posterior-major-capitis-muscle-origin-r`)
- `Rectus posterior major capitis muscle.or` → left (`rectus-posterior-major-capitis-muscle-origin-l`)
- `Rectus posterior minor capitis muscle.ol` → right (`rectus-posterior-minor-capitis-muscle-origin-r`)
- `Rectus posterior minor capitis muscle.or` → left (`rectus-posterior-minor-capitis-muscle-origin-l`)
- `Scalenus anterior muscle.e1l` → right (`scalenus-anterior-muscle-insertion-1-r`)
- `Scalenus anterior muscle.e1r` → left (`scalenus-anterior-muscle-insertion-1-l`)
- `Scalenus anterior muscle.e2l` → right (`scalenus-anterior-muscle-insertion-2-r`)
- `Scalenus anterior muscle.e2r` → left (`scalenus-anterior-muscle-insertion-2-l`)
- `Scalenus anterior muscle.el` → right (`scalenus-anterior-muscle-insertion-r`)
- `Scalenus anterior muscle.er` → left (`scalenus-anterior-muscle-insertion-l`)
- `Scalenus medius muscle.e1l` → right (`scalenus-medius-muscle-insertion-1-r`)
- `Scalenus medius muscle.e1r` → left (`scalenus-medius-muscle-insertion-1-l`)
- `Scalenus medius muscle.el` → right (`scalenus-medius-muscle-insertion-r`)
- `Scalenus medius muscle.er` → left (`scalenus-medius-muscle-insertion-l`)
- `Scalenus posterior muscle.el` → right (`scalenus-posterior-muscle-insertion-r`)
- `Scalenus posterior muscle.er` → left (`scalenus-posterior-muscle-insertion-l`)
- `Serratus anterior muscle.e1l` → right (`serratus-anterior-muscle-insertion-1-r`)
- `Serratus anterior muscle.e2l` → right (`serratus-anterior-muscle-insertion-2-r`)
- `Serratus anterior muscle.e2r` → left (`serratus-anterior-muscle-insertion-2-l`)
- `Serratus anterior muscle.e8l` → right (`serratus-anterior-muscle-insertion-8-r`)
- `Serratus posterior inferior muscle.e1l` → right (`serratus-posterior-inferior-muscle-insertion-1-r`)
- `Serratus posterior inferior muscle.e2l` → right (`serratus-posterior-inferior-muscle-insertion-2-r`)
- `Serratus posterior inferior muscle.e3l` → right (`serratus-posterior-inferior-muscle-insertion-3-r`)
- `Serratus posterior inferior muscle.el` → right (`serratus-posterior-inferior-muscle-insertion-r`)
- `Serratus posterior superior muscle.e1l` → right (`serratus-posterior-superior-muscle-insertion-1-r`)
- `Serratus posterior superior muscle.e2l` → right (`serratus-posterior-superior-muscle-insertion-2-r`)
- `Serratus posterior superior muscle.e3l` → right (`serratus-posterior-superior-muscle-insertion-3-r`)
- `Serratus posterior superior muscle.el` → right (`serratus-posterior-superior-muscle-insertion-r`)
- `Short head of biceps brachii.ol` → right (`short-head-of-biceps-brachii-origin-r`)
- `Short head of biceps femoris.el` → right (`short-head-of-biceps-femoris-insertion-r`)

## Name fixes

- applied: First metacarpal bone (la) "Os primum metarcapi" → "Os primum metacarpi"
- applied: Lamina of thyroid cartilage (la) "Lamina cartilaginis thryeoideae" → "Lamina cartilaginis thyreoideae"
- applied: Articular capsules of metacarpophalangeal joints (la) "Capsulae articulariae articulationes metacarpophalnageae" → "Capsulae articulariae articulationes metacarpophalangeae"

Suffix sides that disagree with the geometry (vertex centroid beyond ±0.002 m), all processed systems: **1** — 0 pairs where both members are swapped, 1 single objects. Nothing is changed; proposed `sideSwaps` entries for the owner are in `data/inventory/side-review.json`.

| object | system | named | centroid x | parent | parent side |
|---|---|---|---|---|---|
| `Vagus nerve (X).r` | nervous | right | 0.0194 | Cranial nerves.g | – |

### Open review item `Vagus nerve (X).r` (`vagus-nerve-x-r`)

- `vagus-nerve-x-l`: 1832 vertices, vertex centroid x = 0.0159 m, y 1.347–1.576 m; mean x per 5 cm height band (top → bottom): 1.55–1.6: 0.0119, 1.5–1.55: 0.0199, 1.45–1.5: 0.023, 1.4–1.45: 0.0168, 1.35–1.4: 0.0137, 1.3–1.35: 0.0058
- `vagus-nerve-x-r`: 5875 vertices, vertex centroid x = 0.0198 m, y 1.105–1.576 m; mean x per 5 cm height band (top → bottom): 1.55–1.6: -0.0119, 1.5–1.55: -0.0195, 1.45–1.5: -0.0232, 1.4–1.45: -0.0168, 1.35–1.4: -0.0136, 1.3–1.35: 0.0014, 1.25–1.3: 0.0182, 1.2–1.25: 0.0436, 1.15–1.2: 0.038, 1.1–1.15: 0.0381

## Data issues (for review)

### Id collisions (resolved deterministically) (1)

`central-canal` → Central canal [nervous] = `central-canal` / Central canal' [nervous] = `central-canal-nervous`

### Names without a Translations row (English only unless TA2 filled Latin) (62)

skeletal: Supra-acetabular groove, skeletal: Symphysial surface of pubis, joints: Frenula capsulae, cardiovascular: ?x, cardiovascular: Anterior temporal branch, cardiovascular: Artery of central sulcus, cardiovascular: Artery of precentral sulcus, cardiovascular: Branch to angular gyrus, cardiovascular: Distal lateral striate branches, cardiovascular: Inferior vein of left ventricle (//Posterior ''), cardiovascular: Insular branches of middle cerebral artery (M2-segment), cardiovascular: Lateral frontobasal artery, cardiovascular: Middle cerebral artery (M3 segment), cardiovascular: Middle genicular artery, cardiovascular: Posterior lateral nasal branches of sphenopalatine artery., cardiovascular: Posterior parietal artery, cardiovascular: Posterior temporal branch, cardiovascular: Prefrontal artery, cardiovascular: Proximal lateral striate branches, cardiovascular: Temporo-occipital branch, lymphoid: Node of arch of azygos vein, lymphoid: Node of ligamentum arteriosum, lymphoid: Superior deep lateral nodes, nervous: Posterior transverse collateral sulcus, nervous: Anterior occipital sulcus*, nervous: Central canal', nervous: Cingulate gyrus (Posteroventral part*), nervous: Cingulate gyrus and sulcus (Middle anterior part), nervous: Cingulate gyrus and sulcus (Middle posterior part), nervous: Cingulate gyrus and sulcus (Posterior dorsal part), nervous: Cingulate sulcus (Marginal part*), nervous: Inferior occipital gyrus and sulcus*, nervous: Insula (Subcentral gyrus and ant. and post. sulci*), nervous: Lat_Fis-ant-Horizont, nervous: Lat_Fis-ant-Vertical, nervous: Lat_Fis-post, nervous: Lateral occipital gyrus (Middle occipital gyrus*), nervous: Lunate sulcus, nervous: Medial occipitotemporal gyrus (Parahippocampal*), nervous: Occipitotemporal sulcus (Lateral part*), nervous: Orbital gyri (Frontomarginal gyrus and sulcus*), nervous: Orbital part of  inferior frontal gyrus, nervous: Orbital sulci (H-shaped orbital sulci*), nervous: Orbital sulci (Lateral Orbital sulcus*), nervous: Paracentral gyrus and sulcus*, nervous: Precentral sulcus (Superior part)*, nervous: Precentral sulcus (inferior part)*, nervous: Straight gyrus (Gyrus rectus), nervous: Sulcus interm_prim-Jensen, nervous: Superior temporal gyrus (Lateral part), nervous: Transverse frontopolar gyrus and sulcus*, muscular: Coracobrachial bursa, muscular: Cruciform part of fibrous sheath of digit of hand, muscular: Subcutaneous acromial bursa, muscular: Subfacial prepatellar bursa, muscular: Tendon sheath - abd. pollicis longus - ext. pollicis brevis, muscular: Tendon sheath of extensor digiti minimi manus, muscular: Tendon sheath of extensor digitorum and extensor indicis, muscular: Tendon sheath of extensor pollicis longus, muscular: Tendon sheath of extensors carpi radialis, muscular: Tendon sheath of tibialis anterior, muscular: Trochanteric bursa of gluteus medius muscle

### Structures dropped (no geometry after export) (0)

_none_

### Sides from the name dropped (geometry crosses the midline / lies on the other side) (13)

`anterior-papillary-muscle-of-right-ventricle` named right, vertex centroid x = 0.0301 m, `inferior-papillary-muscle-of-right-ventricle` named right, vertex centroid x = 0.0218 m, `left-medial-segment-of-liver-iv` named left, vertex centroid x = -0.0192 m, `right-coronary-artery` named right, vertex centroid x = 0.0139 m, `right-coronary-leaflet` named right, vertex centroid x = 0.0135 m, `right-inferolateral-branch-of-right-coronary-artery` named right, vertex centroid x = 0.0554 m, `right-lobe-of-thymus` named right, vertex centroid x = 0.0042 m, `right-semilunar-leaflet-of-pulmonary-valve` named right, vertex centroid x = 0.0184 m, `right-ventricle` named right, vertex centroid x = 0.0205 m, `septal-leaflet-of-right-atrioventricular-valve` named right, vertex centroid x = 0.0068 m, `septal-papillary-muscle-of-right-ventricle` named right, vertex centroid x = 0.0222 m, `left-hepatic-duct` named left, vertex centroid x = -0.0132 m, `right-bundle-branch` named right, vertex centroid x = 0.0396 m

Definition reviews (`pipeline/config/definition-reviews.json`): **0** published as reviewed.

### Stale definition reviews (text changed since the review; published as not reviewed — review again) (0)

_none_

### Definition reviews without a definition (key renamed or removed upstream) (0)

_none_

### References to unpublished nodes (0)

_none_

### Labels without a leader-line anchor (6)

`Ala of nose.t`, `Caudate lobe.t`, `Corneal vertex.t`, `Fornix of stomach.t`, `Pyloric canal.t`, `Sternum.t`

### Labels not attached to a structure (parent is a group/none) (14)

Anterior interventricular sulcus.t (parent Heart.g), Anterior surface of heart.t (parent Heart.g), Apex of heart.t (parent Heart.g), Base of heart.t (parent Heart.g), Coronary sulcus.t (parent Heart.g), Inferior border of heart.t (parent Heart.g), Inferior interventricular sulcus.t (parent Heart.g), Inferior surface of heart.t (parent Heart.g), Interatrial septum.t (parent Heart.g), Left surface of heart.t (parent Heart.g), Notch of cardiac apex.t (parent Heart.g), Optic axis.t (parent External axis of eyeball), Right border of heart.t (parent Heart.g), Right surface of heart.t (parent Heart.g)

### Redundant labels (structure already has a label) (0)

_none_

### Insertion patches without a matching muscle (78)

`Adductor pollicis.e1l`, `Adductor pollicis.e1r`, `Adductor pollicis.el`, `Adductor pollicis.er`, `Articularis genus muscle.ol`, `Articularis genus muscle.or`, `Biceps brachii muscle.el`, `Biceps brachii muscle.er`, `Biceps femoris muscle.el`, `Biceps femoris muscle.er`, `Common extensor tendon.ol`, `Common extensor tendon.or`, `Common flexor tendon.ol`, `Common flexor tendon.or`, `Deltoid muscle.el`, `Deltoid muscle.er`, `Erector spinae.ol`, `Erector spinae.or`, `Extensor carpi ulnaris.el`, `Extensor carpi ulnaris.er`, `Extensor carpi ulnaris.ol`, `Extensor carpi ulnaris.or`, `Flexor carpi ulnaris.el`, `Flexor carpi ulnaris.er`, `Flexor digitorum superficialis.e1l`, `Flexor digitorum superficialis.e1r`, `Flexor digitorum superficialis.e2l`, `Flexor digitorum superficialis.e2r`, `Flexor digitorum superficialis.e3l`, `Flexor digitorum superficialis.e3r`, `Flexor digitorum superficialis.el`, `Flexor digitorum superficialis.er`, `Flexor digitorum superficialis.ol`, `Flexor digitorum superficialis.or`, `Iliopsoas muscle.el`, `Iliopsoas muscle.er`, `Lateral pterygoid muscle.o1l`, `Lateral pterygoid muscle.o1r`, `Lateral pterygoid muscle.ol`, `Lateral pterygoid muscle.or`, `Levator ani.ol`, `Levator ani.or`, `Long plantar ligament.o1l`, `Long plantar ligament.o1r`, `Long plantar ligament.o2l`, `Long plantar ligament.o2r`, `Long plantar ligament.o3l`, `Long plantar ligament.o3r`, `Long plantar ligament.o4l`, `Long plantar ligament.o4r`, `Long plantar ligament.ol`, `Long plantar ligament.or`, `Masseter.el`, `Masseter.er`, `Masseter.o1l`, `Masseter.o1r`, `Masseter.ol`, `Masseter.or`, `Patellar ligament.el`, `Patellar ligament.er`, … (+18, full list in pipeline-report.json)

### Insertion patches without a bone parent (0)

_none_

### Definitions with a non-Wikipedia or missing source (licence CC-BY-SA-4.0 assumed) (774)

(Anteromedial basal segmental bronchus of left lung) (Z-Anatomy), (Retropyloric nodes) (Z-Anatomy), (Subpyloric nodes) (Z-Anatomy), (Suprapyloric node) (Z-Anatomy), Anal region (Z-Anatomy), Angle of mouth (Z-Anatomy), Anterior basal segmental bronchus of left lung (BVIII) (Z-Anatomy), Anterior basal segmental bronchus of right lung (BVIII) (Z-Anatomy), Anterior circumflex humeral vein (Z-Anatomy), Anterior division of inferior trunk of brachial plexus (Z-Anatomy), Anterior division of mandibular nerve (Z-Anatomy), Anterior division of middle trunk of brachial plexus (Z-Anatomy), Anterior division of retromandibular vein (Z-Anatomy), Anterior division of superior trunk of brachial plexus (Z-Anatomy), Anterior intercavernous sinus (Z-Anatomy), Anterior lateral segment of liver (VI) (Z-Anatomy), Anterior ligament of fibular head (Z-Anatomy), Anterior medial segment of liver (V) (Z-Anatomy), Anterior notch of auricle (Z-Anatomy), Anterior root of spinal nerve (Z-Anatomy), Anterior sacro-iliac ligament (Z-Anatomy), Anterior segmental bronchus of left lung (BIII) (Z-Anatomy), Anterior segmental bronchus of right lung (BIII) (Z-Anatomy), Antihelix (Z-Anatomy), Antitragus (Z-Anatomy), Apical axillary nodes (ta2viewer.openanatomy.org, https://ta2viewer.openanatomy.org/?id=5202), Apical segmental bronchus of right lung (BI) (Z-Anatomy), Apicoposterior segmental bronchus of left lung (BI+BII) (Z-Anatomy), Appendicular nodes (Z-Anatomy), Articular disc of acromioclavicular joint (Z-Anatomy), Ary-epiglottic part of oblique arytenoid muscle (Z-Anatomy), Auricular region (Z-Anatomy), Bifurcation of pulmonary trunk (Z-Anatomy), Body of sternum (Z-Anatomy), Brachiocephalic nodes (Z-Anatomy), Buccal region (Z-Anatomy), Calcaneonavicular ligament (Z-Anatomy), Cavity of concha (Z-Anatomy), Central superior mesenteric nodes (Z-Anatomy), Circumflex scapular vein (Z-Anatomy), … (+734, full list in pipeline-report.json)

### Definition texts not attached to any node (1330)

(Accessory pancreas), (Anterior atlanto-occipital ligament), (Ceratocricoid muscle), (Cyamella), (Hyaloid artery), (Incisive duct), (Interparietal bone), (Os centrale), (Premaxilla), (Suprasternal bones), [Caroticoclinoid process], [Craniopharyngeal canal], [Foramen petrosum], [Paramastoid process], [Supracondylar process], [Third trochanter], Abdomen [region], Abdominal aortic plexus, Abdominal fascia, Abdominal wall, Abduction, Abductor digiti minimi muscle of hand, Accessory bone, Accessory bone (Supernumerary bone), Accessory bones of thorax, Accessory breast, Accessory carpal bones, Adduction, Aditus to mastoid antrum, Agger nasi, Ala of nose, Allocortex, Alveolar canals, Alveolar process, Ampulla of vas deferens, Anal columns, Anal sinuses, Anal triangle, Anal valves, Angle of mandible, Angle of the mandible, Angles of parietal bone, Ankle, Anocutaneous line, Anorectal varices, Ansa cervicalis, Ansa lenticularis, Anterior axillary line, Anterior cecal artery, Anterior choroidal artery, Anterior ciliary arteries, Anterior cranial fossa, Anterior ethmoidal nerve, Anterior fontanelle, Anterior gastric branches of anterior vagal trunk, Anterior humeral circumflex artery, Anterior hypothalamic nucleus, Anterior intercostal veins, Anterior interventricular sulcus, Anterior lacrimal crest, … (+1270, full list in pipeline-report.json)

### Definition key conflicts (0)

_none_

### Colour fallbacks (system colour used) (7)

skeletal: Anterior cells of ethmoid bone.l, skeletal: Anterior cells of ethmoid bone.r, skeletal: Middle cells of ethmoid bone.l, skeletal: Middle cells of ethmoid bone.r, skeletal: Posterior cells of ethmoid bone.l, skeletal: Posterior cells of ethmoid bone.r, visceral: Mucosa of stomach

Colour method per system: skeletal {"none":6,"node":59,"node-any-bsdf":212,"extras":2}; insertions {"node-any-bsdf":705}; joints {"node":413,"extras":6}; visceral {"node":68,"node-any-bsdf":46,"none":1,"extras":21}; cardiovascular {"node":667,"node-any-bsdf":8,"extras":6}; lymphoid {"node-any-bsdf":161,"node":2,"extras":7}; nervous {"node":282,"node-any-bsdf":300,"extras":84}; muscular {"node-any-bsdf":462,"node":221,"extras":22}; regions {"node":256}

### Objects without a usable name (not published) (1)

`????????` [cardiovascular] (parent Coronary sinus)

### Text objects with an unknown suffix (skipped) (1)

`Grey matter of medulla oblongata.`

### Translation rows with conflicting duplicates (first row used) (0)

_none_

<!-- validation -->

## Validation

_`node pipeline/validate.mjs` at 2026-12-29T21:13:10.313Z — systems: skeletal, insertions, joints, visceral, cardiovascular, lymphoid, nervous, muscular, regions — **passed** (0 errors, 12 warnings)._

| orientation / side check | result | detail |
|---|---|---|
| Liver centroid on the patient's right (x < 0) [liver] | ok | x = -0.0186 |
| Stomach centroid on the patient's left (x > 0) [stomach] | ok | x = 0.0362 |
| Spleen centroid on the patient's left (x > 0) [spleen] | ok | x = 0.0717 |
| Left ventricle centroid on the patient's left (x > 0) [left-ventricle] | ok | x = 0.0394 |
| head above feet (frontal bone y > calcaneus y + 1 m) | ok | frontal y = 1.528, calcaneus y = 0.041 |
| face towards +Z (nasal bone z > occipital bone z) | ok | nasal z = 0.083, occipital z = -0.050 |
| feet near y = 0 (calcaneus bbox min y < 0.05) | ok | min y = 0.0111 |
| side of 3691 sided structures (vertex centroid, tolerance 0.002 m; strict for every published side, only open review items are warnings) | ok | 0 failures; 1 reported as warnings (vagus-nerve-x-r) |
| left/right pairs mirror (|x_l + x_r| ≤ 0.01 m; review items excluded) | ok | worst common-iliac-vein-l/common-iliac-vein-r: 0.0091 m |
| triangle winding agrees with normals (≥ 50 % of surface per structure) | ok | min 84.8 %, mean 100.0 %, 0 below 80 % |

| system | structures | triangles | bytes |
|---|---|---|---|
| skeletal | 279 | 426,745 | 2.20 MiB |
| insertions | 705 | 267,406 | 1.90 MiB |
| joints | 419 | 258,975 | 1.68 MiB |
| visceral | 160 | 427,545 | 1.85 MiB |
| cardiovascular | 682 | 783,856 | 3.73 MiB |
| lymphoid | 170 | 110,110 | 625.5 KiB |
| nervous | 666 | 905,084 | 4.29 MiB |
| muscular | 705 | 2,053,871 | 10.47 MiB |
| regions | 260 | 186,057 | 1.12 MiB |

Startup download (manifest, search index, default systems skeletal; JSON gzip, GLB as is, without JS): 2.35 MiB (budget 5 MB: met); public/models total 40.39 MiB in 29 files.

- skeletal.glb: 279 nodes, 426,745 triangles, 2.20 MiB, layout NORMAL:VEC3:5120:n,POSITION:VEC3:5122:n,_TISSUE:VEC4:5121:n|mode=4|indexed=1
- insertions.glb: 705 nodes, 267,406 triangles, 1.90 MiB, layout NORMAL:VEC3:5120:n,POSITION:VEC3:5122:n|mode=4|indexed=1
- joints.glb: 419 nodes, 258,975 triangles, 1.68 MiB, layout NORMAL:VEC3:5120:n,POSITION:VEC3:5122:n|mode=4|indexed=1
- visceral.glb: 160 nodes, 427,545 triangles, 1.85 MiB, layout NORMAL:VEC3:5120:n,POSITION:VEC3:5122:n|mode=4|indexed=1
- cardiovascular.glb: 682 nodes, 783,856 triangles, 3.73 MiB, layout NORMAL:VEC3:5120:n,POSITION:VEC3:5122:n|mode=4|indexed=1
- lymphoid.glb: 170 nodes, 110,110 triangles, 625.5 KiB, layout NORMAL:VEC3:5120:n,POSITION:VEC3:5122:n|mode=4|indexed=1
- nervous.glb: 666 nodes, 905,084 triangles, 4.29 MiB, layout NORMAL:VEC3:5120:n,POSITION:VEC3:5122:n|mode=4|indexed=1
- muscular.glb: 705 nodes, 2,053,871 triangles, 10.47 MiB, layout NORMAL:VEC3:5120:n,POSITION:VEC3:5122:n,_TISSUE:VEC4:5121:n|mode=4|indexed=1
- regions.glb: 260 nodes, 186,057 triangles, 1.12 MiB, layout NORMAL:VEC3:5120:n,POSITION:VEC3:5122:n|mode=4|indexed=1
- open review item vagus-nerve-x-l: vertex centroid x = 0.0137 (patient's left)
- open review item vagus-nerve-x-r: vertex centroid x = 0.0156 (patient's left)

### Warnings

- pair kidney-l / kidney-r: |x_l + x_r| = 0.0034 m
- pair renal-pelvis-l / renal-pelvis-r: |x_l + x_r| = 0.0044 m
- pair suprarenal-gland-l / suprarenal-gland-r: |x_l + x_r| = 0.0053 m
- pair common-iliac-artery-l / common-iliac-artery-r: |x_l + x_r| = 0.0043 m
- pair common-iliac-vein-l / common-iliac-vein-r: |x_l + x_r| = 0.0091 m
- pair first-posterior-intercostal-artery-l / first-posterior-intercostal-artery-r: |x_l + x_r| = 0.0032 m
- pair lumbar-arteries-l / lumbar-arteries-r: |x_l + x_r| = 0.0044 m
- pair posterior-branch-of-renal-artery-l / posterior-branch-of-renal-artery-r: |x_l + x_r| = 0.0062 m
- pair posterior-intercostal-arteries-l / posterior-intercostal-arteries-r: |x_l + x_r| = 0.0085 m
- pair recurrent-laryngeal-nerve-l / recurrent-laryngeal-nerve-r: |x_l + x_r| = 0.0044 m
- REVIEW pair vagus-nerve-x-l / vagus-nerve-x-r: |x_l + x_r| = 0.0293 m (open review item)
- side: vagus-nerve-x-r is 'right' but its vertex centroid is at x = 0.0156 — open review item (overrides.json)


