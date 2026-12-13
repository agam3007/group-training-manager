import type { Folder } from "@/shared/types";

export interface FolderRow {
  folder: Folder;
  depth: number;
  hasChildren: boolean;
}

const byName = (a: Folder, b: Folder) => a.name.localeCompare(b.name);

/** parent id → children. A folder whose parent is missing counts as top level. */
function childrenOf(folders: Folder[]) {
  const ids = new Set(folders.map((f) => f.id));
  const map = new Map<string, Folder[]>();
  for (const f of folders) {
    const key = f.parentId && ids.has(f.parentId) && f.parentId !== f.id ? f.parentId : "";
    map.set(key, [...(map.get(key) ?? []), f]);
  }
  for (const list of map.values()) list.sort(byName);
  return map;
}

/** Folders in tree order (parent, then its children, indented). Children of a folder not in `open` are left out; open = null shows all. */
export function folderRows(folders: Folder[], open: Set<string> | null = null): FolderRow[] {
  const kids = childrenOf(folders);
  const out: FolderRow[] = [];
  const seen = new Set<string>();
  const walk = (parent: string, depth: number) => {
    for (const folder of kids.get(parent) ?? []) {
      if (seen.has(folder.id)) continue; // a broken cycle must not loop forever
      seen.add(folder.id);
      const hasChildren = (kids.get(folder.id) ?? []).length > 0;
      out.push({ folder, depth, hasChildren });
      if (hasChildren && (open === null || open.has(folder.id))) walk(folder.id, depth + 1);
    }
  };
  walk("", 0);
  return out;
}

/** The folder itself plus every folder below it. */
export function folderAndDescendants(folders: Folder[], id: string): Set<string> {
  const kids = childrenOf(folders);
  const out = new Set<string>([id]);
  const stack = [id];
  while (stack.length) {
    for (const c of kids.get(stack.pop()!) ?? []) {
      if (!out.has(c.id)) {
        out.add(c.id);
        stack.push(c.id);
      }
    }
  }
  return out;
}

/** "Parent / Child" label, for menus and flat lists. */
export function folderPath(folders: Folder[], id: string): string {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const names: string[] = [];
  for (let cur = byId.get(id), hops = 0; cur && hops < 50; cur = cur.parentId ? byId.get(cur.parentId) : undefined, hops++) names.unshift(cur.name);
  return names.join(" / ");
}
