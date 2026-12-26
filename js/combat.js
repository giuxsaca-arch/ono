import * as THREE from 'three';
import { Character, LOOKS } from './character.js';
import { Beam } from './fx.js';
import { power } from './powers.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const FORWARD = V(0, 0, 1);
const DOWN = V(0, -1, 0);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const SUSTAINED_SPEED = { sxiu: 0.22, wow: 0.35, brr: 0.45, mmm: 0, zzz: 0.6, iii: 0.55, fff: 0.6 };
const PROJECTILES = {
  bullet: new THREE.CapsuleGeometry(0.045, 0.42, 3, 6).rotateX(Math.PI / 2),
  laser: new THREE.CapsuleGeometry(0.05, 2.1, 3, 8).rotateX(Math.PI / 2),
  orb: new THREE.SphereGeometry(0.34, 18, 12),
  rock: new THREE.IcosahedronGeometry(0.42, 0),
  blade: new THREE.TorusGeometry(0.42, 0.05, 5, 18, Math.PI * 0.9).rotateZ(Math.PI * 0.05).rotateX(Math.PI / 2),
  shard: new THREE.ConeGeometry(0.11, 0.85, 5).rotateX(Math.PI / 2),
  hawk: new THREE.ConeGeometry(0.2, 0.9, 4).rotateX(Math.PI / 2).scale(3.2, 0.5, 1),
  snake: new THREE.SphereGeometry(0.2, 12, 8),
};

export class Body {
  constructor(options) {
    Object.assign(this, {
      name: '', team: 0, authority: true, radius: 0.42, height: 1.75, maxHp: 100, ki: 100, damage: 1, weight: 1,
    }, options);
    this.hp = this.maxHp;
    this.pos = options.pos ? options.pos.clone() : V();
    this.vel = V();
    this.push = V();
    this.yaw = options.yaw || 0;
    this.aim = V(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    this.move = V();
    this.leaked = options.leaked || new Set();
    this.target = null;
    this.alive = true;
    this.grounded = true;
    this.stun = this.slow = this.burn = this.invis = this.parry = this.parryWait = this.invuln = 0;
    this.auraPower = 0;
    this.combo = this.comboTimer = 0;
    this.chargeLevel = 0;
    this.sustain = null;
    this.speaking = 0;
    this.glide = 0;
    this.kiDelay = 0;
    this.burnTick = 0;
  }

  chest(out = V()) {
    return out.copy(this.pos).setY(this.pos.y + this.height * 0.68);
  }
}

export class Fighter extends Body {
  constructor(scene, options) {
    super(options);
    this.body = new Character(scene, LOOKS[options.look || 'player']);
    if (LOOKS[options.look]?.bulk) this.radius *= LOOKS[options.look].bulk;
    this.lastPos = this.pos.clone();
    this.speed = 0;
  }

  render(dt, combat) {
    const forwardX = Math.sin(this.yaw);
    const forwardZ = Math.cos(this.yaw);
    const mx = this.move.x;
    const mz = this.move.z;
    this.speed += (Math.hypot(this.vel.x, this.vel.z) - this.speed) * Math.min(1, dt * 14);
    this.body.root.position.copy(this.pos);
    this.body.root.rotation.y = this.yaw;
    this.speaking *= Math.exp(-dt * 9);
    const hidden = this.invis > 0;
    this.body.update(dt, {
      speed: this.speed,
      forward: mx * forwardX + mz * forwardZ,
      strafe: mx * forwardZ - mz * forwardX,
      grounded: this.grounded,
      combat,
      stance: this.sustain?.id || (this.chargeLevel > 0.05 ? 'charge' : null),
      aura: Math.max(this.auraPower * 0.75, this.sustain?.id === 'wow' ? 0.65 + (this.sustain.loud || 0) * 0.5 : 0),
      charge: this.chargeLevel,
      speaking: this.speaking,
      stunned: this.stun > 0,
      ko: !this.alive,
      opacity: hidden ? (this.local ? 0.3 : 0.05) : 1,
    });
  }

  dispose() {
    this.body.dispose();
  }
}

export class Dummy extends Body {
  constructor(scene, pos) {
    super({ pos, name: 'Fantoccio', team: 9, maxHp: 120, radius: 0.4, weight: 0 });
    this.scene = scene;
    this.home = pos.clone();
    this.isDummy = true;
    this.root = new THREE.Group();
    const straw = new THREE.MeshStandardMaterial({ color: '#c9a55a', roughness: 1 });
    const wood = new THREE.MeshStandardMaterial({ color: '#6b4a30', roughness: 1 });
    const rope = new THREE.MeshStandardMaterial({ color: '#b8332a', roughness: 1 });
    this.disposables = [straw, wood, rope];
    const add = (geometry, material, x, y, z, rz = 0) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.rotation.z = rz;
      mesh.castShadow = mesh.receiveShadow = true;
      this.disposables.push(geometry);
      this.root.add(mesh);
    };
    add(new THREE.CylinderGeometry(0.07, 0.09, 1.2, 8), wood, 0, 0.5, 0);
    add(new THREE.CylinderGeometry(0.27, 0.23, 0.75, 12), straw, 0, 1.1, 0);
    add(new THREE.SphereGeometry(0.2, 12, 10), straw, 0, 1.66, 0);
    add(new THREE.CylinderGeometry(0.075, 0.075, 1.3, 8), straw, 0, 1.3, 0, Math.PI / 2);
    for (const y of [0.85, 1.35]) add(new THREE.TorusGeometry(0.265, 0.03, 6, 18).rotateX(Math.PI / 2), rope, 0, y, 0);
    this.tilt = V();
    this.tiltVelocity = V();
    scene.add(this.root);
  }

  knocked(direction, strength) {
    this.tiltVelocity.x += direction.z * strength;
    this.tiltVelocity.z -= direction.x * strength;
  }

  render(dt) {
    this.tiltVelocity.addScaledVector(this.tilt, -90 * dt).multiplyScalar(Math.exp(-dt * 5));
    this.tilt.addScaledVector(this.tiltVelocity, dt);
    this.tilt.clampLength(0, 1.2);
    this.root.rotation.set(this.tilt.x, 0, this.tilt.z);
    this.root.position.copy(this.pos);
    this.hp = Math.min(this.maxHp, this.hp + dt * 14);
    this.ki = 100;
  }

  dispose() {
    this.scene.remove(this.root);
    this.disposables.forEach((item) => item.dispose());
  }
}

export class Combat {
  constructor({ scene, fx, sfx, world }) {
    Object.assign(this, { scene, fx, sfx, world });
    this.entities = [];
    this.shots = [];
    this.tasks = [];
    this.time = 0;
    this.freeze = 0;
    this.clash = null;
    this.onHit = () => {};
    this.onKo = () => {};
    this.onLowKi = () => {};
  }

  add(entity) {
    this.entities.push(entity);
    return entity;
  }

  remove(entity) {
    this.stop(entity);
    this.entities = this.entities.filter((other) => other !== entity);
    for (const other of this.entities) if (other.target === entity) other.target = null;
    entity.dispose();
  }

  clear() {
    for (const entity of [...this.entities]) this.remove(entity);
    this.reset();
  }

  reset() {
    for (const shot of this.shots) this.scene.remove(shot.mesh);
    for (const task of this.tasks) task.end?.();
    this.shots.length = 0;
    this.tasks.length = 0;
    this.clash = null;
  }

  foes(owner) {
    return this.entities.filter((other) => other !== owner && other.alive && other.team !== owner.team);
  }

  // Bersaglio: quello agganciato, altrimenti il più vicino al centro dello sguardo.
  pick(owner, range = 40, cone = 0.55) {
    if (owner.target?.alive && owner.target.invis <= 0 && owner.pos.distanceTo(owner.target.pos) < range) return owner.target;
    let best = null;
    let score = -1e9;
    const to = V();
    for (const foe of this.foes(owner)) {
      if (foe.invis > 0) continue;
      to.subVectors(foe.pos, owner.pos).setY(0);
      const distance = to.length();
      if (distance > range) continue;
      const facing = to.dot(V(owner.aim.x, 0, owner.aim.z).normalize()) / (distance || 1);
      if (facing < cone && distance > 3) continue;
      const value = facing * 12 - distance * 0.35;
      if (value > score) {
        score = value;
        best = foe;
      }
    }
    return best;
  }

  aimAt(owner, target, from) {
    if (target) return target.chest().sub(from).normalize();
    return owner.aim.clone().normalize();
  }

  muzzle(owner) {
    return owner.chest().add(V(Math.sin(owner.yaw), 0, Math.cos(owner.yaw)).multiplyScalar(0.55));
  }

  face(owner, target) {
    if (!target) {
      owner.yaw = Math.atan2(owner.aim.x, owner.aim.z);
      return;
    }
    owner.yaw = Math.atan2(target.pos.x - owner.pos.x, target.pos.z - owner.pos.z);
  }

  strength(owner, loud = 0.6) {
    return owner.damage * (0.75 + loud * 0.5) * (1 + owner.auraPower * 0.4);
  }

  hit(target, { dmg, owner, id, from, push = 0, lift = 0, stun = 0, slow = 0, burn = 0, drain = 0, color = '#ffb13b', quiet = false, word }) {
    if (!target.alive || target.invuln > 0) return false;
    const chest = target.chest();
    const direction = V().subVectors(target.pos, from || owner.pos).setY(0);
    if (direction.lengthSq() < 1e-4) direction.set(Math.sin(owner.yaw), 0, Math.cos(owner.yaw));
    direction.normalize();
    if (target.parry > 0) {
      this.fx.word('TK!', chest.setY(chest.y + 0.7), { color: '#ffffff', size: 1.0 });
      this.fx.ring(target.chest(), { color: '#ffffff', radius: 1.8, flat: false, normal: direction });
      this.sfx.play('parry');
      this.freeze = Math.max(this.freeze, 0.07);
      target.ki = Math.min(100, target.ki + 14);
      if (owner.authority && owner.pos.distanceTo(target.pos) < 4) owner.stun = Math.max(owner.stun, 0.55);
      return 'parry';
    }
    let amount = dmg * (1 - target.auraPower * 0.3);
    if (target.leaked.has(id)) amount *= 0.65;
    if (target.sustain?.id === 'wow') amount *= 0.75;
    if (target.authority) {
      target.hp -= amount;
      target.push.addScaledVector(direction, push * target.weight);
      if (lift * target.weight) {
        target.vel.y = Math.max(target.vel.y, lift);
        target.grounded = false;
      }
      target.stun = Math.max(target.stun, stun);
      target.slow = Math.max(target.slow, slow);
      target.burn = Math.max(target.burn, burn);
      if (drain) {
        target.ki = Math.max(0, target.ki - drain);
        owner.ki = Math.min(100, owner.ki + drain * 0.7);
      }
      if ((dmg > 6 || stun > 0.2) && target.sustain && target.sustain.id !== 'wow') this.stop(target, true);
    }
    target.invis = 0;
    target.knocked?.(direction, 2 + dmg * 0.35);
    if (!quiet) {
      target.body?.act('hurt');
      this.fx.burst(chest, { count: Math.min(46, 9 + dmg * 1.6), color, speed: 5 + dmg * 0.18, size: 0.13, life: 0.42, gravity: 7 });
      this.freeze = Math.max(this.freeze, Math.min(0.085, 0.012 + dmg * 0.0032));
      if (target.local || owner.local) this.fx.shake = Math.max(this.fx.shake, Math.min(0.5, dmg * 0.017));
    }
    if (word) this.fx.word(word, target.chest().setY(target.pos.y + 1.9), { color, size: 0.7 + Math.min(0.9, dmg * 0.03) });
    this.onHit({ target, owner, amount, id });
    if (target.authority && target.hp <= 0) this.ko(target, owner);
    return true;
  }

  ko(target, owner) {
    if (target.isDummy) {
      target.hp = target.maxHp;
      this.fx.burst(target.chest(), { count: 60, color: '#e6c169', speed: 7, size: 0.16, life: 0.9, gravity: 9 });
      return;
    }
    if (!target.alive) return;
    this.stop(target);
    target.hp = 0;
    target.alive = false;
    this.freeze = 0.22;
    this.fx.blast(target.chest(), { color: '#fff1c9', radius: 3.4, life: 0.45 });
    this.sfx.play('heavy');
    this.onKo(target, owner);
  }

  area(owner, center, radius, options, { height = 3.5 } = {}) {
    let count = 0;
    for (const foe of this.foes(owner)) {
      const flat = Math.hypot(foe.pos.x - center.x, foe.pos.z - center.z);
      if (flat < radius + foe.radius && Math.abs(foe.pos.y - center.y) < height) {
        const falloff = 1 - 0.45 * clamp(flat / radius, 0, 1);
        if (this.hit(foe, { ...options, owner, from: center, dmg: options.dmg * falloff })) count++;
      }
    }
    return count;
  }

  pay(owner, cost) {
    if (!owner.authority) return true;
    if (owner.ki < cost) {
      this.onLowKi(owner);
      return false;
    }
    owner.ki -= cost;
    if (cost > 0) owner.kiDelay = 0.7;
    return true;
  }

  // Prepara i parametri di un lancio (mira, destinazione): gli stessi viaggiano in rete.
  prepare(owner, id, loud) {
    const target = this.pick(owner, id === 'zium' ? 30 : 48);
    const from = this.muzzle(owner);
    const direction = this.aimAt(owner, target, from);
    const point = target ? target.pos.clone() : owner.pos.clone().addScaledVector(V(owner.aim.x, 0, owner.aim.z).normalize(), 9);
    if (id === 'zium') {
      if (target) {
        const behind = V().subVectors(target.pos, owner.pos).setY(0).normalize();
        point.copy(target.pos).addScaledVector(behind, 1.7);
      } else {
        const way = owner.move.lengthSq() > 0.01 ? owner.move.clone() : V(owner.aim.x, 0, owner.aim.z);
        point.copy(owner.pos).addScaledVector(way.normalize(), 10);
      }
      this.world.collide(point, owner.radius);
      point.y = this.world.height(point.x, point.z);
    }
    return {
      loud,
      d: direction.toArray().map((x) => +x.toFixed(3)),
      p: point.toArray().map((x) => +x.toFixed(2)),
      s: Math.floor(Math.random() * 1e6),
    };
  }

  cast(owner, id, params) {
    const spec = power(id);
    if (!spec || !owner.alive || (owner.authority && owner.stun > 0)) return false;
    if (id === 'tk' && owner.parryWait > 0) return false;
    if (!this.pay(owner, spec.cost)) return false;
    const { loud = 0.6 } = params;
    const direction = V().fromArray(params.d);
    const point = V().fromArray(params.p);
    const target = this.pick(owner, 48);
    const strength = this.strength(owner, loud);
    const { fx, sfx } = this;
    const chest = owner.chest();
    const above = chest.clone().setY(owner.pos.y + 2.25);
    if (!['shh', 'mmm', 'tk'].includes(id)) owner.invis = 0;
    owner.speaking = 1;
    owner.chargeLevel = 0;
    if (id !== 'zium') this.face(owner, target);
    const from = this.muzzle(owner);

    switch (id) {
      case 'pa': case 'paam': {
        const heavy = id === 'paam';
        owner.combo = owner.comboTimer > 0 ? owner.combo + 1 : 1;
        owner.comboTimer = 1.25;
        owner.body?.act(heavy ? 'heavy' : 'jab');
        sfx.play('swing', heavy ? 2 : 1);
        const reach = heavy ? 3.5 : 2.7;
        const prey = this.pick(owner, heavy ? 10 : 7.5, 0.3);
        if (prey && owner.authority) {
          const gap = prey.pos.distanceTo(owner.pos) - 1.15;
          if (gap > 0.1) owner.push.addScaledVector(V().subVectors(prey.pos, owner.pos).setY(0).normalize(), Math.min(heavy ? 26 : 17, gap * 9));
        }
        this.later(prey && prey.pos.distanceTo(owner.pos) > reach ? 0.09 : heavy ? 0.05 : 0.02, () => {
          if (!prey?.alive || prey.pos.distanceTo(owner.pos) > reach || Math.abs(prey.pos.y - owner.pos.y) > 2.4) return;
          const combo = Math.min(owner.combo, 12);
          const landed = this.hit(prey, {
            owner, id,
            dmg: (heavy ? 11 + combo * 1.5 : 3.6 + combo * 0.22) * strength,
            push: heavy ? 17 : 1.6, lift: heavy ? 6.5 : 0, stun: heavy ? 0.4 : 0.09,
            color: spec.color,
            word: heavy ? 'PAAAMMM!' : ['PA!', 'PA!', 'PAM!'][combo % 3],
          });
          if (landed !== true) return;
          sfx.play(heavy ? 'heavy' : 'hit', heavy ? 1 : 0.6 + combo * 0.03);
          if (heavy) {
            fx.blast(prey.chest(), { color: spec.color, radius: 1.6 });
            fx.ring(prey.chest(), { color: '#ffb46b', radius: 2.3, flat: false, normal: direction, life: 0.28 });
          }
        });
        break;
      }
      case 'ts': {
        owner.body?.act('shoot');
        sfx.play('shot', 0.8 + loud * 0.4);
        const wobble = V().randomDirection().multiplyScalar(0.022);
        this.shoot(owner, { id, pos: from, dir: direction.clone().add(wobble), speed: 58, dmg: 2.5 * strength, life: 0.9, shape: 'bullet', color: spec.color, word: 'TS' });
        fx.burst(from, { count: 6, color: spec.color, dir: direction, spread: 0.25, speed: 9, size: 0.1, life: 0.12 });
        fx.light(from, spec.color, 14);
        break;
      }
      case 'piu':
        owner.body?.act('shoot');
        sfx.play('laser');
        this.shoot(owner, { id, pos: from, dir: direction, speed: 74, dmg: 6.5 * strength, life: 0.8, shape: 'laser', color: spec.color, word: 'PIU!', homing: 1.5 });
        break;
      case 'zium': {
        sfx.play('blink');
        fx.burst(chest, { count: 40, color: spec.color, speed: 5, size: 0.14, life: 0.4 });
        fx.ring(chest, { color: spec.color, radius: 1.7, flat: false, normal: direction, life: 0.25 });
        fx.word('ZIUM', above, { color: spec.color, size: 0.75, life: 0.5 });
        owner.pos.copy(point);
        owner.vel.set(0, 0, 0);
        owner.push.set(0, 0, 0);
        owner.invuln = 0.2;
        this.face(owner, target);
        fx.burst(owner.chest(), { count: 40, color: spec.color, speed: 4, size: 0.14, life: 0.45 });
        fx.light(owner.chest(), spec.color, 40);
        break;
      }
      case 'boom':
        owner.body?.act('burst');
        sfx.play('cast');
        this.shoot(owner, {
          id, pos: from, dir: direction.clone().add(V(0, 0.18, 0)), speed: 19, dmg: 21 * strength, life: 2.2, shape: 'orb', size: 1.5,
          color: spec.color, gravity: 5, homing: 1.6, blast: 4.6, push: 13, lift: 6, word: 'BOOOM!',
        });
        break;
      case 'wiip':
        sfx.play('jump');
        fx.ring(owner.pos.clone().setY(owner.pos.y + 0.06), { color: spec.color, radius: 2.6 });
        fx.burst(owner.pos, { count: 40, color: spec.color, dir: V(0, 1, 0), spread: 0.4, speed: 6, life: 0.6 });
        fx.word('WIIIP', above, { color: spec.color, size: 0.7 });
        if (owner.authority) {
          owner.vel.y = 13.5;
          owner.grounded = false;
          owner.glide = 1.8;
          owner.push.addScaledVector(owner.move, 7);
        }
        break;
      case 'aaa':
        owner.body?.act('burst');
        sfx.play('boom');
        fx.word('AAAAAH!', above, { color: '#ffdf80', size: 1.7, life: 1 });
        fx.blast(chest, { color: spec.color, radius: 9.5, life: 0.5 });
        fx.ring(owner.pos.clone().setY(owner.pos.y + 0.1), { color: '#fff', radius: 12, life: 0.6 });
        fx.shake = 0.6;
        this.area(owner, owner.pos, 9.5, { id, dmg: 27 * strength, push: 20, lift: 8, stun: 0.5, color: spec.color });
        break;
      case 'sss':
        owner.body?.act('cast');
        sfx.play('cast');
        fx.word('SSSS', above, { color: spec.color, size: 0.7 });
        this.shoot(owner, { id, pos: owner.pos.clone().add(V(0, 0.35, 0)).addScaledVector(direction, 0.8), dir: direction, speed: 11, dmg: 8 * strength, life: 4, shape: 'snake', color: spec.color, homing: 5, slither: true, burn: 3.5, size: 1.3, word: 'SSS!' });
        break;
      case 'shh':
        owner.invis = 5;
        sfx.play('ice');
        fx.burst(chest, { count: 50, color: spec.color, speed: 2, size: 0.2, life: 0.8 });
        break;
      case 'tk':
        owner.parry = 0.34;
        owner.parryWait = 0.6;
        owner.body?.act('parry');
        fx.ring(from, { color: '#ffffff', radius: 0.9, flat: false, normal: direction, life: 0.2 });
        break;
      case 'fiu':
        owner.body?.act('sky');
        sfx.play('laser', 0.5);
        fx.word('FIUUU', above, { color: spec.color, size: 0.7 });
        this.later(0.35, () => {
          const start = (target?.alive ? target.pos.clone() : point).add(V(-direction.x * 7, 13, -direction.z * 7));
          const dive = (target?.alive ? target.chest() : point.clone()).sub(start).normalize();
          this.shoot(owner, { id, pos: start, dir: dive, speed: 30, dmg: 15 * strength, life: 2, shape: 'hawk', color: spec.color, homing: 6, push: 7, lift: 4, size: 1.2, word: 'FIU!' });
        });
        break;
      default:
        this.castGenerated(owner, id, spec, { direction, point, target, strength, from, above, seed: params.s });
    }
    return true;
  }

  castGenerated(owner, id, spec, { direction, point, target, strength, from, above, seed }) {
    const { fx, sfx } = this;
    const { effect, scale, color } = spec;
    const base = { id, color, ...effect };
    const place = target?.alive ? target.pos.clone() : point;
    let n = seed || 1;
    const random = () => (n = (n * 16807) % 2147483647) / 2147483647;
    fx.word(spec.verso.split(' ')[0].toUpperCase(), above, { color, size: 0.75 });
    sfx.play(id[0] === 'S' ? 'ice' : 'cast');
    owner.body?.act(['pioggia', 'meteora', 'colonna'].includes(spec.form) ? 'sky' : ['anello', 'onda'].includes(spec.form) ? 'burst' : 'cast');
    const flat = V(direction.x, 0, direction.z).normalize();

    if (spec.form === 'lame') {
      const count = scale > 1 ? 7 : 3;
      for (let i = 0; i < count; i++) {
        const angle = (i - (count - 1) / 2) * 0.13;
        this.shoot(owner, { ...base, pos: from, dir: direction.clone().applyAxisAngle(V(0, 1, 0), angle), speed: 30, dmg: 4.4 * strength, life: 1.2, shape: 'blade' });
      }
    } else if (spec.form === 'pioggia') {
      const count = Math.round(9 * scale);
      for (let i = 0; i < count; i++) {
        const offset = V((random() - 0.5) * 5.5 * scale, 11 + random() * 3, (random() - 0.5) * 5.5 * scale);
        this.later(0.18 + i * 0.055, () => this.shoot(owner, { ...base, pos: place.clone().add(offset), dir: DOWN.clone(), speed: 27, dmg: 4 * strength, life: 1, shape: 'shard', size: 1.2 }));
      }
      fx.ring(place.clone().setY(place.y + 0.08), { color, radius: 3 * scale, life: 0.7 });
    } else if (spec.form === 'falce') {
      this.shoot(owner, { ...base, pos: from, dir: direction, speed: 24, dmg: 8 * strength * scale, life: 1.9, shape: 'blade', size: 2 * scale, boomerang: true, pierce: true });
    } else if (spec.form === 'onda') {
      const start = owner.pos.clone();
      const seen = new Set();
      this.task(0.75, (k) => {
        const at = start.clone().addScaledVector(flat, 1 + k * 15 * scale);
        at.y = this.world.height(at.x, at.z);
        const side = V(flat.z, 0, -flat.x);
        for (let i = -3; i <= 3; i++) fx.burst(at.clone().addScaledVector(side, i * 0.42 * scale), { count: 2, color, dir: V(0, 1, 0), spread: 0.35, speed: 5, size: 0.24, life: 0.45, gravity: 6 });
        for (const foe of this.foes(owner)) {
          if (!seen.has(foe) && foe.pos.distanceTo(at) < 1.9 * scale) {
            seen.add(foe);
            this.hit(foe, { ...base, owner, dmg: 13 * strength * scale, push: 9 + (effect.push || 0), lift: 5, from: start });
          }
        }
      });
    } else if (spec.form === 'colonna') {
      place.y = this.world.height(place.x, place.z);
      fx.ring(place.clone().setY(place.y + 0.08), { color, radius: 2 * scale, life: 0.45 });
      this.later(0.42, () => {
        const beam = new Beam(this.scene, color);
        this.task(0.45, (k) => beam.set(place, V(0, 1, 0), 9, 1.2 * scale * Math.sin(Math.PI * Math.min(1, k * 1.15 + 0.1)), this.time), () => beam.dispose());
        fx.light(place, color, 90);
        fx.shake = Math.max(fx.shake, 0.25);
        sfx.play('boom', 0.6);
        this.area(owner, place, 1.9 * scale, { ...base, dmg: 17 * strength * scale, lift: 9 }, { height: 8 });
      });
    } else if (spec.form === 'anello') {
      const center = owner.pos.clone();
      const seen = new Set();
      sfx.play('boom', 0.4);
      fx.ring(center.clone().setY(center.y + 0.7), { color, radius: 7.5 * scale, life: 0.5 });
      fx.ring(center.clone().setY(center.y + 0.15), { color: '#fff', radius: 7 * scale, life: 0.55 });
      this.task(0.45, (k) => {
        for (const foe of this.foes(owner)) {
          if (!seen.has(foe) && foe.pos.distanceTo(center) < k * 7.5 * scale) {
            seen.add(foe);
            this.hit(foe, { ...base, owner, dmg: 11 * strength * scale, push: 9 + (effect.push || 0), lift: 3, from: center });
          }
        }
      });
    } else if (spec.form === 'sfera') {
      this.shoot(owner, { ...base, pos: from, dir: direction, speed: 13, dmg: 13 * strength * scale, life: 3.4, shape: 'orb', size: 1.25 * scale, homing: 3.4, blast: 2 * scale });
    } else if (spec.form === 'meteora') {
      const start = place.clone().add(V(-flat.x * 9, 20, -flat.z * 9));
      fx.ring(place.clone().setY(place.y + 0.08), { color, radius: 3.4 * scale, life: 0.8 });
      this.shoot(owner, { ...base, pos: start, dir: place.clone().sub(start).normalize(), speed: 29, dmg: 17 * strength * scale, life: 2, shape: 'rock', size: 2.4 * scale, blast: 3.4 * scale, push: 12, lift: 6, word: 'BAAAM!' });
    } else if (spec.form === 'vortice') {
      const center = place.clone();
      center.y = this.world.height(center.x, center.z);
      let tick = 0;
      this.task(2.1 * scale, (k, dt) => {
        tick -= dt;
        for (let i = 0; i < 4; i++) {
          const angle = this.time * 9 + (i * Math.PI) / 2;
          const r = 0.5 + ((this.time * 3 + i * 0.37) % 1) * 2.6 * scale;
          fx.burst(center.clone().add(V(Math.cos(angle) * r, r * 0.8, Math.sin(angle) * r)), { count: 2, color, dir: V(-Math.sin(angle), 0.4, Math.cos(angle)), spread: 0.1, speed: 5, size: 0.17, life: 0.4 });
        }
        for (const foe of this.foes(owner)) {
          const pull = V().subVectors(center, foe.pos).setY(0);
          const distance = pull.length();
          if (distance > 5 * scale) continue;
          if (foe.authority) foe.push.addScaledVector(pull.normalize(), dt * 42 * foe.weight);
          if (tick <= 0) this.hit(foe, { ...base, owner, dmg: 2.7 * strength, push: 0, from: center, stun: (effect.stun || 0) * 0.3, drain: (effect.drain || 0) * 0.25, quiet: k > 0.1 });
        }
        if (tick <= 0) tick = 0.24;
      });
    }
  }

  charge(owner, milliseconds) {
    owner.chargeLevel = clamp(milliseconds / 900, 0, 1);
    if (milliseconds > 0) {
      owner.chargeKept = owner.chargeLevel;
      owner.chargeAt = this.time;
    }
  }

  start(owner, id, params) {
    const spec = power(id);
    if (!spec || !owner.alive || (owner.authority && owner.stun > 0)) return false;
    if (owner.sustain) this.stop(owner);
    if (!this.pay(owner, spec.cost)) return false;
    if (id !== 'mmm' && id !== 'wow') owner.invis = 0;
    const charged = this.time - (owner.chargeAt ?? -9) < 0.4 ? owner.chargeKept : 0;
    owner.chargeLevel = 0;
    owner.sustain = { id, loud: params.loud ?? 0.6, age: 0, tick: 0, charged, color: spec.color };
    const target = this.pick(owner, 48);
    this.face(owner, target);
    owner.sustain.dir = V().fromArray(params.d);
    this.sfx.loop(owner, id);
    if (id === 'sxiu') {
      owner.sustain.beam = new Beam(this.scene, spec.color);
      this.sfx.play('heavy', 0.7);
      this.fx.shake = Math.max(this.fx.shake, 0.22);
      this.fx.ring(this.muzzle(owner), { color: '#fff', radius: 2.4, flat: false, normal: owner.sustain.dir });
    }
    const label = { sxiu: 'SXIUUUWWW', wow: 'WOWOWOW', brr: 'BRRRRR', mmm: 'MMMM', zzz: 'ZZZZZ', iii: 'IIIIII!', fff: 'FFFFF' }[id];
    this.fx.word(label, owner.chest().setY(owner.pos.y + 2.3), { color: spec.color, size: 0.95, life: 0.9 });
    return true;
  }

  hold(owner, loud) {
    if (!owner.sustain) return;
    owner.sustain.loud += (loud - owner.sustain.loud) * 0.4;
    owner.speaking = 0.4 + loud;
    this.sfx.level(owner, loud);
  }

  stop(owner, broken = false) {
    const sustain = owner.sustain;
    if (!sustain) return;
    sustain.beam?.dispose();
    owner.sustain = null;
    this.sfx.end(owner);
    if (this.clash && (this.clash.a === owner || this.clash.b === owner)) this.clash = null;
    if (broken) this.fx.word('!?', owner.chest().setY(owner.pos.y + 2.2), { color: '#ffffff', size: 0.6 });
    owner.onBroken?.(broken);
  }

  sustainStep(owner, dt) {
    const s = owner.sustain;
    const spec = power(s.id);
    const { fx } = this;
    s.age += dt;
    s.tick -= dt;
    if (owner.authority && spec.drain) {
      owner.ki -= spec.drain * dt * (s.id === 'sxiu' ? 0.7 + s.loud * 0.6 : 1);
      owner.kiDelay = 0.7;
      if (owner.ki <= 0) {
        owner.ki = 0;
        this.onLowKi(owner);
        this.stop(owner);
        return;
      }
    }
    const strength = this.strength(owner, s.loud);
    const chest = owner.chest();
    const target = this.pick(owner, 48, 0.2);
    const tick = s.tick <= 0;
    const flat = V(owner.aim.x, 0, owner.aim.z).normalize();

    if (s.id === 'sxiu') {
      const from = this.muzzle(owner);
      const wanted = this.aimAt(owner, target, from);
      s.dir.lerp(wanted, 1 - Math.exp(-dt * 5)).normalize();
      owner.yaw = Math.atan2(s.dir.x, s.dir.z);
      const width = (0.24 + s.loud * 0.3) * (1 + s.charged * 0.6) * Math.min(1, s.age * 9);
      let length = Math.min(46, s.age * 95);
      let struck = null;
      const clashing = this.clash && (this.clash.a === owner || this.clash.b === owner);
      if (clashing) {
        const share = this.clash.a === owner ? this.clash.k : 1 - this.clash.k;
        length = this.clash.length * share;
      } else {
        for (const foe of this.foes(owner)) {
          const to = foe.chest().sub(from);
          const along = to.dot(s.dir);
          if (along < 0 || along > length) continue;
          if (to.addScaledVector(s.dir, -along).length() < foe.radius + width + 0.15) {
            length = along;
            struck = foe;
          }
        }
        const ground = from.y + s.dir.y * length - this.world.height(from.x + s.dir.x * length, from.z + s.dir.z * length);
        if (ground < 0 && s.dir.y < -0.01) length = Math.min(length, (from.y - this.world.height(from.x, from.z)) / -s.dir.y);
      }
      s.length = length;
      s.beam.set(from, s.dir, length, width, this.time);
      const end = from.clone().addScaledVector(s.dir, length);
      fx.burst(end, { count: 5, color: s.color, speed: 9, size: 0.18, life: 0.3 });
      fx.burst(from, { count: 2, color: '#fff', speed: 4, size: 0.12, life: 0.2 });
      fx.light(end, s.color, 45);
      if (owner.local || target?.local) fx.shake = Math.max(fx.shake, 0.07 + s.loud * 0.08);
      if (tick) {
        s.tick = 0.1;
        if (struck) this.hit(struck, { owner, id: s.id, dmg: (1.7 + s.charged * 0.9) * strength * (0.7 + s.loud * 0.7), push: 2.4, from, color: s.color, quiet: true });
        if (struck?.body) struck.body.act('hurt');
      }
    } else if (s.id === 'wow') {
      if (owner.authority) owner.ki = Math.min(100, owner.ki + (20 + s.loud * 16) * dt);
      owner.auraPower = Math.min(1, owner.auraPower + dt * (0.22 + s.loud * 0.22));
      fx.burst(owner.pos, { count: 3, color: s.color, dir: V(0, 1, 0), spread: 0.55, speed: 3.6, size: 0.12, life: 0.7, jitter: 0.8 });
      if (tick) {
        s.tick = 0.42;
        fx.ring(owner.pos.clone().setY(owner.pos.y + 0.07), { color: s.color, radius: 2.4 + s.loud * 1.6, life: 0.45 });
      }
    } else if (s.id === 'brr') {
      fx.shake = Math.max(fx.shake, 0.1 + s.loud * 0.09);
      if (tick) {
        s.tick = 0.2;
        const radius = 6 + s.loud * 2.5;
        fx.ring(owner.pos.clone().setY(owner.pos.y + 0.1), { color: s.color, radius, life: 0.4 });
        for (let i = 0; i < 9; i++) {
          const angle = Math.random() * 6.28;
          const r = Math.random() * radius;
          fx.burst(owner.pos.clone().add(V(Math.cos(angle) * r, 0.1, Math.sin(angle) * r)), { count: 3, color: s.color, dir: V(0, 1, 0), spread: 0.3, speed: 6, size: 0.17, life: 0.5, gravity: 14 });
        }
        for (const foe of this.foes(owner)) {
          if (foe.grounded && foe.pos.distanceTo(owner.pos) < radius) this.hit(foe, { owner, id: s.id, dmg: 2.5 * strength, slow: 0.4, lift: 2.4, color: s.color, quiet: Math.random() < 0.5 });
        }
      }
    } else if (s.id === 'mmm') {
      if (owner.authority) owner.hp = Math.min(owner.maxHp, owner.hp + 6.5 * dt);
      fx.burst(owner.pos, { count: 1, color: s.color, dir: V(0, 1, 0), spread: 0.5, speed: 1.6, size: 0.16, life: 1.1, jitter: 1 });
      if (tick) {
        s.tick = 0.7;
        fx.ring(owner.pos.clone().setY(owner.pos.y + 0.07), { color: s.color, radius: 1.9, life: 0.8 });
      }
    } else if (s.id === 'zzz') {
      this.face(owner, target);
      const near = target && target.pos.distanceTo(owner.pos) < 13;
      if (tick) {
        s.tick = 0.075;
        const from = this.muzzle(owner);
        const end = near ? target.chest() : from.clone().addScaledVector(owner.aim, 5).add(V().randomDirection());
        fx.bolt(from, end, s.color);
        fx.light(end, s.color, 30);
        if (near) {
          this.hit(target, { owner, id: s.id, dmg: 1.05 * strength, slow: 0.35, color: s.color, quiet: true });
          const next = this.foes(owner).find((foe) => foe !== target && foe.pos.distanceTo(target.pos) < 7);
          if (next) {
            fx.bolt(end, next.chest(), s.color);
            this.hit(next, { owner, id: s.id, dmg: 0.6 * strength, color: s.color, quiet: true });
          }
        }
      }
    } else {
      // Coni: grido sonico e soffio.
      this.face(owner, target);
      const scream = s.id === 'iii';
      const heading = target ? V().subVectors(target.pos, owner.pos).setY(0).normalize() : flat;
      const range = scream ? 11 : 13;
      if (scream) {
        if (tick) fx.ring(this.muzzle(owner).addScaledVector(heading, 0.6 + ((s.age * 14) % 9)), { color: s.color, radius: 0.7 + ((s.age * 14) % 9) * 0.28, flat: false, normal: heading, life: 0.25 });
      } else fx.burst(this.muzzle(owner), { count: 7, color: s.color, dir: heading, spread: 0.28, speed: 17, size: 0.16, life: 0.6 });
      for (let i = this.shots.length - 1; i >= 0; i--) {
        const shot = this.shots[i];
        const to = V().subVectors(shot.pos, chest);
        const distance = to.length();
        if (shot.owner.team === owner.team || distance > range || to.dot(heading) < distance * 0.75) continue;
        if (scream) {
          fx.burst(shot.pos, { count: 8, color: s.color, speed: 4 });
          this.dropShot(i);
        } else shot.dir.lerp(heading, dt * 14).normalize();
      }
      for (const foe of this.foes(owner)) {
        const to = V().subVectors(foe.pos, owner.pos).setY(0);
        const distance = to.length();
        if (distance > range || to.dot(heading) < distance * 0.8) continue;
        if (!scream && foe.authority) foe.push.addScaledVector(heading, dt * 62 * (1.1 - distance / range) * foe.weight);
        if (tick) this.hit(foe, { owner, id: s.id, dmg: (scream ? 1.35 : 0.45) * strength, stun: scream && s.age > 0.7 && s.age < 0.85 ? 0.5 : 0, slow: scream ? 0.3 : 0, color: s.color, quiet: true });
      }
      if (tick) s.tick = 0.1;
    }
  }

  // Due onde energetiche che si incontrano: la spinta dipende da chi urla più forte.
  updateClash(dt) {
    const beams = this.entities.filter((entity) => entity.sustain?.id === 'sxiu' && entity.sustain.age > 0.12);
    if (!this.clash && beams.length === 2 && beams[0].team !== beams[1].team) {
      const [a, b] = beams;
      if (a.sustain.dir.dot(b.sustain.dir) < -0.9) {
        this.clash = { a, b, k: 0.5, length: 1, age: 0 };
        this.fx.word('SCONTRO!', a.chest().lerp(b.chest(), 0.5).add(V(0, 2, 0)), { color: '#fff1a8', size: 1.4, life: 1 });
        this.freeze = 0.1;
      }
    }
    const clash = this.clash;
    if (!clash) return;
    const { a, b } = clash;
    clash.age += dt;
    const from = this.muzzle(a);
    const to = this.muzzle(b);
    clash.length = from.distanceTo(to);
    const force = (entity) => entity.sustain.loud * (1 + entity.auraPower * 0.35 + entity.sustain.charged * 0.25);
    clash.k = clamp(clash.k + (force(a) - force(b)) * dt * 0.75, 0, 1);
    const middle = from.lerp(to, clash.k);
    this.fx.burst(middle, { count: 16, color: '#dff6ff', speed: 13, size: 0.22, life: 0.35 });
    this.fx.light(middle, '#9fe4ff', 130);
    this.fx.shake = Math.max(this.fx.shake, 0.24);
    if (clash.k <= 0.02 || clash.k >= 0.98) {
      const loser = clash.k > 0.5 ? b : a;
      const winner = loser === a ? b : a;
      this.clash = null;
      this.stop(loser);
      this.fx.blast(loser.chest(), { color: '#49c8ff', radius: 5.5, life: 0.5 });
      this.sfx.play('boom');
      this.hit(loser, { owner: winner, id: 'sxiu', dmg: 26 * winner.damage, push: 21, lift: 8, stun: 0.7, color: '#49c8ff', word: 'SBRAAAM!' });
    }
  }

  shoot(owner, options) {
    const shot = {
      size: 1, gravity: 0, homing: 0, push: 1.5, age: 0, seen: new Set(), ...options,
      owner, pos: options.pos.clone(), dir: options.dir.clone().normalize(),
    };
    shot.mesh = new THREE.Mesh(PROJECTILES[shot.shape], this.fx.glow(shot.color, shot.shape === 'rock' ? 1.3 : 2.4));
    shot.mesh.scale.setScalar(shot.size);
    shot.mesh.position.copy(shot.pos);
    shot.mesh.quaternion.setFromUnitVectors(FORWARD, shot.dir);
    this.scene.add(shot.mesh);
    if (shot.homing) shot.prey = this.pick(owner, 60, -1);
    this.shots.push(shot);
  }

  dropShot(index) {
    this.scene.remove(this.shots[index].mesh);
    this.shots.splice(index, 1);
  }

  explode(shot) {
    this.fx.blast(shot.pos, { color: shot.color, radius: shot.blast });
    this.fx.ring(shot.pos.clone().setY(this.world.height(shot.pos.x, shot.pos.z) + 0.1), { color: '#fff', radius: shot.blast * 1.25 });
    this.fx.burst(shot.pos, { count: 55, color: shot.color, speed: 11, size: 0.2, life: 0.6, gravity: 6 });
    this.fx.shake = Math.max(this.fx.shake, 0.32);
    if (shot.word) this.fx.word(shot.word, shot.pos.clone().add(V(0, 1.4, 0)), { color: shot.color, size: 1.5, life: 0.9 });
    this.sfx.play('boom', 0.8);
    this.area(shot.owner, shot.pos, shot.blast, { ...shot, word: undefined });
  }

  stepShots(dt) {
    const previous = V();
    const segment = V();
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const shot = this.shots[i];
      shot.age += dt;
      if (shot.homing && shot.prey?.alive && shot.prey.invis <= 0) {
        const wanted = shot.prey.chest().sub(shot.pos).normalize();
        shot.dir.lerp(wanted, 1 - Math.exp(-dt * shot.homing)).normalize();
      }
      if (shot.boomerang && shot.age > shot.life * 0.45) {
        if (!shot.returned) shot.seen.clear();
        shot.returned = true;
        const back = shot.owner.chest().sub(shot.pos);
        if (back.length() < 1.2) {
          this.dropShot(i);
          continue;
        }
        shot.dir.lerp(back.normalize(), 1 - Math.exp(-dt * 9)).normalize();
      }
      previous.copy(shot.pos);
      segment.copy(shot.dir).multiplyScalar(shot.speed * dt);
      segment.y -= shot.gravity * shot.age * dt;
      shot.pos.add(segment);
      const ground = this.world.height(shot.pos.x, shot.pos.z);
      if (shot.slither) shot.pos.y = ground + 0.3 + Math.sin(shot.age * 16) * 0.12;
      shot.mesh.position.copy(shot.pos);
      if (shot.slither) shot.mesh.position.addScaledVector(V(shot.dir.z, 0, -shot.dir.x), Math.sin(shot.age * 13) * 0.4);
      shot.mesh.quaternion.setFromUnitVectors(FORWARD, shot.dir);
      if (shot.shape === 'blade') shot.mesh.rotateY(shot.age * 26);
      if (shot.shape === 'rock') shot.mesh.rotateX(shot.age * 7);
      if (shot.shape !== 'bullet') this.fx.burst(shot.mesh.position, { count: shot.size > 1.4 ? 4 : 2, color: shot.color, speed: 1, size: 0.13 * shot.size, life: 0.32 });

      let gone = shot.age > shot.life;
      const length = segment.length() || 1e-6;
      for (const foe of this.foes(shot.owner)) {
        if (shot.seen.has(foe) || gone) continue;
        const chest = foe.chest();
        const along = clamp(chest.clone().sub(previous).dot(segment) / (length * length), 0, 1);
        const closest = previous.clone().addScaledVector(segment, along);
        const dx = Math.hypot(chest.x - closest.x, chest.z - closest.z);
        const dy = Math.abs(chest.y - 0.25 - closest.y);
        if (dx > foe.radius + 0.12 + 0.2 * shot.size || dy > 1.0 + 0.2 * shot.size) continue;
        if (foe.parry > 0) {
          this.hit(foe, { ...shot });
          shot.dir.copy(this.aimAt(foe, shot.owner, shot.pos));
          shot.prey = shot.owner;
          shot.owner = foe;
          shot.age = 0;
          shot.gravity = 0;
          shot.seen.clear();
          break;
        }
        shot.seen.add(foe);
        shot.pos.copy(closest);
        if (shot.blast) {
          this.explode(shot);
          gone = true;
        } else if (this.hit(foe, { ...shot, from: previous })) {
          this.sfx.play('hit', shot.dmg > 5 ? 0.7 : 0.35);
          if (!shot.pierce) gone = true;
        }
      }
      if (!gone && shot.pos.y < ground) {
        if (shot.blast) this.explode(shot);
        else this.fx.burst(shot.pos, { count: 8, color: shot.color, dir: V(0, 1, 0), spread: 0.6, speed: 4, life: 0.3, gravity: 9 });
        gone = true;
      }
      if (gone) this.dropShot(i);
    }
  }

  later(delay, run) {
    this.tasks.push({ delay, run });
  }

  task(life, step, end) {
    this.tasks.push({ life, step, end, age: 0 });
  }

  stepTasks(dt) {
    const current = this.tasks;
    this.tasks = [];
    for (const task of current) {
      if (task.run) {
        task.delay -= dt;
        if (task.delay <= 0) task.run();
        else this.tasks.push(task);
        continue;
      }
      task.age += dt;
      if (task.age >= task.life) task.end?.();
      else {
        task.step(task.age / task.life, dt);
        this.tasks.push(task);
      }
    }
  }

  moveEntity(entity, dt) {
    for (const timer of ['stun', 'slow', 'invis', 'parry', 'parryWait', 'invuln', 'comboTimer', 'glide', 'kiDelay']) {
      if (entity[timer] > 0) entity[timer] = Math.max(0, entity[timer] - dt);
    }
    if (entity.sustain?.id !== 'wow') entity.auraPower = Math.max(0, entity.auraPower - dt * 0.09);
    if (entity.isDummy || !entity.authority) return;
    if (entity.burn > 0 && entity.alive) {
      entity.burn -= dt;
      entity.burnTick -= dt;
      this.fx.burst(entity.chest(), { count: 1, color: '#ff7a33', dir: V(0, 1, 0), spread: 0.4, speed: 2, life: 0.5, jitter: 0.6 });
      if (entity.burnTick <= 0) {
        entity.burnTick = 0.5;
        entity.hp = Math.max(1, entity.hp - 1.3);
      }
    }
    if (entity.alive && entity.kiDelay <= 0) entity.ki = Math.min(100, entity.ki + dt * 7);
    let speed = entity.runSpeed || 6.4;
    if (entity.sustain) speed *= SUSTAINED_SPEED[entity.sustain.id] ?? 0.5;
    else if (entity.chargeLevel > 0) speed *= 0.5;
    if (entity.slow > 0) speed *= 0.5;
    if (entity.stun > 0 || !entity.alive) speed = 0;
    speed *= 1 + entity.auraPower * 0.2;
    const grip = 1 - Math.exp(-dt * (entity.grounded ? 14 : 4));
    entity.vel.x += (entity.move.x * speed - entity.vel.x) * grip;
    entity.vel.z += (entity.move.z * speed - entity.vel.z) * grip;
    entity.vel.y -= (entity.glide > 0 && entity.vel.y < 0 ? 5 : 24) * dt;
    entity.pos.x += (entity.vel.x + entity.push.x) * dt;
    entity.pos.z += (entity.vel.z + entity.push.z) * dt;
    entity.pos.y += entity.vel.y * dt;
    entity.push.multiplyScalar(Math.exp(-dt * 7));
    this.world.collide(entity.pos, entity.radius);
    const ground = this.world.height(entity.pos.x, entity.pos.z);
    if (entity.pos.y <= ground || (entity.grounded && entity.vel.y <= 0 && entity.pos.y - ground < 0.35)) {
      if (!entity.grounded && entity.vel.y < -9) {
        this.fx.ring(entity.pos.clone().setY(ground + 0.05), { color: '#cbb993', radius: 1.6, life: 0.3 });
      }
      entity.pos.y = ground;
      entity.vel.y = 0;
      entity.grounded = true;
    } else entity.grounded = false;
  }

  separate() {
    for (let i = 0; i < this.entities.length; i++) {
      for (let j = i + 1; j < this.entities.length; j++) {
        const a = this.entities[i];
        const b = this.entities[j];
        if (!a.alive || !b.alive || Math.abs(a.pos.y - b.pos.y) > 1.5) continue;
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const gap = a.radius + b.radius + 0.12;
        const distance = Math.hypot(dx, dz) || 0.01;
        if (distance >= gap) continue;
        const overlap = (gap - distance) / distance;
        const wa = a.isDummy || !a.authority ? 0 : 1;
        const wb = b.isDummy || !b.authority ? 0 : 1;
        const total = wa + wb || 1;
        a.pos.x -= (dx * overlap * wa) / total;
        a.pos.z -= (dz * overlap * wa) / total;
        b.pos.x += (dx * overlap * wb) / total;
        b.pos.z += (dz * overlap * wb) / total;
      }
    }
  }

  update(realDt, engaged) {
    // Fermo-immagine sull'impatto: pochi centesimi, ma ogni colpo pesa.
    let dt = realDt;
    if (this.freeze > 0) {
      this.freeze -= realDt;
      dt = realDt * 0.06;
    }
    this.time += dt;
    for (const entity of this.entities) this.moveEntity(entity, dt);
    this.separate();
    this.updateClash(dt);
    for (const entity of [...this.entities]) if (entity.sustain) this.sustainStep(entity, dt);
    this.stepTasks(dt);
    this.stepShots(dt);
    for (const entity of this.entities) entity.render(dt, engaged(entity));
    return dt;
  }
}
