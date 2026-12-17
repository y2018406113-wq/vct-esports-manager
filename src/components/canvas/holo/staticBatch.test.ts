import {expect,it} from 'vitest';
// @ts-expect-error Vendored Three.js is JavaScript-only.
import * as T from './vendor/three.module.js';
import {batchStaticDecor} from './staticBatch.mjs';

it('batches same-state decorative meshes into world space without touching cutaway lots or glass',()=>{
 const scene=new T.Scene(), material=new T.MeshLambertMaterial({color:'#bbb'});
 const source=()=>new T.Mesh(new T.BoxGeometry(2,4,6),material);
 const a=source(),b=source();
 a.position.set(20,0,30);b.position.set(38,0,40);
 const cut=new T.Group(), proxy=source(), walls=source();
 proxy.userData.holoSolid=true;
 cut.add(proxy,walls);
 const glass=new T.Mesh(new T.BoxGeometry(2,3,5),new T.MeshBasicMaterial({transparent:true,opacity:.4}));
 scene.add(a,b,cut,glass);
 expect(batchStaticDecor(scene)).toEqual({joined:2,batches:1});
 expect(scene.children).toHaveLength(3);
 const joined=scene.getObjectByName('diorama-static-batch');
 joined.geometry.computeBoundingBox();
 expect(joined.geometry.boundingBox.min.toArray()).toEqual([19,-2,27]);
 expect(joined.geometry.boundingBox.max.toArray()).toEqual([39,2,43]);
 expect(proxy.parent).toBe(cut);
 expect(walls.parent).toBe(cut);
 expect(glass.parent).toBe(scene);
});
