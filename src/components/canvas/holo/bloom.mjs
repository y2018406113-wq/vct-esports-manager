import * as T from './vendor/three.module.js';

// Render only explicitly marked edge/marker cores to a small buffer. Labels are DOM
// and never enter this pass; ordinary lit walls don't bleed bloom into the floor.
export function createAccentBloom(renderer,scene,camera,baseColor) {
  const target=new T.WebGLRenderTarget(1,1);
  const screen=new T.Scene();
  const square=new T.PlaneGeometry(2,2);
  const material=new T.ShaderMaterial({
    uniforms:{ glows:{value:target.texture}, pixel:{value:new T.Vector2(1,1)} },
    vertexShader:`varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader:`varying vec2 vUv;uniform sampler2D glows;uniform vec2 pixel;
      void main(){
        vec3 c=texture2D(glows,vUv).rgb*.13;
        vec2 d=pixel*1.9;
        c+=(texture2D(glows,vUv+vec2(d.x,0.)).rgb+texture2D(glows,vUv-vec2(d.x,0.)).rgb+
            texture2D(glows,vUv+vec2(0.,d.y)).rgb+texture2D(glows,vUv-vec2(0.,d.y)).rgb)*.145;
        c+=(texture2D(glows,vUv+d).rgb+texture2D(glows,vUv-d).rgb+
            texture2D(glows,vUv+vec2(d.x,-d.y)).rgb+texture2D(glows,vUv+vec2(-d.x,d.y)).rgb)*.0725;
        gl_FragColor=vec4(min(c,vec3(.66)),.20);
        #include <colorspace_fragment>
      }`,
    depthWrite:false,depthTest:false,transparent:true,blending:T.AdditiveBlending,
  });
  const quad=new T.Mesh(square,material);
  quad.frustumCulled=false;
  screen.add(quad);
  const ortho=new T.Camera();
  return {
    resize(w,h){
      const x=Math.max(1,Math.min(640,Math.round(w*.56)));
      const y=Math.max(1,Math.min(640,Math.round(h*.56)));
      target.setSize(x,y);
      material.uniforms.pixel.value.set(1/x,1/y);
    },
    render(enabled){
      if(enabled){
        camera.layers.set(1);
        renderer.setRenderTarget(target);
        renderer.setClearColor(0x000000);
        renderer.render(scene,camera);
        renderer.setRenderTarget(null);
        camera.layers.set(0);
      }
      renderer.setClearColor(baseColor);
      renderer.render(scene,camera);
      if(enabled){
        renderer.autoClear=false;
        renderer.render(screen,ortho);
        renderer.autoClear=true;
      }
    },
    dispose(){target.dispose();square.dispose();material.dispose();},
  };
}
