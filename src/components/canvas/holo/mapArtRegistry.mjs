// Each set can be developed and tested in its own worktree. Only explicitly
// authored map IDs get the new path. Ascent always uses its accepted renderer.
const modules=import.meta.glob('./mapArtGroup[ABC].mjs',{eager:true});
const entries=Object.values(modules).flatMap(m=>Object.entries(m.artGroupA??m.artGroupB??m.artGroupC??{}));
export const mapArt=Object.freeze(Object.fromEntries(entries));
