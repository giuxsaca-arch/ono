import * as THREE from 'three';
import { power } from './powers.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const between = (a, b) => a + Math.random() * (b - a);
const pickOne = (list) => list[Math.floor(Math.random() * list.length)];

// La scala dei rivali. "skill" regola riflessi, ritmo e danni.
export const RIVALS = [
  { id: 'tonfo', name: 'Tonfo', title: 'Parla solo con le mani', skill: 0.2, range: 3, powers: ['pa', 'pa', 'paam', 'boom'] },
  { id: 'zanzara', name: 'Zanzara', title: 'Non sta mai zitta', skill: 0.38, range: 13, powers: ['ts', 'ts', 'piu', 'zium', 'SI-C'] },
  { id: 'brontolo', name: 'Brontolo', title: 'Lo senti dai piedi', skill: 0.54, range: 5, powers: ['pa', 'paam', 'brr', 'sss', 'PU+L', 'wow'] },
  { id: 'sirena', name: 'Sirena', title: 'Voce che taglia le rocce', skill: 0.72, range: 11, powers: ['sxiu', 'iii', 'fiu', 'wiip', 'VI~L', 'wow', 'piu', 'zium'] },
  { id: 'muto', name: 'Il Muto', title: 'Nessuno ha mai sentito la sua voce', skill: 0.92, range: 7, powers: ['pa', 'paam', 'sxiu', 'zium', 'tk', 'shh', 'zzz', 'MU~L', 'ZA+L', 'wow', 'aaa'] },
];

const LENGTH = { sxiu: [0.9, 1.9], wow: [0.9, 1.8], brr: [0.8, 1.6], iii: [0.7, 1.3], zzz: [0.7, 1.4], mmm: [1, 2], fff: [0.6, 1.1] };
const REACH = { pa: 6.5, paam: 8, brr: 6.5, zzz: 12, iii: 10, aaa: 8, fff: 11 };

export class RivalMind {
  constructor(fighter, rival, combat, foe) {
    Object.assign(this, { fighter, rival, combat, foe });
    this.think = 1;
    this.strafe = 1;
    this.queue = [];
    this.holding = 0;
    this.dodgeWait = 0;
    fighter.damage = 0.62 + rival.skill * 0.5;
    fighter.runSpeed = 5 + rival.skill * 2.2;
  }

  say(id) {
    const { fighter, combat } = this;
    const loud = between(0.35, 0.6) + this.rival.skill * 0.3;
    const params = combat.prepare(fighter, id, loud);
    if (LENGTH[id]) {
      if (combat.start(fighter, id, params)) {
        this.holding = between(...LENGTH[id]);
        this.loud = loud;
      }
    } else combat.cast(fighter, id, params);
  }

  choose(distance) {
    const { fighter, rival } = this;
    const options = rival.powers.filter((id) => {
      const spec = power(id);
      if (fighter.ki < spec.cost + (spec.drain ? 14 : 0)) return false;
      if (id === 'wow') return fighter.ki < 45 && distance > 5;
      if (id === 'tk') return false;
      if (id === 'shh') return fighter.hp < 45 && Math.random() < 0.3;
      if (id === 'zium') return distance > 6 && Math.random() < 0.5;
      if (id === 'wiip') return Math.random() < 0.25;
      return distance < (REACH[id] || 40);
    });
    return options.length ? pickOne(options) : null;
  }

  react(dt) {
    const { fighter, foe, combat, rival } = this;
    this.dodgeWait -= dt;
    if (this.dodgeWait > 0 || fighter.stun > 0) return false;
    const beam = foe.sustain?.id === 'sxiu';
    const shot = combat.shots.find((item) => item.owner === foe && item.pos.distanceTo(fighter.pos) < 7);
    if (!beam && !shot) return false;
    const leaked = fighter.leaked.has(beam ? 'sxiu' : shot.id);
    this.dodgeWait = between(0.35, 0.9);
    if (Math.random() > rival.skill * 0.55 + (leaked ? 0.4 : 0)) return false;
    if (beam && rival.powers.includes('sxiu') && fighter.ki > 25 && !fighter.sustain) {
      this.say('sxiu');
      this.holding = 3.5;
    } else if (!beam && rival.powers.includes('tk') && shot.pos.distanceTo(fighter.pos) < 4) this.say('tk');
    else if (rival.powers.includes('zium') && fighter.ki > 11 && Math.random() < 0.5) this.say('zium');
    else {
      const side = V(foe.pos.z - fighter.pos.z, 0, fighter.pos.x - foe.pos.x).normalize().multiplyScalar(Math.random() < 0.5 ? 1 : -1);
      fighter.push.addScaledVector(side, 13);
    }
    return true;
  }

  update(dt) {
    const { fighter, foe, combat, rival } = this;
    if (!fighter.alive || !foe.alive) {
      fighter.move.set(0, 0, 0);
      return;
    }
    const to = V().subVectors(foe.pos, fighter.pos).setY(0);
    const distance = to.length();
    to.normalize();
    const visible = foe.invis <= 0;
    fighter.target = visible ? foe : null;
    if (visible) fighter.aim.copy(foe.chest().sub(fighter.chest()).normalize());

    if (this.holding > 0) {
      this.holding -= dt;
      const inClash = combat.clash && fighter.sustain?.id === 'sxiu';
      const wave = Math.sin(combat.time * 3.1) * 0.12;
      combat.hold(fighter, THREE.MathUtils.clamp(this.loud + wave + (inClash ? 0.1 : 0), 0, 1));
      if (this.holding <= 0 && !inClash) combat.stop(fighter);
      else if (inClash) this.holding = Math.max(this.holding, 0.2);
      if (!fighter.sustain) this.holding = 0;
    }
    this.react(dt);

    const strafe = V(to.z, 0, -to.x).multiplyScalar(this.strafe);
    const want = rival.range;
    fighter.move.set(0, 0, 0);
    if (visible) {
      if (distance > want + 1.5) fighter.move.add(to);
      else if (distance < want - 1.5) fighter.move.addScaledVector(to, -0.8);
      fighter.move.addScaledVector(strafe, 0.65);
    } else fighter.move.copy(strafe);
    fighter.move.clampLength(0, 1);
    if (!fighter.sustain && visible) fighter.yaw = Math.atan2(to.x, to.z);

    if (this.queue.length) {
      this.queue[0].wait -= dt;
      if (this.queue[0].wait <= 0) this.say(this.queue.shift().id);
      return;
    }
    this.think -= dt;
    if (this.think > 0 || this.holding > 0 || fighter.stun > 0 || !visible) return;
    this.think = between(0.5, 1.5) * (1.35 - rival.skill * 0.8);
    if (Math.random() < 0.4) this.strafe *= -1;
    const id = this.choose(distance);
    if (!id) return;
    if (id === 'pa') {
      const count = 2 + Math.floor(Math.random() * (2 + rival.skill * 4));
      for (let i = 0; i < count; i++) this.queue.push({ id: 'pa', wait: i ? 0.21 - rival.skill * 0.07 : 0 });
      if (rival.powers.includes('paam') && Math.random() < 0.55) this.queue.push({ id: 'paam', wait: 0.3 });
    } else if (id === 'ts' || id === 'piu') {
      const count = id === 'ts' ? 5 + Math.floor(rival.skill * 8) : 2 + Math.floor(rival.skill * 3);
      for (let i = 0; i < count; i++) this.queue.push({ id, wait: i ? (id === 'ts' ? 0.1 : 0.24) : 0 });
    } else this.say(id);
  }
}

// Una spia del villaggio: si avvicina, ascolta, e se sente un potere scappa a raccontarlo.
export class SpyMind {
  constructor(spy, player, combat, world, onEvent) {
    Object.assign(this, { spy, player, combat, world, onEvent });
    this.heard = new Set();
    this.state = 'sneak';
    this.wait = 0;
    this.goal = this.hidingSpot();
    spy.runSpeed = 3;
  }

  hidingSpot() {
    const angle = Math.random() * Math.PI * 2;
    const distance = between(8, 15);
    return this.player.pos.clone().add(V(Math.cos(angle) * distance, 0, Math.sin(angle) * distance));
  }

  hear(id, radius) {
    if (!this.spy.alive || this.spy.pos.distanceTo(this.player.pos) > radius) return false;
    if (this.heard.has(id)) return false;
    this.heard.add(id);
    if (this.state !== 'flee') {
      this.state = 'flee';
      this.wait = 0.9;
      this.spy.runSpeed = 5.1;
      this.onEvent('alert', this);
    }
    return true;
  }

  update(dt, village) {
    const { spy, player } = this;
    if (!spy.alive) {
      spy.move.set(0, 0, 0);
      return;
    }
    this.wait -= dt;
    const goal = this.state === 'flee' ? village : this.goal;
    const to = V().subVectors(goal, spy.pos).setY(0);
    const distance = to.length();
    to.normalize();
    if (this.state === 'flee') {
      if (distance < 7) {
        this.onEvent('leak', this);
        return;
      }
      // Aggira gli alberi con una piccola deriva.
      to.addScaledVector(V(to.z, 0, -to.x), Math.sin(this.combat.time * 1.3 + spy.pos.x * 0.3) * 0.45).normalize();
      spy.move.copy(to).multiplyScalar(this.wait > 0 ? 0 : 1);
    } else if (distance < 1.2) {
      spy.move.set(0, 0, 0);
      if (this.wait < -between(3, 7)) {
        this.goal = this.hidingSpot();
        this.wait = 0;
      }
    } else spy.move.copy(to);
    const look = spy.move.lengthSq() > 0.01 ? spy.move : V().subVectors(player.pos, spy.pos);
    spy.yaw = Math.atan2(look.x, look.z);
  }
}
