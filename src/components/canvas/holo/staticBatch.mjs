
import * as T from './vendor/three.module.js';

// Only join opaque decorative meshes. Leave cutaway lots, proxy solids,
// translucent pieces and marked layers individually addressable.
export function batchStaticDecor(scene) {
  const protectedRoots=new Set(), counts=new Map(), pools=new Map();
  scene.updateMatrixWorld(true);
  scene.traverse(o=>{
    if(o.geometry)counts.set(o.geometry,(counts.get(o.geometry)??0)+1);
    if(o.userData.holoSolid&&o.parent)protectedRoots.add(o.parent);
  });
  scene.traverseVisible(o=>{
    const g=o.geometry, m=o.material;
    if(!o.isMesh||o.isInstancedMesh||o.isSkinnedMesh||!g||!m||Array.isArray(m)||
      m.transparent||m.opacity!==1||m.wireframe||o.layers.mask!==1||o.renderOrder!==0||
      g.morphAttributes.position||g.drawRange.start!==0||g.drawRange.count!==Infinity||o.matrixWorld.determinant()<=0)return;
    for(let p=o;p&&p!==scene;p=p.parent)if(protectedRoots.has(p)||p.userData.holoSolid)return;
    const keys=Object.keys(g.attributes).sort();
    if(!g.attributes.position||keys.some(k=>!['position','normal','color','uv'].includes(k)||
      g.attributes[k].isInterleavedBufferAttribute||!(g.attributes[k].array instanceof Float32Array)))return;
    g.computeBoundingSphere();
    const p=g.boundingSphere.center.clone().applyMatrix4(o.matrixWorld);
    const bin=Math.floor(p.x/320)+','+Math.floor(p.z/320);
    const key=[m.id,o.castShadow,o.receiveShadow,bin,keys.map(k=>k+g.attributes[k].itemSize).join(',')].join('|');
    if(!pools.has(key))pools.set(key,[]);
    pools.get(key).push(o);
  });
  let joined=0,batches=0;
  for(const group of pools.values()){
    if(group.length<2)continue;
    const vertices=group.reduce((n,o)=>n+o.geometry.attributes.position.count,0);
    const triangles=group.reduce((n,o)=>n+(o.geometry.index?.count??o.geometry.attributes.position.count),0);
    if(vertices>110000||triangles>270000)continue;
    const geometry=new T.BufferGeometry(), first=group[0], keys=Object.keys(first.geometry.attributes);
    const target={};
    for(const k of keys)target[k]=new Float32Array(vertices*first.geometry.attributes[k].itemSize);
    const Index=vertices>65535?Uint32Array:Uint16Array, indices=new Index(triangles);
    let offset=0,index=0;
    for(const o of group){
      const g=o.geometry.clone().applyMatrix4(o.matrixWorld);
      for(const k of keys)target[k].set(g.attributes[k].array,offset*g.attributes[k].itemSize);
      if(g.index)for(let j=0;j<g.index.count;j++)indices[index++]=g.index.getX(j)+offset;
      else for(let j=0;j<g.attributes.position.count;j++)indices[index++]=offset+j;
      offset+=g.attributes.position.count;
      g.dispose();
    }
    for(const k of keys)geometry.setAttribute(k,new T.BufferAttribute(target[k],first.geometry.attributes[k].itemSize));
    geometry.setIndex(new T.BufferAttribute(indices,1));
    geometry.computeBoundingSphere();
    const packed=new T.Mesh(geometry,first.material);
    packed.name='diorama-static-batch';packed.castShadow=first.castShadow;packed.receiveShadow=first.receiveShadow;
    scene.add(packed);
    for(const o of group){
      o.removeFromParent();
      const remaining=counts.get(o.geometry)-1;
      if(remaining===0)o.geometry.dispose();
      counts.set(o.geometry,remaining);
    }
    joined+=group.length;batches++;
  }
  return {joined,batches};
}
