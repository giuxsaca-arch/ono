import * as THREE from 'three';

const MAX = 9000;
const UP = new THREE.Vector3(0, 1, 0);

// Particelle calcolate interamente nello shader: la CPU scrive solo alla nascita.
class Particles {
  constructor(scene) {
    this.cursor = 0;
    this.geometry = new THREE.BufferGeometry();
    const attribute = (name, size) => {
      const item = new THREE.BufferAttribute(new Float32Array(MAX * size), size);
      item.setUsage(THREE.DynamicDrawUsage);
      this.geometry.setAttribute(name, item);
      return item;
    };
    this.position = attribute('position', 3);
    this.velocity = attribute('velocity', 3);
    this.tint = attribute('tint', 3);
    this.data = attribute('data', 4); // nascita, vita, dimensione, gravità
    this.data.array.fill(-100);
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { time: { value: 0 }, height: { value: 900 } },
      vertexShader: `
        attribute vec3 velocity; attribute vec3 tint; attribute vec4 data;
        uniform float time; uniform float height; varying vec3 vTint; varying float vFade;
        void main() {
          float age = time - data.x;
          float k = age / max(data.y, 0.001);
          vTint = tint; vFade = 1.0 - k;
          float drag = (1.0 - exp(-2.4 * age)) / 2.4;
          vec3 p = position + velocity * drag;
          p.y -= data.w * age * age * 0.5;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = (k < 0.0 || k > 1.0) ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
          gl_PointSize = data.z * height * (0.35 + 0.65 * vFade) / max(0.1, -mv.z);
        }`,
      fragmentShader: `
        varying vec3 vTint; varying float vFade;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = smoothstep(1.0, 0.0, d);
          gl_FragColor = vec4(vTint * (a * a * 1.7 + smoothstep(0.35, 0.0, d)), a * vFade);
        }`,
    });
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
    this.color = new THREE.Color();
    this.time = 0;
  }

  emit(origin, count, { color = '#fff', speed = 4, spread = 1, dir = null, size = 0.12, life = 0.5, gravity = 0, jitter = 0.1 }) {
    this.color.set(color);
    for (let n = 0; n < count; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % MAX;
      const theta = Math.random() * Math.PI * 2;
      const z = Math.random() * 2 - 1;
      const r = Math.sqrt(1 - z * z);
      const v = speed * (0.35 + Math.random() * 0.8);
      const dx = r * Math.cos(theta) * spread + (dir ? dir.x : 0);
      const dy = z * spread + (dir ? dir.y : 0);
      const dz = r * Math.sin(theta) * spread + (dir ? dir.z : 0);
      this.position.setXYZ(i, origin.x + dx * jitter, origin.y + dy * jitter, origin.z + dz * jitter);
      this.velocity.setXYZ(i, dx * v, dy * v, dz * v);
      this.tint.setXYZ(i, this.color.r, this.color.g, this.color.b);
      this.data.setXYZW(i, this.time, life * (0.6 + Math.random() * 0.7), size * (0.5 + Math.random()), gravity);
    }
    this.dirty = true;
  }

  update(time, height) {
    this.time = time;
    this.material.uniforms.time.value = time;
    this.material.uniforms.height.value = height;
    if (this.dirty) {
      for (const item of [this.position, this.velocity, this.tint, this.data]) item.needsUpdate = true;
      this.dirty = false;
    }
  }
}

const energyShader = {
  vertexShader: `
    varying vec2 vUv; varying vec3 vN; varying vec3 vV;
    void main() {
      vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    uniform vec3 color; uniform float time; uniform float power; uniform float scroll;
    varying vec2 vUv; varying vec3 vN; varying vec3 vV;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
    }
    void main() {
      float facing = abs(dot(normalize(vN), normalize(vV)));
      float n = noise(vec2(vUv.x * 9.0, vUv.y * scroll - time * 14.0)) * 0.6 + noise(vec2(vUv.x * 21.0, vUv.y * scroll * 2.3 - time * 23.0)) * 0.4;
      float core = pow(facing, 1.6);
      vec3 c = mix(color, vec3(1.0), core * core * 0.7) * (0.45 + n * 0.75) * (0.75 + core * 0.55);
      gl_FragColor = vec4(c, clamp((0.12 + core) * (0.45 + n * 0.8), 0.0, 1.0) * power);
    }`,
};

export class Beam {
  constructor(scene, color) {
    this.material = new THREE.ShaderMaterial({
      ...energyShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        color: { value: new THREE.Color(color) },
        time: { value: 0 },
        power: { value: 1 },
        scroll: { value: 6 },
      },
    });
    const geometry = new THREE.CylinderGeometry(1, 0.75, 1, 24, 1, true);
    geometry.translate(0, 0.5, 0);
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.head = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), this.material);
    this.tail = new THREE.Mesh(this.head.geometry, this.material);
    this.group = new THREE.Group();
    this.group.add(this.mesh, this.head, this.tail);
    this.group.renderOrder = 4;
    scene.add(this.group);
    this.scene = scene;
  }

  set(from, direction, length, width, time) {
    const w = width * (0.93 + Math.sin(time * 70) * 0.07);
    this.mesh.position.copy(from);
    this.mesh.quaternion.setFromUnitVectors(UP, direction);
    this.mesh.scale.set(w, Math.max(0.01, length), w);
    this.material.uniforms.time.value = time;
    this.material.uniforms.scroll.value = Math.max(2, length * 0.5);
    this.tail.position.copy(from);
    this.tail.scale.setScalar(w * 0.8);
    this.head.position.copy(from).addScaledVector(direction, length);
    this.head.scale.setScalar(w * 1.45);
  }

  dispose() {
    this.scene.remove(this.group);
    this.mesh.geometry.dispose();
    this.head.geometry.dispose();
    this.material.dispose();
  }
}

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.particles = new Particles(scene);
    this.items = [];
    this.time = 0;
    this.shake = 0;
    this.textures = new Map();
    this.ringGeometry = new THREE.RingGeometry(0.93, 1, 72);
    this.sphereGeometry = new THREE.SphereGeometry(1, 24, 16);
    this.segmentGeometry = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true);
    this.segmentGeometry.translate(0, 0.5, 0);
    this.glows = new Map();
    this.flash = new THREE.PointLight('#fff', 0, 26, 1.6);
    scene.add(this.flash);
  }

  glow(color, strength = 2.2) {
    const key = color + strength;
    if (!this.glows.has(key)) {
      this.glows.set(key, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength) }));
    }
    return this.glows.get(key);
  }

  burst(position, options) {
    this.particles.emit(position, options.count ?? 20, options);
  }

  light(position, color, power = 60) {
    this.flash.position.copy(position);
    this.flash.color.set(color);
    this.flash.intensity = Math.max(this.flash.intensity, Math.min(34, power * 0.38));
  }

  add(object, life, step) {
    this.scene.add(object);
    this.items.push({ object, life, age: 0, step });
  }

  fading(color, strength = 1.6) {
    return new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(strength),
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
  }

  ring(position, { color = '#fff', radius = 4, life = 0.4, flat = true, normal = null }) {
    const mesh = new THREE.Mesh(this.ringGeometry, this.fading(color));
    mesh.position.copy(position);
    if (flat) mesh.rotation.x = -Math.PI / 2;
    else if (normal) mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    this.add(mesh, life, (object, k) => {
      object.scale.setScalar(radius * (1 - (1 - k) ** 3) + 0.01);
      object.material.opacity = 1 - k;
    });
  }

  // Bolla d'urto: piena al bordo, vuota al centro.
  shell(color) {
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { color: { value: new THREE.Color(color) }, fade: { value: 1 } },
      vertexShader: energyShader.vertexShader,
      fragmentShader: `
        uniform vec3 color; uniform float fade; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main() {
          float rim = pow(clamp(1.0 - abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0), 2.2);
          gl_FragColor = vec4(color * 1.7, (0.07 + rim * 0.9) * fade);
        }`,
    });
    return material;
  }

  blast(position, { color = '#fff', radius = 3, life = 0.32 }) {
    const mesh = new THREE.Mesh(this.sphereGeometry, this.shell(color));
    mesh.position.copy(position);
    this.add(mesh, life, (object, k) => {
      object.scale.setScalar(radius * (1 - (1 - k) ** 4) + 0.01);
      object.material.uniforms.fade.value = (1 - k) ** 1.5;
    });
    this.light(position, color, 30 * radius);
  }

  bolt(from, to, color, life = 0.09) {
    const group = new THREE.Group();
    const material = this.fading(color, 3);
    const direction = new THREE.Vector3().subVectors(to, from);
    const steps = Math.max(3, Math.round(direction.length() * 1.3));
    let previous = from.clone();
    for (let i = 1; i <= steps; i++) {
      const next = from.clone().addScaledVector(direction, i / steps);
      if (i < steps) next.add(new THREE.Vector3().randomDirection().multiplyScalar(0.34));
      const segment = new THREE.Mesh(this.segmentGeometry, material);
      const span = next.clone().sub(previous);
      const length = span.length();
      segment.position.copy(previous);
      segment.quaternion.setFromUnitVectors(UP, span.normalize());
      segment.scale.set(0.035, length, 0.035);
      group.add(segment);
      previous = next;
    }
    this.add(group, life, (_, k) => {
      material.opacity = 1 - k;
    });
  }

  textTexture(text, color) {
    const key = text + color;
    if (this.textures.has(key)) return this.textures.get(key);
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    const font = "120px 'Dela Gothic One', Impact, sans-serif";
    context.font = font;
    canvas.width = Math.ceil(context.measureText(text).width) + 80;
    canvas.height = 200;
    context.font = font;
    context.textBaseline = 'middle';
    context.textAlign = 'center';
    context.lineJoin = 'round';
    context.lineWidth = 34;
    context.strokeStyle = '#14100c';
    context.strokeText(text, canvas.width / 2, 104);
    context.lineWidth = 14;
    context.strokeStyle = '#fff8e6';
    context.strokeText(text, canvas.width / 2, 104);
    context.fillStyle = color;
    context.fillText(text, canvas.width / 2, 104);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.userData.aspect = canvas.width / canvas.height;
    if (this.textures.size > 160) {
      const [oldest, stale] = this.textures.entries().next().value;
      stale.dispose();
      this.textures.delete(oldest);
    }
    this.textures.set(key, texture);
    return texture;
  }

  word(text, position, { color = '#ffb13b', size = 0.8, life = 0.7, rise = 1.1 } = {}) {
    const texture = this.textTexture(text, color);
    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      rotation: (Math.random() - 0.5) * 0.5,
    });
    const sprite = new THREE.Sprite(material);
    sprite.renderOrder = 20;
    const start = position.clone();
    start.x += (Math.random() - 0.5) * 0.7;
    start.z += (Math.random() - 0.5) * 0.7;
    this.add(sprite, life, (object, k) => {
      const pop = k < 0.12 ? 0.5 + (k / 0.12) * 0.75 : 1.25 - Math.min(1, (k - 0.12) * 5) * 0.25;
      // Leggibile da lontano, mai a tutto schermo da vicino.
      const distance = this.camera ? this.camera.position.distanceTo(start) : 7;
      const fit = size * pop * Math.min(1.7, Math.max(0.35, distance / 9.5));
      object.scale.set(fit * texture.userData.aspect, fit, 1);
      object.position.copy(start);
      object.position.y += rise * k;
      material.opacity = k > 0.65 ? 1 - (k - 0.65) / 0.35 : 1;
    });
  }

  update(dt, height) {
    this.time += dt;
    this.particles.update(this.time, height);
    this.flash.intensity *= Math.exp(-dt * 11);
    this.shake *= Math.exp(-dt * 8);
    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i];
      item.age += dt;
      const k = item.age / item.life;
      if (k >= 1) {
        this.scene.remove(item.object);
        item.object.material?.dispose();
        this.items.splice(i, 1);
      } else item.step(item.object, k);
    }
  }

  clear() {
    for (const item of this.items) this.scene.remove(item.object);
    this.items.length = 0;
  }
}
