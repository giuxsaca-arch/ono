import * as THREE from 'three';

// Lottatore articolato costruito a codice: parti cel-shaded con contorno a inchiostro,
// pose interpolate per giunto e sciarpa simulata.

const gradient = new THREE.DataTexture(new Uint8Array([70, 150, 235, 255]), 4, 1, THREE.RedFormat);
gradient.minFilter = THREE.NearestFilter;
gradient.magFilter = THREE.NearestFilter;
gradient.needsUpdate = true;

const outlineMaterial = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  uniforms: { width: { value: 0.016 } },
  vertexShader: `
    uniform float width;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vec3 n = normalize(normalMatrix * normal);
      mv.xyz += n * width * clamp(-mv.z * 0.16, 0.7, 2.6);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: 'void main() { gl_FragColor = vec4(0.035, 0.027, 0.03, 1.0); }',
});

const auraShader = {
  vertexShader: `
    uniform float time; varying vec2 vUv; varying float vFace;
    void main() {
      vUv = uv; vec3 p = position;
      float h = uv.y;
      // lingue di fuoco: la sagoma si spezza in punte che salgono
      float tongue = sin(atan(position.x, position.z) * 7.0 + time * 5.0) * sin(atan(position.x, position.z) * 4.0 - time * 8.0);
      p.y *= 1.0 + tongue * 0.2 * h;
      p.xz *= 1.0 + sin(h * 9.0 - time * 17.0 + atan(position.x, position.z) * 3.0) * 0.1 * h;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      vec3 n = normalize(normalMatrix * normal);
      vFace = abs(dot(n, normalize(-mv.xyz)));
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    uniform vec3 color; uniform float time; uniform float power; varying vec2 vUv; varying float vFace;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
    }
    void main() {
      float around = abs(vUv.x * 2.0 - 1.0) * 7.0;
      float n = noise(vec2(around * 1.6, vUv.y * 3.4 - time * 4.6)) * 0.65 + noise(vec2(around * 4.0, vUv.y * 8.0 - time * 9.0)) * 0.35;
      float flame = smoothstep(vUv.y * 0.95, vUv.y * 0.95 + 0.28, n + 0.22);
      float face = clamp(vFace, 0.0, 1.0);
      // sfuma sia al bordo (niente guscio di vetro) sia al centro (il lottatore resta leggibile)
      float rim = smoothstep(0.0, 0.35, face) * (1.0 - smoothstep(0.35, 1.0, face) * 0.82);
      float a = flame * rim * power * (0.3 + 0.9 * n) * smoothstep(0.0, 0.16, vUv.y);
      gl_FragColor = vec4(mix(color * vec3(1.0, 0.42, 0.2), color * vec3(1.0, 0.95, 1.4), n) * 1.5, clamp(a, 0.0, 1.0));
    }`,
};

const REST = {
  hips: [0, 0, 0], chest: [0.06, 0, 0], head: [0, 0, 0],
  armL: [0.05, 0, 0.16], armR: [0.05, 0, -0.16], foreL: [-0.3, 0, 0], foreR: [-0.3, 0, 0],
  legL: [0, 0, 0.05], legR: [0, 0, -0.05], shinL: [0.05, 0, 0], shinR: [0.05, 0, 0],
};
const GUARD = {
  ...REST, chest: [0.14, 0.3, 0], head: [-0.06, -0.28, 0],
  armL: [-0.95, 0.25, 0.1], foreL: [-1.45, 0, 0], armR: [-0.6, -0.3, -0.12], foreR: [-1.95, 0, 0],
  legL: [-0.36, 0, 0.12], shinL: [0.42, 0, 0], legR: [0.24, 0, -0.16], shinR: [0.4, 0, 0],
};
const ACTIONS = {
  jabL: { time: 0.17, pose: { chest: [0.2, -0.65, 0], head: [-0.1, 0.55, 0], armL: [-1.55, 0.35, 0], foreL: [-0.03, 0, 0], armR: [-0.5, 0, -0.3], foreR: [-2.1, 0, 0], legL: [-0.65, 0, 0.1], shinL: [0.5, 0, 0], legR: [0.55, 0, -0.1] } },
  jabR: { time: 0.17, pose: { chest: [0.2, 0.75, 0], head: [-0.1, -0.65, 0], armR: [-1.55, -0.35, 0], foreR: [-0.03, 0, 0], armL: [-0.5, 0, 0.3], foreL: [-2.1, 0, 0], legR: [-0.65, 0, -0.1], shinR: [0.5, 0, 0], legL: [0.55, 0, 0.1] } },
  heavy: { time: 0.46, pose: { hips: [-0.1, 0.2, 0], chest: [-0.35, 0.9, 0], head: [-0.2, -0.6, 0], armR: [-2.5, 0, -0.2], foreR: [-0.15, 0, 0], armL: [0.6, 0, 0.5], foreL: [-1.6, 0, 0], legR: [-0.95, 0, 0], shinR: [1.1, 0, 0], legL: [0.45, 0, 0] } },
  shoot: { time: 0.14, pose: { chest: [0, 0.35, 0], head: [0, -0.3, 0], armR: [-1.5, -0.2, 0], foreR: [-0.08, 0, 0], armL: [-1.35, 0.55, 0], foreL: [-0.75, 0, 0] } },
  cast: { time: 0.36, pose: { chest: [0.12, 0, 0], armL: [-1.5, 0.35, 0.1], armR: [-1.5, -0.35, -0.1], foreL: [-0.2, 0, 0], foreR: [-0.2, 0, 0], legL: [-0.4, 0, 0.1], legR: [0.35, 0, -0.1] } },
  sky: { time: 0.5, pose: { chest: [-0.3, 0, 0], head: [-0.4, 0, 0], armL: [-2.9, 0, 0.35], armR: [-2.9, 0, -0.35], foreL: [-0.1, 0, 0], foreR: [-0.1, 0, 0] } },
  burst: { time: 0.6, pose: { chest: [-0.35, 0, 0], head: [-0.5, 0, 0], armL: [-0.4, 0, 1.45], armR: [-0.4, 0, -1.45], foreL: [-0.1, 0, 0], foreR: [-0.1, 0, 0], legL: [-0.1, 0, 0.35], legR: [-0.1, 0, -0.35] } },
  parry: { time: 0.3, pose: { chest: [0.1, 0.2, 0], armL: [-1.35, -0.5, 0], armR: [-1.35, 0.5, 0], foreL: [-1.5, 0, 0], foreR: [-1.5, 0, 0], legL: [-0.4, 0, 0.1], shinL: [0.6, 0, 0], legR: [0.3, 0, -0.1] } },
  hurt: { time: 0.24, pose: { chest: [-0.45, 0.35, 0.1], head: [-0.4, 0.2, 0.2], armL: [0.3, 0, 0.7], armR: [0.2, 0, -0.8], legL: [-0.3, 0, 0.1], shinL: [0.6, 0, 0] } },
};
const STANCES = {
  sxiu: { chest: [0.24, 0, 0], head: [-0.15, 0, 0], armL: [-1.5, -0.32, 0], armR: [-1.5, 0.32, 0], foreL: [-0.06, 0, 0], foreR: [-0.06, 0, 0], legL: [-0.6, 0, 0.12], shinL: [0.7, 0, 0], legR: [0.55, 0, -0.12], shinR: [0.25, 0, 0] },
  charge: { chest: [0.2, 0.95, 0], head: [0, -0.85, 0], armR: [0.1, 0, -0.35], foreR: [-1.35, 0, 0], armL: [-0.55, 0.9, 0], foreL: [-1.15, 0, 0], legL: [-0.65, 0, 0.12], shinL: [0.85, 0, 0], legR: [0.45, 0, -0.15], shinR: [0.4, 0, 0] },
  wow: { chest: [-0.12, 0, 0], head: [-0.3, 0, 0], armL: [0.12, 0, 0.62], armR: [0.12, 0, -0.62], foreL: [-1.15, 0, 0], foreR: [-1.15, 0, 0], legL: [-0.18, 0, 0.32], legR: [-0.18, 0, -0.32], shinL: [0.36, 0, 0], shinR: [0.36, 0, 0] },
  brr: { chest: [0.75, 0, 0], head: [-0.5, 0, 0], armL: [-0.95, 0, 0.12], armR: [-0.95, 0, -0.12], foreL: [0, 0, 0], foreR: [0, 0, 0], legL: [-1.1, 0, 0.2], shinL: [1.5, 0, 0], legR: [-0.5, 0, -0.2], shinR: [1.7, 0, 0], hipsDrop: 0.42 },
  mmm: { chest: [0.02, 0, 0], head: [0.25, 0, 0], armL: [-0.85, 0, -0.12], armR: [-0.85, 0, 0.12], foreL: [-1.5, 0.4, 0], foreR: [-1.5, -0.4, 0], legL: [-1.45, 0, 0.75], shinL: [2.2, 0, 0], legR: [-1.45, 0, -0.75], shinR: [2.2, 0, 0], hipsDrop: 0.3 },
  zzz: { chest: [0.1, 0.3, 0], armL: [-1.6, 0.3, 0.2], armR: [-1.6, -0.3, -0.2], foreL: [-0.1, 0, 0], foreR: [-0.1, 0, 0] },
  iii: { chest: [0.3, 0, 0], head: [-0.35, 0, 0], armL: [0.5, 0, 0.5], armR: [0.5, 0, -0.5], foreL: [-0.5, 0, 0], foreR: [-0.5, 0, 0] },
  fff: { chest: [0.32, 0, 0], head: [-0.2, 0, 0], armL: [-1.25, 0.4, 0], foreL: [-1.7, 0, 0], armR: [0.4, 0, -0.3], foreR: [-0.7, 0, 0] },
  air: { chest: [0.12, 0, 0], armL: [-0.3, 0, 0.95], armR: [-0.3, 0, -0.95], legL: [-0.85, 0, 0.1], shinL: [1.25, 0, 0], legR: [0.15, 0, -0.1], shinR: [0.65, 0, 0] },
  stun: { chest: [0.42, 0, 0.12], head: [0.5, 0, 0.2], armL: [-0.1, 0, 0.15], armR: [-0.1, 0, -0.15], shinL: [0.35, 0, 0], shinR: [0.35, 0, 0] },
  ko: { hips: [-1.5, 0, 0], chest: [-0.05, 0, 0], head: [-0.2, 0.4, 0], armL: [-0.2, 0, 1.2], armR: [-0.3, 0, -1.3], legL: [-0.15, 0, 0.25], shinL: [0.5, 0, 0], hipsDrop: 0.78 },
};

export const LOOKS = {
  player: { skin: '#f0b98d', suit: '#e8452c', trim: '#1f2742', hair: '#221a1c', scarf: '#ffe9c4' },
  net: { skin: '#d79a70', suit: '#2f6fe0', trim: '#121a33', hair: '#f1efe6', scarf: '#ffcf3f' },
  tonfo: { skin: '#c98d63', suit: '#7a5230', trim: '#2b1b10', hair: '#3b2314', scarf: '#e09a3c', bulk: 1.32 },
  zanzara: { skin: '#e9d2ad', suit: '#c9d63c', trim: '#26301a', hair: '#23301c', scarf: '#1f2a17', bulk: 0.86 },
  brontolo: { skin: '#a9764f', suit: '#6c4f8f', trim: '#231738', hair: '#8b8b95', scarf: '#c9b5ff', bulk: 1.2 },
  sirena: { skin: '#f4c9ae', suit: '#1f9d9a', trim: '#0e3140', hair: '#e8539a', scarf: '#ffd9ec', bulk: 0.92 },
  muto: { skin: '#d6d0c8', suit: '#1b1b20', trim: '#4b4b55', hair: '#0c0c0f', scarf: '#d11f2c', mask: true },
  spy: { skin: '#3a3942', suit: '#2a2e38', trim: '#15171d', hair: '#22252e', scarf: '#3c4250', hood: true, bulk: 0.94 },
};

export class Character {
  constructor(scene, look) {
    this.scene = scene;
    this.look = look;
    this.root = new THREE.Group();
    this.joints = {};
    this.materials = [];
    this.geometries = [];
    this.phase = 0;
    this.action = null;
    this.actionTime = 0;
    this.stance = null;
    this.side = false;
    this.power = 0;
    this.time = Math.random() * 10;
    this.opacity = 1;
    this.build();
    scene.add(this.root);
  }

  toon(color) {
    const material = new THREE.MeshToonMaterial({ color, gradientMap: gradient });
    this.materials.push(material);
    return material;
  }

  part(geometry, material, parent, position = [0, 0, 0], rotation = [0, 0, 0], scale = [1, 1, 1]) {
    this.geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...position);
    mesh.rotation.set(...rotation);
    mesh.scale.set(...scale);
    mesh.castShadow = true;
    const outline = new THREE.Mesh(geometry, outlineMaterial);
    outline.userData.outline = true;
    mesh.add(outline);
    parent.add(mesh);
    return mesh;
  }

  joint(name, parent, position) {
    const group = new THREE.Group();
    group.position.set(...position);
    parent.add(group);
    this.joints[name] = group;
    return group;
  }

  build() {
    const { look } = this;
    const bulk = look.bulk || 1;
    const skin = this.toon(look.skin);
    const suit = this.toon(look.suit);
    const trim = this.toon(look.trim);
    this.hairMaterial = this.toon(look.hair);
    this.hairBase = new THREE.Color(look.hair);
    const capsule = (r, l) => new THREE.CapsuleGeometry(r, l, 6, 14);

    const hips = this.joint('hips', this.root, [0, 0.93, 0]);
    this.part(new THREE.SphereGeometry(0.17, 16, 12), suit, hips, [0, 0, 0], [0, 0, 0], [bulk * 1.02, 0.85, bulk * 0.86]);
    this.part(new THREE.TorusGeometry(0.155 * bulk, 0.036, 8, 22), trim, hips, [0, 0.095, 0], [Math.PI / 2, 0, 0], [1.04, 0.86, 1]);
    this.part(new THREE.BoxGeometry(0.055, 0.24, 0.02), trim, hips, [0.07, -0.05, 0.155 * bulk], [-0.15, 0, 0.18]);
    this.part(new THREE.BoxGeometry(0.055, 0.2, 0.02), trim, hips, [0.0, -0.04, 0.16 * bulk], [-0.15, 0, -0.2]);

    const chest = this.joint('chest', hips, [0, 0.12, 0]);
    this.part(new THREE.CylinderGeometry(0.205 * bulk, 0.145 * bulk, 0.4, 18, 1), suit, chest, [0, 0.2, 0], [0, 0, 0], [1, 1, 0.74]);
    this.part(new THREE.SphereGeometry(0.205 * bulk, 18, 12), suit, chest, [0, 0.4, 0], [0, 0, 0], [1, 0.42, 0.74]);
    this.part(new THREE.ConeGeometry(0.085, 0.22, 3), skin, chest, [0, 0.335, 0.128 * bulk], [Math.PI + 0.13, 0, 0], [1, 1, 0.3]);
    this.part(new THREE.CylinderGeometry(0.058, 0.068, 0.12, 12), skin, chest, [0, 0.52, 0]);

    const head = this.joint('head', chest, [0, 0.6, 0]);
    this.part(new THREE.SphereGeometry(0.152, 24, 18), skin, head, [0, 0.1, 0.005], [0, 0, 0], [0.94, 1.08, 0.98]);
    this.part(new THREE.SphereGeometry(0.1, 16, 12), skin, head, [0, 0.0, 0.05], [0, 0, 0], [0.95, 0.72, 0.9]);
    this.face(head, look, trim);
    if (look.hood) {
      this.part(new THREE.SphereGeometry(0.2, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.62), suit, head, [0, 0.1, -0.035], [-0.42, 0, 0], [1, 1.12, 1.05]);
      this.part(new THREE.ConeGeometry(0.36 * bulk, 1.0, 14, 1, true), suit, chest, [0, 0, -0.06], [0.06, 0, 0], [1, 1, 0.8]);
    } else this.hair(head);

    for (const [side, sign] of [['L', 1], ['R', -1]]) {
      const arm = this.joint(`arm${side}`, chest, [sign * 0.225 * bulk, 0.4, 0]);
      this.part(new THREE.SphereGeometry(0.088 * bulk, 14, 10), suit, arm, [0, -0.015, 0]);
      this.part(capsule(0.056 * bulk, 0.17), skin, arm, [0, -0.15, 0]);
      const fore = this.joint(`fore${side}`, arm, [0, -0.28, 0]);
      this.part(capsule(0.05 * bulk, 0.16), skin, fore, [0, -0.11, 0]);
      this.part(new THREE.CylinderGeometry(0.063 * bulk, 0.056 * bulk, 0.13, 14), trim, fore, [0, -0.17, 0]);
      const hand = this.joint(`hand${side}`, fore, [0, -0.285, 0]);
      this.part(new THREE.SphereGeometry(0.07 * bulk, 14, 10), skin, hand, [0, 0, 0], [0, 0, 0], [0.92, 1.05, 1]);
      this.part(new THREE.CapsuleGeometry(0.022, 0.045, 4, 8), skin, hand, [-sign * 0.05, 0.0, 0.045], [0.5, 0, 0]);

      const leg = this.joint(`leg${side}`, hips, [sign * 0.1 * bulk, -0.03, 0]);
      this.part(new THREE.CylinderGeometry(0.105 * bulk, 0.095 * bulk, 0.42, 14), suit, leg, [0, -0.2, 0]);
      const shin = this.joint(`shin${side}`, leg, [0, -0.42, 0]);
      this.part(new THREE.SphereGeometry(0.095 * bulk, 14, 10), suit, shin);
      this.part(new THREE.CylinderGeometry(0.095 * bulk, 0.066 * bulk, 0.3, 14), suit, shin, [0, -0.15, 0]);
      this.part(new THREE.CylinderGeometry(0.058 * bulk, 0.06 * bulk, 0.12, 12), trim, shin, [0, -0.34, 0]);
      this.part(capsule(0.056 * bulk, 0.13), trim, shin, [0, -0.425, 0.05], [Math.PI / 2, 0, 0], [1.05, 1, 0.8]);
    }

    this.buildScarf();
    this.auraMaterial = new THREE.ShaderMaterial({
      ...auraShader,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { time: { value: 0 }, power: { value: 0 }, color: { value: new THREE.Color('#ffc21f') } },
    });
    const outlineCurve = new THREE.SplineCurve([
      [0.5, -0.05], [0.66, 0.25], [0.7, 0.7], [0.62, 1.25], [0.46, 1.8], [0.24, 2.35], [0.02, 2.9],
    ].map(([x, y]) => new THREE.Vector2(x, y)));
    const flame = new THREE.LatheGeometry(outlineCurve.getPoints(30), 56);
    this.geometries.push(flame);
    this.aura = new THREE.Mesh(flame, this.auraMaterial);
    this.aura.visible = false;
    this.aura.renderOrder = 3;
    this.root.add(this.aura);
    this.light = new THREE.PointLight('#ffc21f', 0, 12, 1.8);
    this.light.position.set(0, 2.4, -0.9);
    this.root.add(this.light);

    const orbMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color('#49c8ff').multiplyScalar(2.6) });
    this.materials.push(orbMaterial);
    const orbGeometry = new THREE.SphereGeometry(1, 18, 12);
    this.geometries.push(orbGeometry);
    this.orb = new THREE.Mesh(orbGeometry, orbMaterial);
    this.orb.visible = false;
    this.joints.handR.add(this.orb);
    this.orb.position.set(0.08, -0.05, 0.12);
  }

  face(head, look, trim) {
    const white = new THREE.MeshBasicMaterial({ color: look.hood ? '#ffdf6b' : '#fffaf0' });
    const ink = new THREE.MeshBasicMaterial({ color: '#17110f' });
    this.materials.push(white, ink);
    const eye = new THREE.SphereGeometry(0.03, 12, 8);
    const pupil = new THREE.SphereGeometry(0.014, 10, 8);
    const brow = new THREE.BoxGeometry(0.062, 0.015, 0.012);
    const mouth = new THREE.SphereGeometry(0.03, 14, 10);
    this.geometries.push(eye, pupil, brow, mouth);
    for (const sign of [1, -1]) {
      const eyeball = new THREE.Mesh(eye, white);
      eyeball.position.set(sign * 0.056, 0.095, 0.132);
      eyeball.scale.set(1, 1.15, 0.5);
      const dot = new THREE.Mesh(pupil, ink);
      dot.position.set(sign * 0.052, 0.092, 0.147);
      dot.scale.set(1, 1.35, 0.5);
      const line = new THREE.Mesh(brow, ink);
      line.position.set(sign * 0.058, 0.142, 0.14);
      line.rotation.z = sign * 0.34;
      head.add(eyeball, line);
      if (!look.hood) head.add(dot);
    }
    this.mouth = new THREE.Mesh(mouth, ink);
    this.mouth.position.set(0, 0.0, 0.135);
    this.mouth.scale.set(1, 0.2, 0.4);
    if (look.mask) this.part(new THREE.SphereGeometry(0.115, 16, 12), trim, head, [0, 0.0, 0.05], [0, 0, 0], [1.02, 0.72, 0.95]);
    else if (!look.hood) head.add(this.mouth);
  }

  hair(head) {
    this.part(new THREE.SphereGeometry(0.163, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), this.hairMaterial, head, [0, 0.125, -0.016], [-0.24, 0, 0]);
    const spikes = [
      [0, 0.27, 0.05, 0.55, 0, 0.21], [0.075, 0.25, 0.05, 0.6, -0.5, 0.18], [-0.075, 0.25, 0.05, 0.6, 0.5, 0.18],
      [0, 0.31, -0.05, -0.25, 0, 0.27], [0.1, 0.26, -0.05, -0.15, -0.75, 0.23], [-0.1, 0.26, -0.05, -0.15, 0.75, 0.23],
      [0.05, 0.24, -0.13, -0.95, -0.3, 0.25], [-0.05, 0.24, -0.13, -0.95, 0.3, 0.25],
      [0.12, 0.15, -0.08, -0.7, -1.25, 0.19], [-0.12, 0.15, -0.08, -0.7, 1.25, 0.19], [0, 0.13, -0.16, -1.55, 0, 0.22],
    ];
    for (const [x, y, z, rx, rz, length] of spikes) {
      this.part(new THREE.ConeGeometry(0.062, length, 7), this.hairMaterial, head, [x, y, z], [rx, 0, rz]);
    }
  }

  buildScarf() {
    this.scarfCount = 9;
    this.scarfPoints = Array.from({ length: this.scarfCount }, () => ({ now: new THREE.Vector3(), before: new THREE.Vector3() }));
    this.scarfReady = false;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.scarfCount * 6), 3));
    const index = [];
    for (let i = 0; i < this.scarfCount - 1; i++) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geometry.setIndex(index);
    this.geometries.push(geometry);
    const material = this.toon(this.look.scarf);
    material.side = THREE.DoubleSide;
    this.scarf = new THREE.Mesh(geometry, material);
    this.scarf.frustumCulled = false;
    this.scarf.castShadow = true;
    this.scene.add(this.scarf);
    this.part(new THREE.TorusGeometry(0.093, 0.037, 8, 18), this.toon(this.look.scarf), this.joints.chest, [0, 0.5, 0], [Math.PI / 2 + 0.1, 0, 0]);
  }

  updateScarf(dt) {
    const anchor = this.scarfAnchor || (this.scarfAnchor = new THREE.Vector3());
    anchor.set(0.05, 0.5, -0.1);
    this.joints.chest.localToWorld(anchor);
    const points = this.scarfPoints;
    if (!this.scarfReady || points[0].now.distanceToSquared(anchor) > 9) {
      points.forEach((point, i) => {
        point.now.copy(anchor);
        point.now.y -= i * 0.1;
        point.before.copy(point.now);
      });
      this.scarfReady = true;
    }
    const step = Math.min(dt, 0.033);
    const back = this.scarfBack || (this.scarfBack = new THREE.Vector3());
    back.set(-Math.sin(this.root.rotation.y), 0, -Math.cos(this.root.rotation.y));
    const delta = new THREE.Vector3();
    points[0].now.copy(anchor);
    for (let i = 1; i < points.length; i++) {
      const point = points[i];
      delta.subVectors(point.now, point.before).multiplyScalar(0.93);
      point.before.copy(point.now);
      const flutter = Math.sin(this.time * 7 + i * 0.9) * 2.4;
      point.now.add(delta);
      point.now.x += (back.x * 5 + back.z * flutter) * step * step;
      point.now.z += (back.z * 5 - back.x * flutter) * step * step;
      point.now.y += (-6 + this.power * 15) * step * step;
    }
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 1; i < points.length; i++) {
        delta.subVectors(points[i].now, points[i - 1].now);
        const length = delta.length() || 1e-4;
        delta.multiplyScalar((length - 0.105) / length);
        if (i === 1) points[i].now.sub(delta);
        else {
          points[i].now.addScaledVector(delta, -0.5);
          points[i - 1].now.addScaledVector(delta, 0.5);
        }
      }
    }
    const attribute = this.scarf.geometry.attributes.position;
    for (let i = 0; i < points.length; i++) {
      const p = points[i].now;
      const w = 0.055 + i * 0.006;
      attribute.setXYZ(i * 2, p.x + back.z * w, p.y + 0.02, p.z - back.x * w);
      attribute.setXYZ(i * 2 + 1, p.x - back.z * w, p.y - 0.02, p.z + back.x * w);
    }
    attribute.needsUpdate = true;
    this.scarf.geometry.computeVertexNormals();
  }

  act(name) {
    if (name === 'jab') {
      this.side = !this.side;
      name = this.side ? 'jabR' : 'jabL';
    }
    this.action = ACTIONS[name] ? name : null;
    this.actionTime = 0;
  }

  handPosition(out) {
    return this.joints.handR.getWorldPosition(out);
  }

  // state: {speed, forward, strafe, grounded, stance, combat, aura, charge, speaking, stunned, ko, opacity}
  update(dt, state) {
    this.time += dt;
    this.actionTime += dt;
    if (this.action && this.actionTime > ACTIONS[this.action].time) this.action = null;
    let target = { ...(state.combat ? GUARD : REST) };
    let rate = 15;
    const run = Math.min(1, state.speed / 5);
    if (run > 0.05 && state.grounded) {
      this.phase += dt * (5 + state.speed * 1.25);
      const swing = Math.sin(this.phase) * 0.95 * run * (state.forward < -0.3 ? -0.7 : 1);
      const lift = (offset) => Math.max(0, Math.sin(this.phase + offset)) * 1.3 * run;
      target.legL = [-swing, 0, 0.05];
      target.legR = [swing, 0, -0.05];
      target.shinL = [0.25 + lift(-2.2), 0, 0];
      target.shinR = [0.25 + lift(0.95), 0, 0];
      target.chest = [0.16 + run * 0.2, state.combat ? 0.15 : 0, -state.strafe * 0.14];
      if (!state.combat) {
        target.armL = [swing * 0.9, 0, 0.16];
        target.armR = [-swing * 0.9, 0, -0.16];
        target.foreL = [-1.25, 0, 0];
        target.foreR = [-1.25, 0, 0];
      }
      rate = 22;
    }
    let drop = 0;
    const stance = state.ko ? 'ko' : state.stunned ? 'stun' : state.stance || (state.grounded ? null : 'air');
    if (stance && STANCES[stance]) {
      target = { ...target, ...STANCES[stance] };
      drop = STANCES[stance].hipsDrop || 0;
      rate = 24;
    }
    if (this.action && !state.ko) {
      target = { ...target, ...ACTIONS[this.action].pose };
      rate = this.action === 'heavy' ? 38 : 60;
      drop = 0;
    }
    const k = 1 - Math.exp(-dt * rate);
    for (const [name, joint] of Object.entries(this.joints)) {
      const [x, y, z] = target[name] || [0, 0, 0];
      joint.rotation.x += (x - joint.rotation.x) * k;
      joint.rotation.y += (y - joint.rotation.y) * k;
      joint.rotation.z += (z - joint.rotation.z) * k;
    }
    const breathe = Math.sin(this.time * 2.6) * 0.012;
    const bounce = run > 0.05 && state.grounded ? Math.abs(Math.sin(this.phase)) * 0.05 * run : 0;
    const tremble = stance === 'brr' || stance === 'wow' ? Math.sin(this.time * 95) * 0.008 : 0;
    const float = stance === 'mmm' ? 0.12 + Math.sin(this.time * 2) * 0.05 : 0;
    const hips = this.joints.hips;
    hips.position.y += (0.9 - drop + bounce + breathe + float - hips.position.y) * k;
    hips.position.x = tremble;

    const open = state.speaking || 0;
    this.mouth.scale.y += (0.2 + open * 1.25 - this.mouth.scale.y) * (1 - Math.exp(-dt * 40));

    this.power += ((state.aura || 0) - this.power) * (1 - Math.exp(-dt * 9));
    this.auraMaterial.uniforms.time.value = this.time;
    this.auraMaterial.uniforms.power.value = this.power;
    this.aura.visible = this.power > 0.02;
    const swell = 0.85 + this.power * 0.3 + Math.sin(this.time * 31) * 0.02;
    this.aura.scale.set(swell, swell * 0.92, swell);
    this.light.intensity = this.power * 5;
    const gold = Character.gold || (Character.gold = new THREE.Color('#ffd84a'));
    const shine = Math.min(1, this.power * 1.4);
    this.hairMaterial.color.copy(this.hairBase).lerp(gold, shine);
    this.hairMaterial.emissive.copy(gold).multiplyScalar(shine * 0.32);

    const charge = state.charge || 0;
    this.orb.visible = charge > 0.02;
    if (this.orb.visible) this.orb.scale.setScalar(0.04 + charge * 0.16 + Math.sin(this.time * 60) * 0.008);

    this.setOpacity(state.opacity ?? 1);
    this.root.updateMatrixWorld(true);
    this.updateScarf(dt);
  }

  setOpacity(value) {
    if (Math.abs(value - this.opacity) < 0.01) return;
    this.opacity = value;
    const solid = value > 0.98;
    for (const material of this.materials) {
      material.transparent = !solid;
      material.opacity = value;
      material.needsUpdate = true;
    }
    this.root.traverse((object) => {
      if (object.userData.outline) object.visible = value > 0.5;
      else if (object.isMesh) object.castShadow = value > 0.5;
    });
  }

  dispose() {
    this.scene.remove(this.root, this.scarf);
    this.geometries.forEach((geometry) => geometry.dispose());
    this.materials.forEach((material) => material.dispose());
    this.auraMaterial.dispose();
  }
}
