import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const VILLAGE = new THREE.Vector3(0, 0, 92);
const FOREST_RADIUS = 112;
const ARENA_RADIUS = 25;

function randomizer(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HEIGHT_GLSL = `
  uniform float flatRadius; uniform float hill;
  float groundHeight(vec2 p) {
    float m = smoothstep(flatRadius, flatRadius + 24.0, length(p)) * hill;
    return m * (sin(p.x * 0.052) * cos(p.y * 0.044) * 1.7 + sin(p.x * 0.11 + p.y * 0.07) * 0.55);
  }`;

const NOISE_GLSL = `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) { return noise(p) * 0.5 + noise(p * 2.1) * 0.27 + noise(p * 4.7) * 0.15 + noise(p * 11.0) * 0.08; }`;

const MOODS = {
  forest: {
    flat: 13, hill: 1, fog: ['#16333d', 0.0185], top: '#081523', horizon: '#2d5a62', glow: '#b9e6ff',
    sun: ['#a9d4ff', 2.5], sunDirection: [-0.42, 0.72, -0.5], sky: ['#6fa5b5', '#1b2a1d', 1.35],
    disc: 0.9988, stars: 1, exposure: 1.12, ground: ['#223522', '#3c4a29', '#4a3b2a'], leaf: '#a9d3b4',
  },
  arena: {
    flat: 60, hill: 1, fog: ['#c9775a', 0.0085], top: '#37406e', horizon: '#ffb072', glow: '#ffe1a6',
    sun: ['#ffc58a', 3.6], sunDirection: [0.62, 0.42, -0.62], sky: ['#c79bb0', '#5b4436', 1.5],
    disc: 0.9972, stars: 0, exposure: 1.0, ground: ['#6b5a34', '#7f7440', '#8a6845'], leaf: '#ffe0b8',
  },
};

export class World {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.group = null;
    this.trees = [];
    this.uniforms = {
      time: { value: 0 },
      focus: { value: new THREE.Vector3() },
      flatRadius: { value: 13 },
      hill: { value: 1 },
    };
    this.sun = new THREE.DirectionalLight('#fff', 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const camera = this.sun.shadow.camera;
    camera.left = -30;
    camera.right = 30;
    camera.top = 30;
    camera.bottom = -30;
    camera.far = 140;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.04;
    this.ambient = new THREE.HemisphereLight('#fff', '#222', 1);
    scene.add(this.sun, this.sun.target, this.ambient);
    this.lastLod = new THREE.Vector3(1e9, 0, 0);
  }

  async load() {
    const { scene } = await new GLTFLoader().loadAsync('assets/vegetation.glb');
    this.models = {};
    scene.traverse((object) => {
      if (object.isMesh) this.models[object.name] = object.geometry;
      if (object.isMesh && !this.leafMap) this.leafMap = object.material.map;
    });
    this.leafMap.anisotropy = 4;
    this.leafMaterial = this.foliage(false);
    this.grassMaterial = this.foliage(true);
  }

  foliage(grass) {
    const material = new THREE.MeshStandardMaterial({
      map: this.leafMap,
      alphaTest: 0.38,
      side: THREE.DoubleSide,
      roughness: 0.95,
    });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
        uniform float time; uniform vec3 focus; varying float vNear; ${grass ? HEIGHT_GLSL : ''}`);
      const place = grass
        ? `
          vec2 cell = vec2(instanceMatrix[3].x, instanceMatrix[3].z);
          vec2 around = mod(cell - focus.xz + 30.0, 60.0) - 30.0;
          vec2 spot = around + focus.xz;
          float fade = 1.0 - smoothstep(23.0, 29.5, length(around));
          fade *= smoothstep(flatRadius * 0.55, flatRadius * 0.95, length(spot) + sin(spot.x * 1.3) + cos(spot.y * 1.7));
          transformed *= fade;
          float bend = max(0.0, transformed.y) * 0.5;
          float gust = sin(time * 1.9 + spot.x * 0.35 + spot.y * 0.27) + sin(time * 3.7 + spot.x) * 0.35;
          transformed.xz += gust * bend * 0.5;
          vec4 mvPosition = vec4(mat3(instanceMatrix) * transformed, 1.0);
          mvPosition.xyz += vec3(spot.x, groundHeight(spot), spot.y);
          vNear = 10.0;
          mvPosition = modelViewMatrix * mvPosition;`
        : `
          vec4 mvPosition = instanceMatrix * vec4(transformed, 1.0);
          float sway = max(0.0, transformed.y - 1.5) * 0.011;
          mvPosition.x += sin(time * 0.9 + mvPosition.z * 0.2) * sway + sin(time * 2.6 + mvPosition.x * 1.3 + mvPosition.y) * sway * 0.35;
          mvPosition.z += cos(time * 0.75 + mvPosition.x * 0.2) * sway;
          vNear = distance(mvPosition.xyz, cameraPosition);
          mvPosition = modelViewMatrix * mvPosition;`;
      shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `${place}
        gl_Position = projectionMatrix * mvPosition;`);
      if (grass) {
        shader.vertexShader = shader.vertexShader.replace('#include <worldpos_vertex>',
          'vec4 worldPosition = vec4(mat3(instanceMatrix) * transformed + vec3(spot.x, groundHeight(spot), spot.y), 1.0);');
      }
      // Le chiome davanti alla camera si dissolvono con un retino, senza mai coprire l'azione.
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vNear;')
        .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
          float dither = fract(dot(floor(gl_FragCoord.xy), vec2(0.7548777, 0.5698403)));
          if (vNear < 2.0 + dither * 4.5) discard;`);
    };
    material.customProgramCacheKey = () => (grass ? 'grass' : 'leaf');
    return material;
  }

  height(x, z) {
    const flat = this.uniforms.flatRadius.value;
    const t = Math.min(1, Math.max(0, (Math.hypot(x, z) - flat) / 24));
    const m = t * t * (3 - 2 * t) * this.uniforms.hill.value;
    return m * (Math.sin(x * 0.052) * Math.cos(z * 0.044) * 1.7 + Math.sin(x * 0.11 + z * 0.07) * 0.55);
  }

  build(kind) {
    if (this.kind === kind) return;
    if (this.group) {
      this.scene.remove(this.group);
      this.group.traverse((object) => {
        if (object.userData.own) {
          object.geometry?.dispose();
          object.material?.dispose();
        }
        if (object.isInstancedMesh) object.dispose();
      });
    }
    this.kind = kind;
    const mood = MOODS[kind];
    this.mood = mood;
    this.radius = kind === 'forest' ? FOREST_RADIUS - 8 : ARENA_RADIUS - 1;
    this.group = new THREE.Group();
    this.scene.add(this.group);
    this.uniforms.flatRadius.value = mood.flat;
    this.uniforms.hill.value = mood.hill;
    this.scene.fog = new THREE.FogExp2(mood.fog[0], mood.fog[1]);
    this.renderer.toneMappingExposure = mood.exposure;
    this.sun.color.set(mood.sun[0]);
    this.sun.intensity = mood.sun[1];
    this.direction = new THREE.Vector3(...mood.sunDirection).normalize();
    this.ambient.color.set(mood.sky[0]);
    this.ambient.groundColor.set(mood.sky[1]);
    this.ambient.intensity = mood.sky[2];
    this.leafMaterial.color.set(mood.leaf);
    this.grassMaterial.color.set(mood.leaf);
    this.buildSky(mood);
    this.buildGround(mood);
    this.trees = [];
    if (kind === 'forest') this.buildForest();
    else this.buildArena();
    this.buildInstances();
    this.lastLod.set(1e9, 0, 0);
  }

  own(geometry, material) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.userData.own = true;
    return mesh;
  }

  buildSky(mood) {
    const sky = this.own(new THREE.SphereGeometry(400, 32, 20), new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        top: { value: new THREE.Color(mood.top) },
        horizon: { value: new THREE.Color(mood.horizon) },
        fogColor: { value: new THREE.Color(mood.fog[0]) },
        glow: { value: new THREE.Color(mood.glow) },
        direction: { value: this.direction },
        disc: { value: mood.disc },
        stars: { value: mood.stars },
        time: this.uniforms.time,
      },
      vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        uniform vec3 top, horizon, fogColor, glow, direction; uniform float disc, stars, time; varying vec3 vD;
        ${NOISE_GLSL}
        void main() {
          vec3 d = normalize(vD);
          vec3 c = mix(horizon, top, pow(clamp(d.y * 1.5, 0.0, 1.0), 0.6));
          float clouds = smoothstep(0.45, 0.8, fbm(d.xz / (abs(d.y) + 0.22) * 1.4 + time * 0.006)) * smoothstep(0.02, 0.3, d.y);
          c = mix(c, mix(horizon, glow, 0.35), clouds * 0.42);
          float s = max(0.0, dot(d, direction));
          c += glow * (pow(s, 24.0) * 0.3 + pow(s, 300.0) * 0.5);
          c = mix(c, glow * 2.2, smoothstep(disc, disc + 0.0004, s));
          vec2 grid = d.xz / (d.y + 0.35) * 46.0;
          vec2 cell = floor(grid);
          float dotted = smoothstep(0.11, 0.02, length(fract(grid) - 0.5));
          c += stars * dotted * step(0.93, hash(cell)) * smoothstep(0.1, 0.45, d.y) * (0.55 + 0.45 * sin(time * 2.0 + hash(cell + 3.0) * 40.0)) * (1.0 - clouds) * 0.9;
          c = mix(fogColor, c, smoothstep(-0.03, 0.2, d.y));
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    sky.renderOrder = -10;
    this.sky = sky;
    this.group.add(sky);
  }

  buildGround(mood) {
    const geometry = new THREE.PlaneGeometry(330, 330, 160, 160);
    geometry.rotateX(-Math.PI / 2);
    const position = geometry.attributes.position;
    for (let i = 0; i < position.count; i++) position.setY(i, this.height(position.getX(i), position.getZ(i)));
    geometry.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({ roughness: 1 });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.moss = { value: new THREE.Color(mood.ground[0]) };
      shader.uniforms.dry = { value: new THREE.Color(mood.ground[1]) };
      shader.uniforms.earth = { value: new THREE.Color(mood.ground[2]) };
      shader.uniforms.flatRadius = this.uniforms.flatRadius;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vGround;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = position.xz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec2 vGround; uniform vec3 moss, dry, earth; uniform float flatRadius; ${NOISE_GLSL}`)
        .replace('#include <color_fragment>', `
          float big = fbm(vGround * 0.11);
          float fine = fbm(vGround * 1.9);
          float path = 1.0 - smoothstep(flatRadius * 0.55, flatRadius * 0.95, length(vGround) + (big - 0.5) * 9.0);
          vec3 soil = mix(moss, dry, smoothstep(0.35, 0.65, big));
          soil = mix(soil, earth, max(path, smoothstep(0.56, 0.75, fbm(vGround * 0.3 + 9.0)) * 0.7));
          diffuseColor.rgb = soil * (0.62 + fine * 0.8);`);
    };
    const ground = this.own(geometry, material);
    ground.receiveShadow = true;
    this.group.add(ground);
  }

  buildForest() {
    const random = randomizer(7);
    const taken = [];
    const free = (x, z, gap) => taken.every((t) => (t[0] - x) ** 2 + (t[1] - z) ** 2 > (gap + t[2]) ** 2);
    const scatter = (type, count, gap, scale, trunk, minimum) => {
      for (let tries = 0, made = 0; made < count && tries < count * 14; tries++) {
        const angle = random() * Math.PI * 2;
        const r = minimum + Math.sqrt(random()) * (FOREST_RADIUS + 18 - minimum);
        const x = Math.cos(angle) * r;
        const z = Math.sin(angle) * r;
        if (Math.hypot(x - VILLAGE.x, z - VILLAGE.z) < 13 || !free(x, z, gap)) continue;
        if (gap > 0) taken.push([x, z, gap]);
        this.trees.push({ type, x, z, rotation: random() * 6.28, scale: scale[0] + random() * (scale[1] - scale[0]), trunk });
        made++;
      }
    };
    scatter('Pine', 330, 2.0, [0.85, 1.35], 0.38, 17);
    scatter('Broadleaf', 230, 1.7, [0.75, 1.3], 0.34, 15);
    scatter('Cypress', 70, 1.0, [0.7, 1.15], 0.6, 20);
    scatter('Shrub', 620, 0, [0.6, 1.5], 0, 12);

    const random2 = randomizer(21);
    const rock = new THREE.MeshStandardMaterial({ color: '#5a6a66', roughness: 1, flatShading: true });
    this.rocks = [];
    for (let i = 0; i < 46; i++) {
      const angle = random2() * 6.28;
      const r = 13 + random2() * 88;
      const size = 0.4 + random2() ** 2 * 1.8;
      const geometry = new THREE.IcosahedronGeometry(size, 1);
      const p = geometry.attributes.position;
      for (let k = 0; k < p.count; k++) {
        const n = 0.82 + 0.3 * Math.abs(Math.sin(p.getX(k) * 5.1 + i) * Math.cos(p.getZ(k) * 4.3 - i));
        p.setXYZ(k, p.getX(k) * n, p.getY(k) * n * 0.75, p.getZ(k) * n);
      }
      geometry.computeVertexNormals();
      const mesh = this.own(geometry, rock);
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;
      mesh.position.set(x, this.height(x, z) + size * 0.15, z);
      mesh.rotation.y = random2() * 6;
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
      if (size > 0.8) this.trees.push({ type: null, x, z, trunk: size * 0.85 });
    }
    this.buildVillage();
    this.buildFireflies('#c9ff8a', 260, 70);
  }

  buildVillage() {
    const wall = new THREE.MeshStandardMaterial({ color: '#8a7358', roughness: 1 });
    const roof = new THREE.MeshStandardMaterial({ color: '#3a2a26', roughness: 1, flatShading: true });
    const lit = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffb24d').multiplyScalar(2.4) });
    for (const [dx, dz, turn, size] of [[-6, 3, 0.3, 1], [1, 7, -0.1, 1.2], [8, 2, -0.6, 0.9]]) {
      const hut = new THREE.Group();
      const body = this.own(new THREE.BoxGeometry(4.4, 2.6, 3.8), wall);
      body.position.y = 1.3;
      const cover = this.own(new THREE.ConeGeometry(3.9, 2.4, 4), roof);
      cover.position.y = 3.75;
      cover.rotation.y = Math.PI / 4;
      const glass = this.own(new THREE.PlaneGeometry(0.8, 0.8), lit);
      glass.position.set(1.0, 1.5, -1.92);
      glass.rotation.y = Math.PI;
      const door = this.own(new THREE.PlaneGeometry(0.9, 1.8), roof);
      door.position.set(-0.8, 0.9, -1.92);
      door.rotation.y = Math.PI;
      body.castShadow = cover.castShadow = true;
      hut.add(body, cover, glass, door);
      const x = VILLAGE.x + dx;
      const z = VILLAGE.z + dz;
      hut.position.set(x, this.height(x, z) - 0.1, z);
      hut.rotation.y = turn;
      hut.scale.setScalar(size);
      this.group.add(hut);
      this.trees.push({ type: null, x, z, trunk: 2.7 * size });
    }
    const lamp = new THREE.PointLight('#ffa54a', 90, 34, 1.7);
    lamp.position.set(VILLAGE.x, this.height(VILLAGE.x, VILLAGE.z) + 3.4, VILLAGE.z - 2);
    this.group.add(lamp);
  }

  buildFireflies(color, count, spread) {
    const random = randomizer(5);
    const geometry = new THREE.BufferGeometry();
    const position = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const x = (random() - 0.5) * 2 * spread;
      const z = (random() - 0.5) * 2 * spread;
      position.set([x, this.height(x, z) + 0.5 + random() * 2.6, z], i * 3);
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    const points = new THREE.Points(geometry, new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { time: this.uniforms.time, color: { value: new THREE.Color(color) } },
      vertexShader: `
        uniform float time; varying float vA;
        void main() {
          vec3 p = position; float s = position.x * 7.3 + position.z * 3.1;
          p += vec3(sin(time * 0.6 + s), sin(time * 0.9 + s * 1.7) * 0.5, cos(time * 0.5 + s * 0.6)) * 0.9;
          vA = pow(0.5 + 0.5 * sin(time * 1.7 + s), 3.0);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = 62.0 / max(1.0, -mv.z); gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: 'uniform vec3 color; varying float vA; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; float a = pow(max(0.0, 1.0 - d), 2.0); gl_FragColor = vec4(color * 1.9, a * vA); }',
    }));
    points.userData.own = true;
    points.frustumCulled = false;
    this.group.add(points);
  }

  buildArena() {
    const stone = new THREE.MeshStandardMaterial({ color: '#c8ab8b', roughness: 0.92 });
    stone.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vStone;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvStone = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vStone; ${NOISE_GLSL}`)
        .replace('#include <color_fragment>', `
          float r = length(vStone.xz); float turn = atan(vStone.z, vStone.x) / 6.2831853;
          float ring = floor(r / 2.4); float slabs = max(6.0, ring * 6.0);
          vec2 slab = vec2(fract(r / 2.4), fract(turn * slabs + mod(ring, 2.0) * 0.5));
          float gap = min(min(slab.x, 1.0 - slab.x) * 2.4, min(slab.y, 1.0 - slab.y) * 6.2831853 * r / slabs);
          float tone = hash(vec2(ring, floor(turn * slabs + mod(ring, 2.0) * 0.5)));
          diffuseColor.rgb *= (0.76 + tone * 0.26) * (0.75 + fbm(vStone.xz * 1.6) * 0.5);
          diffuseColor.rgb *= mix(0.38, 1.0, smoothstep(0.02, 0.075, gap));
          float emblem = smoothstep(0.13, 0.07, abs(r - 6.0)) + smoothstep(0.1, 0.05, abs(r - 5.55)) + smoothstep(0.12, 0.06, abs(r - 22.6));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.09, 0.05), clamp(emblem, 0.0, 1.0) * 0.8);`);
    };
    const floor = this.own(new THREE.CylinderGeometry(ARENA_RADIUS, ARENA_RADIUS + 1.2, 1.2, 96), stone);
    floor.position.y = -0.595;
    floor.receiveShadow = true;
    this.group.add(floor);

    const pillar = new THREE.MeshStandardMaterial({ color: '#a98568', roughness: 1, flatShading: true });
    const flame = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff9a35').multiplyScalar(2.8) });
    this.flames = [];
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2;
      const x = Math.cos(angle) * (ARENA_RADIUS + 2.6);
      const z = Math.sin(angle) * (ARENA_RADIUS + 2.6);
      const tall = i % 3 === 0 ? 5.6 : 3.1;
      const mesh = this.own(new THREE.CylinderGeometry(0.42, 0.72, tall, 6), pillar);
      mesh.position.set(x, tall / 2 - 0.3, z);
      mesh.rotation.y = angle;
      mesh.castShadow = true;
      this.group.add(mesh);
      const fire = this.own(new THREE.ConeGeometry(0.28, 0.85, 7), flame);
      fire.position.set(x, tall + 0.1, z);
      this.group.add(fire);
      this.flames.push(fire);
    }
    const random = randomizer(33);
    for (let i = 0; i < 46; i++) {
      const angle = (i / 46) * Math.PI * 2 + random() * 0.04;
      const r = ARENA_RADIUS + 8 + (i % 2) * 5;
      this.trees.push({ type: 'Cypress', x: Math.cos(angle) * r, z: Math.sin(angle) * r, rotation: random() * 6, scale: 0.9 + random() * 0.5, trunk: 0 });
    }
    for (let i = 0; i < 240; i++) {
      const angle = random() * 6.28;
      const r = ARENA_RADIUS + 20 + random() * 80;
      const type = random() < 0.6 ? 'Pine' : 'Broadleaf';
      this.trees.push({ type, x: Math.cos(angle) * r, z: Math.sin(angle) * r, rotation: random() * 6, scale: 0.9 + random() * 0.6, trunk: 0 });
    }
    for (let i = 0; i < 90; i++) {
      const angle = random() * 6.28;
      const r = ARENA_RADIUS + 3.5 + random() * 12;
      this.trees.push({ type: 'Shrub', x: Math.cos(angle) * r, z: Math.sin(angle) * r, rotation: random() * 6, scale: 0.7 + random() * 0.8, trunk: 0 });
    }
    this.buildFireflies('#ffcf7a', 160, 30);
  }

  buildInstances() {
    this.instances = {};
    const tint = new THREE.Color();
    const dummy = new THREE.Object3D();
    const random = randomizer(3);
    for (const tree of this.trees) {
      if (!tree.type) continue;
      dummy.position.set(tree.x, this.height(tree.x, tree.z) - 0.05, tree.z);
      dummy.rotation.set(0, tree.rotation, 0);
      dummy.scale.setScalar(tree.scale);
      dummy.updateMatrix();
      tree.matrix = dummy.matrix.clone();
      tree.tint = tint.setHSL(0.18 + random() * 0.16, 0.25 + random() * 0.3, 0.62 + random() * 0.26).clone();
    }
    for (const type of ['Pine', 'Broadleaf', 'Cypress', 'Shrub']) {
      const count = this.trees.filter((tree) => tree.type === type).length;
      if (!count) continue;
      for (const level of [0, 1]) {
        const mesh = new THREE.InstancedMesh(this.models[`${type}_LOD${level}`], this.leafMaterial, count);
        mesh.frustumCulled = false;
        mesh.castShadow = level === 0;
        mesh.receiveShadow = true;
        mesh.setColorAt(0, tint);
        this.instances[type + level] = mesh;
        this.group.add(mesh);
      }
    }
    const blades = 15000;
    const grass = new THREE.InstancedMesh(this.models.Grass_LOD0, this.grassMaterial, blades);
    for (let i = 0; i < blades; i++) {
      dummy.position.set(random() * 60, 0, random() * 60);
      dummy.rotation.set(0, random() * 6.28, 0);
      dummy.scale.setScalar(1.0 + random() * 1.35);
      dummy.updateMatrix();
      grass.setMatrixAt(i, dummy.matrix);
      grass.setColorAt(i, tint.setHSL(0.2 + random() * 0.1, 0.35, 0.55 + random() * 0.3));
    }
    grass.frustumCulled = false;
    grass.receiveShadow = true;
    this.group.add(grass);
  }

  updateLod(center) {
    if (this.lastLod.distanceToSquared(center) < 9) return;
    this.lastLod.copy(center);
    const counts = {};
    for (const tree of this.trees) {
      if (!tree.type) continue;
      const near = (tree.x - center.x) ** 2 + (tree.z - center.z) ** 2 < (tree.type === 'Shrub' ? 484 : 1500);
      const key = tree.type + (near ? 0 : 1);
      const index = counts[key] || 0;
      counts[key] = index + 1;
      this.instances[key].setMatrixAt(index, tree.matrix);
      this.instances[key].setColorAt(index, tree.tint);
    }
    for (const [key, mesh] of Object.entries(this.instances)) {
      mesh.count = counts[key] || 0;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }
  }

  // Tronchi, massi e confini.
  collide(position, radius) {
    for (const tree of this.trees) {
      if (!tree.trunk) continue;
      const dx = position.x - tree.x;
      const dz = position.z - tree.z;
      const reach = tree.trunk * (tree.scale || 1) + radius;
      const d2 = dx * dx + dz * dz;
      if (d2 < reach * reach && d2 > 1e-6) {
        const d = Math.sqrt(d2);
        position.x = tree.x + (dx / d) * reach;
        position.z = tree.z + (dz / d) * reach;
      }
    }
    const r = Math.hypot(position.x, position.z);
    if (r > this.radius) {
      position.x *= this.radius / r;
      position.z *= this.radius / r;
    }
  }

  update(dt, focus) {
    if (!this.group) return;
    this.uniforms.time.value += dt;
    this.uniforms.focus.value.copy(focus);
    this.sky.position.copy(focus);
    const snap = 1.5;
    this.sun.target.position.set(Math.round(focus.x / snap) * snap, 0, Math.round(focus.z / snap) * snap);
    this.sun.position.copy(this.sun.target.position).addScaledVector(this.direction, 70);
    this.updateLod(focus);
    if (this.kind === 'arena') {
      this.flames.forEach((fire, i) => {
        const t = this.uniforms.time.value * 11 + i * 2;
        fire.scale.set(1 + Math.sin(t) * 0.14, 1 + Math.sin(t * 1.7) * 0.22, 1 + Math.cos(t) * 0.14);
      });
    }
  }
}
