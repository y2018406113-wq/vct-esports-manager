// Ascent presentation coordinates. Public callouts describe the landmarks;
// this application's authored grid, not the external map, owns all collisions.
export const ascentReference = {
  'a-site': [6153.585, -6626.2114, 499.99933],
  'a-heaven': [6129.893, -8210, 806.1185],
  'a-window': [4023.0244, -8180.692, 803.03015],
  'a-tree': [3980.9062, -5938.758, 400.00003],
  'a-wine': [7358.7407, -4689.2705, 300.00034],
  'mid-courtyard': [1222.7029, -4586.6, 200.13477],
  'mid-catwalk': [2315.7944, -4127.2554, 415.80453],
  'mid-market': [1089.1044, -7363.1914, 306.9743],
  'mid-pizza': [1801.5667, -7262.1704, 300.00006],
  'b-main': [-1983.6713, -5840.8125, 100],
  'b-site': [-2344.065, -7548.511, 99.33539],
  'b-back': [-4484.774, -7763.3584, -105.08359],
};
export const projectAscentCallout = ([x,y],s=1000) => ({
  x: s*(y*.00007+.813895), y: s*(x*-.00007+.573242),
});

// Areas expressed in original map units. Fade into the adjacent playable lane
// instead of inventing a solid riser across it. Rescale z differences for the
// miniature stage; simulation data never gets a third coordinate.
const ramp = (value,low,high,fade) =>
  Math.max(0,Math.min(1,(value-low)/fade,(high-value)/fade));
export function ascentHeight(x,z) {
  const rafters = 22*ramp(x,217,295,18)*ramp(z,72,239,25);
  const garden = 9*ramp(x,218,386,46)*ramp(z,236,361,23);
  const steps = 10*ramp(x,419,680,85)*ramp(z,382,511,56);
  const market = 7*ramp(x,252,346,21)*ramp(z,406,653,43);
  const logs = 8*ramp(x,285,460,48)*ramp(z,661,781,29);
  const boats = -11*ramp(x,196,377,27)*ramp(z,823,940,25);
  return rafters+garden+steps+market+logs+boats;
}

// Decoration can only occupy the interior of these original collision lots.
// Scene district names are descriptive, not new navigation targets.
export const ascentDistricts = [
  'drained-canal', 'wine-and-town', 'western-ridge', 'basilica-and-rafters',
  'workshops', 'south-court', 'campanile', 'canal-arcade', 'west-palazzi',
  'heaven-parapet', 'mid-loggia', 'boat-house', 'pizza-tree-yard', 'a-lobby-villa',
  'arrival-terrace', 'market-arcade', 'market-gate', 'cubby-porter', 'west-wall',
  'b-main-arches', 'tree-garden', 'switch-alley',
];
export const ascentProps = {
  'ascent-a-gen': 'generator',
  'ascent-a-dice': 'dice',
  'ascent-a-green': 'green-crate',
  'ascent-b-double': 'double-box',
  'ascent-b-switch': 'gate-switch',
  'ascent-mid-box': 'mid-cargo',
  'ascent-a-main-crate': 'wine-crate',
  'ascent-cat-crate': 'catwalk-crate',
};

// Profile of the rocky island BELOW the play area. This is not a walkable mask.
export const ascentIslandOutline = [
  [18,384],[11,495],[54,567],[102,582],[112,687],[119,790],[160,881],
  [181,924],[198,975],[230,998],[326,1002],[407,957],[528,942],[650,886],
  [733,824],[792,773],[880,761],[933,704],[951,644],[1006,624],[1023,582],
  [1000,546],[954,521],[943,448],[931,318],[904,263],[896,193],[866,121],
  [776,97],[735,44],[642,25],[521,29],[484,24],[425,27],[358,21],[247,15],
  [122,31],[59,75],[33,132],[20,209],[30,296],
];
