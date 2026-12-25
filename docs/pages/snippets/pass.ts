import type { EnginePlugin, ScreenPass } from '@voxel/engine/worker';
import { ShaderMaterial } from 'three';

const thermal: ScreenPass = {
  enabled: true,
  order: 100,
  material: new ShaderMaterial({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      varying vec2 vUv;
      uniform sampler2D tDiffuse;
      void main() {
        float light = dot(texture2D(tDiffuse, vUv).rgb, vec3(0.3, 0.6, 0.1));
        gl_FragColor = vec4(light, light * light, 1.0 - light, 1.0);
        #include <colorspace_fragment>
      }`
  })
};

export const thermalPlugin: EnginePlugin = {
  name: 'thermal',
  setup: (ctx) => ctx.postProcessor.add(thermal)
};
