/**
 * Floor grid without the horizontal banding of THREE.GridHelper.
 *
 * GridHelper draws 1-px GL lines with no filtering. Seen from the
 * mannequin's eye-level camera the far lines crowd together and alias
 * into stripes across the lower half of the frame (shots
 * final-initial-front / -left; hiding the helper removes them, hiding the
 * ground plane or its shadows does not, probe/floor-cmp.png).
 *
 * Here the lines are computed per pixel: width from screen-space
 * derivatives (anti-aliased, ~1 px), faded out where a pixel already spans
 * a large share of a cell (where moiré would start) and with distance from
 * the figure, so the grid is a quiet scale cue near the feet and nothing
 * at the horizon. Sits 0.5 mm above the shadow-receiving ground; it writes
 * no depth, so it cannot z-fight with it or occlude the contact shadow.
 */
import * as THREE from "three";

export const FLOOR_GRID = {
  cellM: 0.5,
  color: 0x3a4a33,
  opacity: 0.55,
  /** Radial fade (m from the figure). */
  fadeStart: 2.0,
  fadeEnd: 5.5,
  /** Fade when one pixel covers this share of a cell (0.5 m → ~2.5 cm a pixel). */
  aliasStart: 0.035,
  aliasEnd: 0.09,
} as const;

/** Line coverage in [0,1] for one axis, given the cell coordinate and its screen derivative. CPU twin of the shader, for tests. */
export function lineCoverage(u: number, du: number): number {
  const f = Math.abs(((u + 0.5) % 1 + 1) % 1 - 0.5); // distance to the nearest line, in cells
  const w = Math.max(du, 1e-6);
  return 1 - Math.min(1, Math.max(0, f / w - 0.5));
}

export function gridFade(dist: number, du: number): number {
  const ss = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  return (1 - ss(FLOOR_GRID.fadeStart, FLOOR_GRID.fadeEnd, dist)) * (1 - ss(FLOOR_GRID.aliasStart, FLOOR_GRID.aliasEnd, du));
}

export function createFloorGrid(size = 40): { mesh: THREE.Mesh; setCenter: (x: number, z: number) => void; dispose: () => void } {
  const uniforms = {
    uCell: { value: FLOOR_GRID.cellM },
    uColor: { value: new THREE.Color(FLOOR_GRID.color) },
    uOpacity: { value: FLOOR_GRID.opacity },
    uCenter: { value: new THREE.Vector2(0, 0) },
    uFade: { value: new THREE.Vector4(FLOOR_GRID.fadeStart, FLOOR_GRID.fadeEnd, FLOOR_GRID.aliasStart, FLOOR_GRID.aliasEnd) },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vWorld;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uCell;
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform vec2 uCenter;
      uniform vec4 uFade;
      varying vec2 vWorld;
      void main() {
        vec2 u = vWorld / uCell;
        vec2 du = max(fwidth(u), vec2(1e-6));
        vec2 f = abs(fract(u + 0.5) - 0.5);
        vec2 cov = 1.0 - clamp(f / du - 0.5, 0.0, 1.0);
        float line = max(cov.x, cov.y);
        float alias = 1.0 - smoothstep(uFade.z, uFade.w, max(du.x, du.y));
        float radial = 1.0 - smoothstep(uFade.x, uFade.y, distance(vWorld, uCenter));
        float a = line * alias * radial * uOpacity;
        if (a < 0.003) discard;
        gl_FragColor = vec4(uColor, a);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.0005;
  mesh.renderOrder = -1;
  mesh.name = "floor-grid";
  return {
    mesh,
    setCenter: (x, z) => uniforms.uCenter.value.set(x, z),
    dispose: () => {
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}
