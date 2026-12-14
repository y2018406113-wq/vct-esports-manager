import * as T from './vendor/three.module.js';
import { floorMask, mapToStage } from './projection';

export const MINT = '#65eed4';
export const CORAL = '#ff787e';
export const GOLD = '#eed497';
export const INK = '#091119';

const floorVertex = /* glsl */`
varying vec2 vUV;
void main(){
  vUV = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
}`;

const floorFragment = /* glsl */`
uniform sampler2D floorBits;
uniform float texel;
varying vec2 vUV;
float grid(vec2 p,float scale) {
  vec2 g=abs(fract(p*scale - 0.5)-0.5)/max(fwidth(p*scale), vec2(.003));
  return 1.-min(min(g.x,g.y),1.);
}
void main(){
  vec2 uv=vec2(vUV.x,1.-vUV.y);
  float floor=texture2D(floorBits,uv).r;
  vec2 stepUV = vec2(texel,0.);
  float adjacent = min(min(texture2D(floorBits,uv+stepUV).r,texture2D(floorBits,uv-stepUV).r),
                       min(texture2D(floorBits,uv+stepUV.yx).r,texture2D(floorBits,uv-stepUV.yx).r));
  float contour = max(0.,floor-adjacent);
  float small = grid(uv,40.), large=grid(uv,10.);
  float topLight = max(0.,1.1-1.35*length(uv-vec2(.44,.42)));
  if(floor < .5) discard;
  vec3 open=vec3(.028,.058,.076) + topLight*vec3(.02,.033,.044)
    + (small*.26+large*.78)*vec3(.029,.053,.058);
  gl_FragColor=vec4(open + contour*vec3(.045,.1,.124),1.);
  #include <colorspace_fragment>
}`;

const boardOutline = (half, height) => [
  new T.Vector3(-half,height,-half), new T.Vector3(half,height,-half),
  new T.Vector3(half,height,half), new T.Vector3(-half,height,half),
];

function shapeOf(points, space) {
  return new T.Shape(points.map(point => {
    const [x, , z] = mapToStage(point, space);
    return new T.Vector2(x, -z);
  }));
}

function flatShape(points, space, material, height) {
  const part = new T.Mesh(new T.ShapeGeometry(shapeOf(points, space)), material);
  part.rotation.x = -Math.PI / 2;
  part.position.y = height;
  return part;
}

function wallSolid(poly, space) {
  const outer = poly.id.startsWith('haven-void-');
  const low = poly.kind === 'box';
  const height = outer ? 20 : low ? 17 : 38;
  const geometry = new T.ExtrudeGeometry(shapeOf(poly.points,space), { depth: height, bevelEnabled: false, steps: 1 });
  geometry.rotateX(-Math.PI/2);
  const shell = new T.Mesh(geometry, [
    new T.MeshStandardMaterial({color:outer ? '#375364' : '#7e9caa', transparent:true, opacity:outer ? .20 : .46,
      roughness:.85, metalness:.18, depthWrite:false}),
    new T.MeshStandardMaterial({color:outer ? '#37566a' : '#577783', transparent:true, opacity:outer ? .29 : .58,
      roughness:.92, metalness:.20, depthWrite:false}),
  ]);
  shell.renderOrder=2;
  const edges = new T.LineSegments(new T.EdgesGeometry(geometry), new T.LineBasicMaterial({
    color: outer ? '#80bfce' : '#bed8d3', transparent:true, opacity: outer ? .24 : .62, depthWrite:false,
  }));
  edges.renderOrder=3;
  const layers = new T.Group();
  if (!outer) {
    // 投影底脚沿用原掩体多边形，未偏移或做地图碰撞假设。
    layers.add(flatShape(poly.points,space,new T.MeshBasicMaterial({color:'#182b34',transparent:true,opacity:.64,depthWrite:false}),.5));
  }
  layers.add(shell,edges);
  return layers;
}

function floorSkirt(data,size,space) {
  const tall=13, min=-space/2, stride=space/size;
  const faces=[];
  function edge(ax,az,bx,bz) {
    const x=min+ax*stride, z=min+az*stride, u=min+bx*stride, v=min+bz*stride;
    faces.push(x,0,z, u,0,v, u,-tall,v, x,0,z, u,-tall,v, x,-tall,z);
  }
  for(let z=0;z<size;z++) for(let x=0;x<size;x++){
    const i=z*size+x;
    if(!data[i]) continue;
    if(!x || !data[i-1]) edge(x,z+1,x,z);
    if(x===size-1 || !data[i+1]) edge(x+1,z,x+1,z+1);
    if(!z || !data[i-size]) edge(x,z,x+1,z);
    if(z===size-1 || !data[i+size]) edge(x+1,z+1,x,z+1);
  }
  const geometry=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(faces,3));
  return new T.Mesh(geometry,new T.MeshBasicMaterial({color:'#16313f',side:T.DoubleSide}));
}

export function addStageGeometry(scene,map) {
  const group=new T.Group();
  scene.add(group);
  const space=map.coordinateSpace;
  const size=map.walkableGrid.resolution;
  const data=floorMask(map.walkableGrid);
  const bits=new T.DataTexture(data,size,size,T.RedFormat);
  bits.magFilter=T.NearestFilter;
  bits.needsUpdate=true;
  const material = new T.ShaderMaterial({uniforms:{floorBits:{value:bits},texel:{value:1/size}},
    vertexShader:floorVertex,fragmentShader:floorFragment});
  const board=new T.Mesh(new T.PlaneGeometry(space,space),material);
  board.rotation.x=-Math.PI/2;
  const deck=new T.Mesh(new T.BoxGeometry(space+12,20,space+12),new T.MeshStandardMaterial({
    color:'#0e1d28',roughness:.72,metalness:.37,
  }));
  deck.position.y=-23.3;
  group.add(deck,board,floorSkirt(data,size,space));
  for (const [out,y,alpha] of [[4,.1,.54],[11,-17,.19]]) {
    group.add(new T.LineLoop(new T.BufferGeometry().setFromPoints(boardOutline(space/2+out,y)),new T.LineBasicMaterial({
      color:'#73bec8',transparent:true,opacity:alpha,
    })));
  }
  const marks=[];
  for(let axis=0;axis<4;axis++) for(let tick=0;tick<=10;tick++) {
    const i=(tick-5)*space/10, s=space/2+8, e=s+(tick%5===0?16:7);
    const start=axis===0?[i,-3,-s]:axis===1?[s,-3,i]:axis===2?[i,-3,s]:[-s,-3,i];
    const end=axis===0?[i,-3,-e]:axis===1?[e,-3,i]:axis===2?[i,-3,e]:[-e,-3,i];
    marks.push(new T.Vector3(...start),new T.Vector3(...end));
  }
  group.add(new T.LineSegments(new T.BufferGeometry().setFromPoints(marks),new T.LineBasicMaterial({
    color:'#78c2d3',transparent:true,opacity:.37,
  })));
  for (const poly of map.collisionPolygons) group.add(wallSolid(poly,space));
  for (const site of map.siteZones) {
    const fill=new T.MeshBasicMaterial({color:'#bf9455',transparent:true,opacity:.18,depthWrite:false});
    group.add(flatShape(site.plantPolygon,space,fill,1.2));
    const frame=(points,color,opacity,height) => new T.LineLoop(
      new T.BufferGeometry().setFromPoints(points.map(p=>new T.Vector3(...mapToStage(p,space,height)))),
      new T.LineBasicMaterial({color,transparent:true,opacity,depthWrite:false}),
    );
    group.add(frame(site.boundsPolygon,'#a78352',.48,.35),frame(site.plantPolygon,GOLD,.98,1.4));
    // 明亮的双线角标沿包点的实际轮廓，不遮盖人物。
    const corners=[];
    for(let i=0;i<site.plantPolygon.length;i++){
      const a=new T.Vector3(...mapToStage(site.plantPolygon[i],space,2.2));
      const n=site.plantPolygon.length;
      const b=new T.Vector3(...mapToStage(site.plantPolygon[(i+1)%n],space,2.2));
      const c=new T.Vector3(...mapToStage(site.plantPolygon[(i+n-1)%n],space,2.2));
      corners.push(a,a.clone().lerp(b,.22),a,a.clone().lerp(c,.22));
    }
    group.add(new T.LineSegments(new T.BufferGeometry().setFromPoints(corners),new T.LineBasicMaterial({color:'#ffedd0'})));
  }
  scene.add(new T.AmbientLight('#b9d5e8',1.5));
  const key=new T.DirectionalLight('#d3efff',2.05);
  key.position.set(-425,850,-710);
  scene.add(key);
  return bits;
}

export function disposeTree(object) {
  object.traverse(node=>{
    node.geometry?.dispose();
    if(Array.isArray(node.material)) node.material.forEach(material=>material.dispose());
    else node.material?.dispose();
  });
}
