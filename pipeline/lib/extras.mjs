// Merges the structures added by pipeline/blender/extras.py (and female.py) into the Z-Anatomy export: their object
// records into scene.json's list, their Latin names into `Translations`, their definitions beside the text datablocks.
import { mergeDocuments, unpartition } from '@gltf-transform/functions';

/**
 * @param {object} scene   scene.json; its own records may already carry `source`/`definition`/`la` (female export)
 * @param {object} texts   texts.json
 * @param {{ records: object[], replaces: string[], reparent?: Record<string, string> }} extras  extras.json; `replaces`: source objects whose geometry is
 *   superseded (a record of the same name takes over place and labels)
 */
export function applyExtras(scene, texts, extras) {
  const replaced = new Set(extras.replaces);
  const old = new Map(scene.objects.map((o) => [o.name, o]));
  const added = extras.records.map((r) => {
    const o = replaced.has(r.name) ? old.get(r.name) : undefined;
    return o ? { ...o, ...r } : r;
  });
  const names = new Set(added.map((o) => o.name));
  for (const o of added)
    if (old.has(o.name) && !replaced.has(o.name)) throw new Error(`extras: ${o.name} already exists`);
  const reparent = extras.reparent ?? {}; // objects the source files under the wrong group
  const objects = [...scene.objects.filter((o) => !replaced.has(o.name) && !names.has(o.name)), ...added].map(
    (o) => (reparent[o.name] ? { ...o, parent: reparent[o.name] } : o),
  );

  const { header, rows } = texts.translations;
  const en = header.findIndex((h) => h.trim() === 'English');
  const la = header.findIndex((h) => h.trim() === 'Latin');
  const known = new Set(rows.map((r) => (r[en] ?? '').trim()));
  const definitions = {};
  const newRows = [];
  for (const o of objects) {
    if (o.definition) definitions[o.base] = o.definition;
    if (!o.la || known.has(o.base)) continue;
    known.add(o.base);
    const row = header.map(() => '');
    row[en] = o.base;
    row[la] = o.la;
    newRows.push(row);
  }
  return {
    scene: { ...scene, objects },
    texts: { ...texts, translations: { header, rows: [...rows, ...newRows] }, ownDefinitions: definitions },
  };
}

/** Adds the nodes of `extra` to `doc` (one scene, one buffer) after removing the nodes they replace. */
export async function mergeExtras(doc, extra, replaces) {
  const drop = new Set(replaces);
  const root = doc.getRoot();
  for (const node of root.listNodes()) if (drop.has(node.getName())) node.dispose();
  const [scene] = root.listScenes();
  mergeDocuments(doc, extra);
  for (const s of root.listScenes()) {
    if (s === scene) continue;
    for (const n of s.listChildren()) scene.addChild(n);
    s.dispose();
  }
  root.setDefaultScene(scene);
  await doc.transform(unpartition());
}
