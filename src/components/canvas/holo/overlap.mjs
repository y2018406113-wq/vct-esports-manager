// Orthographic display only. Never feed these fragments back into LOS or navigation.
const edges = Object.freeze({
  corrode: ['corrode-mid-crate', 'corrode-void-16'],
  summit: ['summit-mid-crate', 'summit-void-7'],
});

function axisRect(polygon) {
  const points = polygon.points;
  if (points.length !== 4 || points.some((p, i) => {
    const q = points[(i + 1) % 4];
    return !Number.isFinite(p.x) || !Number.isFinite(p.y) || (p.x === q.x) === (p.y === q.y);
  })) throw new Error('Audited display seam no longer uses rectangular solids: ' + polygon.id);
  const left = Math.min(...points.map(p => p.x)), right = Math.max(...points.map(p => p.x));
  const top = Math.min(...points.map(p => p.y)), bottom = Math.max(...points.map(p => p.y));
  if (new Set(points.map(p => p.x + ':' + p.y)).size !== 4 ||
      points.some(p => (p.x !== left && p.x !== right) || (p.y !== top && p.y !== bottom))) {
    throw new Error('Invalid display seam rectangle: ' + polygon.id);
  }
  return { left, top, right, bottom };
}

const clockwise = ({ left, top, right, bottom }) => [
  { x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom },
];

export function visualCollisionPolygons(map) {
  const joint = Object.prototype.hasOwnProperty.call(edges, map.id) && edges[map.id];
  if (!joint) return map.collisionPolygons;
  const [boxId, wallId] = joint;
  const box = map.collisionPolygons.find(p => p.id === boxId);
  const wall = map.collisionPolygons.find(p => p.id === wallId);
  // Escape to the existing 2D path if a named map revision does not match the audited join.
  if (box?.kind !== 'box' || wall?.kind !== 'wall') {
    throw new Error('Missing audited display-only seam: ' + map.id);
  }
  const b = axisRect(box), w = axisRect(wall);
  const inside = {
    left: Math.max(b.left, w.left), top: Math.max(b.top, w.top),
    right: Math.min(b.right, w.right), bottom: Math.min(b.bottom, w.bottom),
  };
  if (inside.left >= inside.right || inside.top >= inside.bottom) return map.collisionPolygons;

  // B \ W: each possible fragment is convex. Exact coordinates preserve B ∪ W and every
  // exterior occluder. The original wall covers the common footprint, not a moved crate.
  const clipped = [
    { ...b, right: inside.left },
    { ...b, left: inside.right },
    { left: inside.left, right: inside.right, top: b.top, bottom: inside.top },
    { left: inside.left, right: inside.right, top: inside.bottom, bottom: b.bottom },
  ].filter(r => r.left < r.right && r.top < r.bottom);
  const fragments = clipped.map((r, i) => ({
    ...box, id: clipped.length === 1 ? box.id : box.id + '-display-' + i, points: clockwise(r),
  }));
  return map.collisionPolygons.flatMap(p => p === box ? fragments : [p]);
}
