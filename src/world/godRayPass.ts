import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';

/**
 * Radial screen-space god-ray pass supporting a half-resolution ray buffer.
 * Keeps the underlying world image at full resolution and only downsamples the
 * 28-tap radial light-shaft calculation (4x fewer fragment invocations).
 */
export class HalfResGodRayPass extends Pass {
  public halfRes = true;
  public readonly uniforms: {
    uLightPos: { value: THREE.Vector2 };
    uStrength: { value: number };
    uRayColor: { value: THREE.Color };
  };

  private rayRT: THREE.WebGLRenderTarget;
  private rayMat: THREE.ShaderMaterial;
  private compMat: THREE.ShaderMaterial;
  private rayQuad: FullScreenQuad;
  private compQuad: FullScreenQuad;

  constructor() {
    super();

    this.uniforms = {
      uLightPos: { value: new THREE.Vector2(0.5, 0.5) },
      uStrength: { value: 0.0 },
      uRayColor: { value: new THREE.Color('#ff8c4a') },
    };

    this.rayRT = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });

    this.rayMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uLightPos: this.uniforms.uLightPos,
        uStrength: this.uniforms.uStrength,
        uRayColor: this.uniforms.uRayColor,
        uCompositeBase: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform vec2 uLightPos;
        uniform float uStrength;
        uniform vec3 uRayColor;
        uniform float uCompositeBase;
        varying vec2 vUv;

        void main() {
          if (uStrength <= 0.001) {
            gl_FragColor = uCompositeBase > 0.5 ? texture2D(tDiffuse, vUv) : vec4(0.0);
            return;
          }

          vec2 delta = (vUv - uLightPos) * (0.85 / 28.0);
          vec2 uv = vUv;
          float illuminationDecay = 1.0;
          vec3 acc = vec3(0.0);

          for (int i = 0; i < 28; i++) {
            uv -= delta;
            vec2 clampedUv = clamp(uv, 0.001, 0.999);
            vec3 s = texture2D(tDiffuse, clampedUv).rgb;
            float luma = dot(s, vec3(0.299, 0.587, 0.114));
            float bright = smoothstep(0.58, 1.15, luma);
            acc += s * bright * illuminationDecay;
            illuminationDecay *= 0.945;
          }

          vec3 rays = (acc / 28.0) * uRayColor * uStrength;
          if (uCompositeBase > 0.5) {
            vec4 base = texture2D(tDiffuse, vUv);
            gl_FragColor = vec4(base.rgb + rays, base.a);
          } else {
            gl_FragColor = vec4(rays, 1.0);
          }
        }
      `,
      depthTest: false,
      depthWrite: false,
    });

    this.compMat = new THREE.ShaderMaterial({
      uniforms: {
        tBase: { value: null },
        tRays: { value: null },
        uAddRays: { value: 1.0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tBase;
        uniform sampler2D tRays;
        uniform float uAddRays;
        varying vec2 vUv;

        void main() {
          vec4 base = texture2D(tBase, vUv);
          if (uAddRays > 0.5) {
            vec3 rays = texture2D(tRays, vUv).rgb;
            gl_FragColor = vec4(base.rgb + rays, base.a);
          } else {
            gl_FragColor = base;
          }
        }
      `,
      depthTest: false,
      depthWrite: false,
    });

    this.rayQuad = new FullScreenQuad(this.rayMat);
    this.compQuad = new FullScreenQuad(this.compMat);
  }

  public setSize(width: number, height: number): void {
    const hw = Math.max(1, Math.floor(width * 0.5));
    const hh = Math.max(1, Math.floor(height * 0.5));
    if (this.rayRT.width !== hw || this.rayRT.height !== hh) {
      this.rayRT.setSize(hw, hh);
    }
  }

  public render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget
  ): void {
    const target = this.renderToScreen ? null : writeBuffer;

    if (this.uniforms.uStrength.value <= 0.001) {
      this.compMat.uniforms.tBase.value = readBuffer.texture;
      this.compMat.uniforms.uAddRays.value = 0.0;
      renderer.setRenderTarget(target);
      this.compQuad.render(renderer);
      return;
    }

    if (this.halfRes) {
      this.rayMat.uniforms.tDiffuse.value = readBuffer.texture;
      this.rayMat.uniforms.uCompositeBase.value = 0.0;
      renderer.setRenderTarget(this.rayRT);
      this.rayQuad.render(renderer);

      this.compMat.uniforms.tBase.value = readBuffer.texture;
      this.compMat.uniforms.tRays.value = this.rayRT.texture;
      this.compMat.uniforms.uAddRays.value = 1.0;
      renderer.setRenderTarget(target);
      this.compQuad.render(renderer);
    } else {
      this.rayMat.uniforms.tDiffuse.value = readBuffer.texture;
      this.rayMat.uniforms.uCompositeBase.value = 1.0;
      renderer.setRenderTarget(target);
      this.rayQuad.render(renderer);
    }
  }

  public dispose(): void {
    this.rayRT.dispose();
    this.rayMat.dispose();
    this.compMat.dispose();
    this.rayQuad.dispose();
    this.compQuad.dispose();
  }
}
