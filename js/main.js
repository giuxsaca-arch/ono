import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Voice } from './voice.js';
import { POWERS, TOTAL, isSignature, power } from './powers.js';
import { Effects } from './fx.js';
import { Sound } from './sfx.js';
import { World, VILLAGE } from './world.js';
import { Combat, Dummy, Fighter } from './combat.js';
import { LOOKS } from './character.js';
import { RIVALS, RivalMind, SpyMind } from './ai.js';
import { DIRECT, Net } from './net.js';

const $ = (selector) => document.querySelector(selector);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = THREE.MathUtils.clamp;
const SOUND_COLORS = {
  S: '#8fe9ff', X: '#49c8ff', F: '#d7f6ff', Z: '#a99bff', A: '#ff5a2a', E: '#ff9d3b', I: '#ff4f9a',
  O: '#ffb72e', U: '#ffd86b', M: '#8dff8a', W: '#ffffff', '-': '#5b4b41',
};
const HINTS = {
  piu: 'Le pistole dei bambini.', boom: 'Un petardo dentro un barile.', brr: 'Come quando fa freddo. O come un trattore.',
  wiip: 'Parti in basso, finisci in alto.', mmm: 'Che buono. A bocca chiusa.', aaa: 'Quello che faresti da una scogliera.',
  zzz: 'Lo fanno le api, prima di pungere.', iii: 'Hai visto un topo.', sss: 'Striscia tra le foglie.',
  shh: 'Quello che chiede la bibliotecaria.', fff: 'Spegni le candeline.', tk: 'Uno schiocco di lingua, secco.',
  fiu: 'Chiama il cane.',
};
const KEYS = { Digit1: 'pa', Digit2: 'ts', Digit3: 'paam', Digit4: 'zium', Digit5: 'sxiu', Digit6: 'wow' };
const SUSTAINED = new Set(['sxiu', 'wow', 'brr', 'mmm', 'zzz', 'iii', 'fff']);

// --- Salvataggio ---
const save = Object.assign(
  { known: [], leaked: [], beaten: 0, rank: 0, name: 'Tu', phones: true, sensitivity: 12, volume: 0.7, device: '' },
  JSON.parse(localStorage.getItem('ono') || '{}'),
);
const known = new Set([...Object.keys(POWERS).filter((id) => POWERS[id].core), ...save.known]);
const leaked = new Set(save.leaked);
function store() {
  save.known = [...known];
  save.leaked = [...leaked];
  localStorage.setItem('ono', JSON.stringify(save));
}

// --- Scena ---
const renderer = new THREE.WebGLRenderer({ canvas: $('#view'), powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
let pixelRatio = Math.min(devicePixelRatio, 1.5);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 900);
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.5, 0.55, 1.0);
composer.addPass(bloom);
composer.addPass(new OutputPass());

function resize() {
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(innerWidth, innerHeight, false);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

const fx = new Effects(scene);
fx.camera = camera;
const sfx = new Sound();
sfx.volume = save.volume;
const world = new World(scene, renderer);
const combat = new Combat({ scene, fx, sfx, world });
const input = { keys: new Set(), yaw: Math.PI, pitch: 0.12 };
const game = {
  mode: 'title', paused: false, player: null, foe: null, mind: null, spies: [], spyClock: 0,
  phase: 'free', phaseTime: 0, clock: 0, score: [0, 0], rival: null, side: 0, time: 0, locked: false,
};

// --- Voce ---
const ribbon = $('#ribbon').getContext('2d');
const meter = $('#meter').getContext('2d');
let sounding = false;

function paint(context, frame) {
  const { width, height } = context.canvas;
  context.globalCompositeOperation = 'copy';
  context.drawImage(context.canvas, -3, 0);
  context.globalCompositeOperation = 'source-over';
  const level = frame.label === '-' ? 0.03 : 0.1 + frame.loud * 0.9;
  context.fillStyle = SOUND_COLORS[frame.label];
  context.fillRect(width - 3, (height * (1 - level)) / 2, 2.4, height * level);
}

const voice = new Voice((event) => {
  if (event.type === 'frame') {
    sounding = event.label !== '-';
    paint(ribbon, event);
    if (!$('#settings').hidden) paint(meter, event);
    return;
  }
  hear(event);
});
voice.sensitivity = 30 - save.sensitivity;

// Dal verso al potere. Chiamata direttamente dal messaggio audio, senza aspettare il frame.
function hear(event) {
  const id = event.id === 'nuovo' ? event.sig : event.id;
  const spec = id ? power(id) : null;
  if (spec && event.latency) {
    $('#last b').textContent = known.has(id) || game.mode === 'forest' ? spec.verso.toUpperCase() : '???';
    $('#last b').style.color = spec.color;
    $('#last span').textContent = `riconosciuto in ${Math.round(event.latency)} ms`;
    if (!$('#settings').hidden) $('#meter-word').textContent = `${spec.verso.toUpperCase()}  ${Math.round(event.latency)} ms`;
  }
  const { player } = game;
  if (!player?.alive || game.paused || !['forest', 'duel', 'net'].includes(game.mode)) return;
  if (event.type === 'stop') {
    if (player.sustain) {
      combat.stop(player);
      tell({ k: 'e' });
    }
    return;
  }
  if (event.type === 'hold') {
    combat.hold(player, event.loud);
    tell({ k: 'h', l: +event.loud.toFixed(2) });
    return;
  }
  if (game.phase !== 'fight' && game.phase !== 'free') return;
  if (event.type === 'charge') {
    const was = player.chargeLevel > 0;
    combat.charge(player, event.ms);
    if (!was || !event.ms) tell({ k: 'g', ms: event.ms });
    return;
  }
  if (!spec) return;
  const fresh = !known.has(id);
  if (fresh && game.mode !== 'forest') {
    fx.word('?', player.chest().setY(player.pos.y + 2.2), { color: '#cfc4ae', size: 0.6 });
    toast('Questo verso non lo conosci ancora: provalo nel bosco.');
    return;
  }
  if (fresh) player.ki = 100;
  const params = combat.prepare(player, id, +(event.loud ?? 0.6).toFixed(2));
  const sustained = event.type === 'start';
  const done = sustained ? combat.start(player, id, params) : combat.cast(player, id, params);
  if (!done) return;
  tell({ k: sustained ? 'b' : 'c', id, q: params });
  if (fresh) discover(id, spec);
  flashVerso(id);
  if (game.mode === 'forest') carry(id, params.loud);
}

function discover(id, spec) {
  known.add(id);
  store();
  sfx.play('discover');
  const card = $('#discovery');
  card.hidden = true;
  void card.offsetWidth;
  card.style.setProperty('--tone', spec.color);
  card.querySelector('h2').textContent = spec.name;
  card.querySelector('.call').textContent = `«${spec.verso}»`;
  card.querySelector('.about').textContent = spec.about;
  card.hidden = false;
  clearTimeout(discover.timer);
  discover.timer = setTimeout(() => (card.hidden = true), 5200);
  fx.ring(game.player.pos.clone().add(V(0, 0.1, 0)), { color: spec.color, radius: 9, life: 0.8 });
  fx.burst(game.player.chest(), { count: 130, color: spec.color, speed: 8, size: 0.17, life: 1.1 });
  listVersi();
  refreshInfo();
}

// Quanto lontano arriva il verso: dipende davvero da quanto forte lo fai.
function carry(id, loud) {
  const radius = 7 + loud * 21;
  if (game.time - (carry.last || 0) > 0.35) {
    fx.ring(game.player.pos.clone().add(V(0, 0.12, 0)), { color: '#3f5f5a', radius, life: 0.9 });
    carry.last = game.time;
  }
  for (const mind of game.spies) mind.hear(id, radius);
}

// --- Rete ---
function tell(message) {
  if (game.mode === 'net') net.game(message);
}

const net = new Net({
  code: ({ code }) => {
    $('#net-status').innerHTML = `<b>${code}</b>Dai questo codice al rivale. Resto in attesa.`;
  },
  waiting: () => ($('#net-status').textContent = 'In attesa di uno sfidante…'),
  nocode: () => ($('#net-status').textContent = 'Nessuna stanza con questo codice.'),
  ready: ({ side, rival }) => beginNet(side, rival),
  left: () => {
    if (game.mode === 'net') finish(true, 'Il rivale se n’è andato.');
  },
  closed: () => {
    if (game.mode === 'net') finish(false, 'Connessione al server interrotta.');
    $('#net-status').textContent = '';
  },
  game: receive,
});

function receive(message) {
  const { foe, player } = game;
  if (game.mode !== 'net' || !foe) return;
  if (message.k === 's') {
    foe.netPos = V().fromArray(message.p);
    if (foe.pos.distanceTo(foe.netPos) > 4) foe.pos.copy(foe.netPos);
    foe.vel.set(message.v[0], 0, message.v[1]);
    foe.move.copy(foe.vel).clampLength(0, 1);
    foe.netYaw = message.y;
    foe.aim.fromArray(message.a);
    foe.hp = message.h;
    foe.ki = message.e;
    foe.auraPower = message.u;
    foe.grounded = !!message.g;
    foe.stun = message.t ? Math.max(foe.stun, 0.08) : 0;
    foe.invis = message.i ? 0.3 : 0;
  } else if (message.k === 'c') combat.cast(foe, message.id, message.q);
  else if (message.k === 'b') combat.start(foe, message.id, message.q);
  else if (message.k === 'h') combat.hold(foe, message.l);
  else if (message.k === 'e') combat.stop(foe);
  else if (message.k === 'g') combat.charge(foe, message.ms);
  else if (message.k === 'x') player.leaked = new Set(message.l);
  else if (message.k === 'ko' && foe.alive) combat.ko(foe, player);
  else if (message.k === 'time') endRound(message.w === game.side ? 0 : 1);
}

let sendClock = 0;
function sendState(dt) {
  sendClock += dt;
  if (sendClock < 1 / 30) return;
  sendClock = 0;
  const p = game.player;
  const round = (value) => +value.toFixed(2);
  tell({
    k: 's', p: p.pos.toArray().map(round), v: [round(p.vel.x), round(p.vel.z)], y: round(p.yaw), a: p.aim.toArray().map(round),
    h: round(p.hp), e: round(p.ki), u: round(p.auraPower), g: p.grounded ? 1 : 0, t: p.stun > 0 ? 1 : 0, i: p.invis > 0 ? 1 : 0,
  });
}

// --- Modalità ---
function clearStage() {
  combat.clear();
  sfx.endAll();
  fx.clear();
  game.player = game.foe = game.mind = null;
  game.spies = [];
  $('#markers').textContent = '';
  $('#announce').textContent = '';
  $('#discovery').hidden = true;
}

function makePlayer(position, yaw) {
  const player = combat.add(new Fighter(scene, { look: 'player', pos: position, yaw, name: save.name }));
  player.local = true;
  player.onBroken = (broken) => broken && tell({ k: 'e' });
  input.yaw = yaw;
  input.pitch = 0.14;
  game.player = player;
  return player;
}

function show(id) {
  for (const sheet of document.querySelectorAll('.sheet')) sheet.hidden = sheet.id !== id;
  $('#title').hidden = game.mode !== 'title' || !!id;
}

function goTitle() {
  if (game.mode === 'net') net.leave();
  clearStage();
  game.mode = 'title';
  game.phase = 'free';
  game.paused = false;
  document.exitPointerLock?.();
  world.build('forest');
  const actor = makePlayer(V(0, world.height(0, 0), 0), 0.5);
  actor.local = false;
  $('#hud').hidden = true;
  $('#rank-line').textContent = save.beaten >= RIVALS.length ? `Li hai battuti tutti. Punti: ${save.rank}` : `Prossimo: ${RIVALS[save.beaten].name}. Punti: ${save.rank}`;
  $('#found-line').textContent = `${known.size} versi scoperti su ${TOTAL}`;
  $('#mic-line').textContent = voice.active ? 'Microfono acceso' : 'Microfono spento';
  show(null);
}

function enter(mode) {
  sfx.unlock();
  $('#hud').hidden = false;
  game.mode = mode;
  game.paused = false;
  show(null);
  const forest = mode === 'forest';
  $('#foe-side').hidden = forest;
  $('#clock').hidden = forest;
  $('#forest-info').hidden = !forest;
  $('#cross').hidden = !forest;
  $('#versi').hidden = !forest;
  $('#my-name').textContent = save.name;
  $('#view').requestPointerLock?.()?.catch?.(() => {});
}

function beginForest() {
  clearStage();
  world.build('forest');
  makePlayer(V(0, 0, 7), Math.PI);
  for (const [x, z] of [[0, 0], [-4.5, -2], [4.5, -2], [-8, 3], [8, 3], [-3, -82], [0, -85], [4, -82]]) {
    combat.add(new Dummy(scene, V(x, world.height(x, z), z)));
  }
  enter('forest');
  game.phase = 'free';
  game.spyClock = 38;
  sfx.loop('wind', 'wind');
  listVersi();
  refreshInfo();
  toast(voice.active ? 'Prova i versi sui fantocci. Più ti allontani dal villaggio, meno ti ascoltano.' : 'Senza microfono usi solo i tasti da 1 a 6.', 6);
}

function beginDuel(rival) {
  clearStage();
  world.build('arena');
  game.rival = rival;
  makePlayer(V(0, 0, 8), Math.PI);
  const foe = combat.add(new Fighter(scene, { look: rival.id, pos: V(0, 0, -8), yaw: 0, name: rival.name, team: 1, leaked: new Set(leaked) }));
  game.foe = foe;
  game.mind = new RivalMind(foe, rival, combat, game.player);
  startMatch('duel');
}

function beginNet(side, rivalName) {
  clearStage();
  world.build('arena');
  game.side = side;
  game.rival = null;
  makePlayer(V(0, 0, side ? -8 : 8), side ? 0 : Math.PI);
  const foe = combat.add(new Fighter(scene, { look: 'net', pos: V(0, 0, side ? 8 : -8), yaw: side ? Math.PI : 0, name: rivalName || 'Rivale', team: 1 }));
  foe.authority = false;
  game.foe = foe;
  startMatch('net');
  tell({ k: 'x', l: [...leaked] });
}

function startMatch(mode) {
  enter(mode);
  game.score = [0, 0];
  $('#foe-name').textContent = game.foe.name;
  startRound();
}

function startRound() {
  combat.reset();
  const { player, foe } = game;
  const flip = game.mode === 'net' && game.side ? -1 : 1;
  for (const [fighter, z] of [[player, 8 * flip], [foe, -8 * flip]]) {
    combat.stop(fighter);
    fighter.pos.set(0, 0, z);
    fighter.vel.set(0, 0, 0);
    fighter.push.set(0, 0, 0);
    fighter.hp = 100;
    fighter.ki = 60;
    fighter.alive = true;
    fighter.stun = fighter.slow = fighter.burn = fighter.invis = fighter.auraPower = 0;
    fighter.yaw = z > 0 ? Math.PI : 0;
  }
  input.yaw = player.yaw;
  game.phase = 'intro';
  game.phaseTime = 1.7;
  game.clock = 90;
  drawPips();
  announce(`Round ${game.score[0] + game.score[1] + 1}`);
}

function endRound(winner) {
  if (game.phase !== 'fight') return;
  game.phase = 'end';
  game.phaseTime = 2.6;
  game.score[winner]++;
  drawPips();
  for (const fighter of [game.player, game.foe]) combat.stop(fighter);
  announce(winner === 0 ? 'Tuo!' : 'Suo!');
}

function finish(won, reason) {
  const online = game.mode === 'net';
  game.mode = 'result';
  game.phase = 'free';
  sfx.play('gong');
  document.exitPointerLock?.();
  announce('');
  let text = reason || '';
  if (!online && game.rival) {
    const index = RIVALS.indexOf(game.rival);
    if (won) {
      const gain = 25 + index * 15;
      save.rank += gain;
      if (index === save.beaten) save.beaten++;
      text = `${game.rival.name} ha perso. +${gain} punti.`;
      if (leaked.size) text += ' Le voci sui tuoi poteri si sono spente.';
      leaked.clear();
      if (RIVALS[save.beaten] && index + 1 === save.beaten) text += ` Ora ti aspetta ${RIVALS[save.beaten].name}.`;
    } else {
      save.rank = Math.max(0, save.rank - 10);
      text = `${game.rival.name} ti ha zittito. Torna nel bosco e trova qualcosa che non si aspetta.`;
    }
    store();
  }
  if (online) net.leave();
  $('#result h2').textContent = won ? 'Vittoria!' : 'Sconfitta';
  $('#result p').textContent = text;
  $('[data-result=again]').hidden = online;
  show('result');
}

combat.onKo = (target, owner) => {
  if (game.mode === 'forest') {
    const mind = game.spies.find((item) => item.spy === target);
    if (mind) {
      toast(mind.heard.size ? 'Spia zittita. Il segreto è salvo.' : 'Spia zittita prima che sentisse qualcosa.');
      setTimeout(() => dropSpy(mind), 1800);
    }
    return;
  }
  if (target === game.player) tell({ k: 'ko' });
  endRound(target === game.player ? 1 : 0);
};
combat.onLowKi = (owner) => {
  if (!owner.local) return;
  const bar = $('.me .ki');
  bar.classList.remove('empty');
  void bar.offsetWidth;
  bar.classList.add('empty');
  if (known.has('wow')) toast('Ki esaurito: ricaricati con «wowowowo».', 1.6);
};
combat.onHit = ({ target, owner }) => {
  if (owner.local && target !== owner) {
    game.combo = (game.comboTime > 0 ? game.combo : 0) + 1;
    game.comboTime = 1.3;
  }
};

// --- Spie ---
function spawnSpy() {
  const { player } = game;
  const angle = Math.atan2(VILLAGE.x - player.pos.x, VILLAGE.z - player.pos.z) + (Math.random() - 0.5) * 1.6;
  const position = player.pos.clone().add(V(Math.sin(angle) * 34, 0, Math.cos(angle) * 34));
  world.collide(position, 0.5);
  position.y = world.height(position.x, position.z);
  const spy = combat.add(new Fighter(scene, { look: 'spy', pos: position, name: 'Spia', team: 5, maxHp: 11 }));
  game.spies.push(new SpyMind(spy, player, combat, world, (kind, mind) => {
    const last = [...mind.heard].pop();
    if (kind === 'alert') {
      sfx.play('alert');
      fx.word('!', mind.spy.chest().setY(mind.spy.pos.y + 2.2), { color: '#e5391f', size: 1.2, life: 1 });
      toast(`Una spia ha sentito «${power(last).verso}». Fermala prima che arrivi al villaggio!`, 4);
    } else {
      for (const id of mind.heard) leaked.add(id);
      store();
      refreshInfo();
      toast(`Trapelato: ${[...mind.heard].map((id) => power(id).name).join(', ')}. Nel prossimo duello se lo aspetteranno.`, 5);
      setTimeout(() => dropSpy(mind), 0);
    }
  }));
}

function dropSpy(mind) {
  if (!game.spies.includes(mind)) return;
  game.spies = game.spies.filter((item) => item !== mind);
  if (combat.entities.includes(mind.spy)) combat.remove(mind.spy);
}

function updateForest(dt) {
  const { player } = game;
  player.ki = Math.min(100, player.ki + dt * 26);
  player.hp = Math.min(100, player.hp + dt * 10);
  const isolation = clamp((player.pos.distanceTo(VILLAGE) - 15) / 150, 0, 1);
  $('#isolation').textContent = `${Math.round(isolation * 100)}%`;
  game.spyClock -= dt;
  if (game.spyClock <= 0) {
    game.spyClock = 16 + isolation * 60;
    if (game.spies.length < (isolation < 0.5 ? 3 : 2) && Math.random() > isolation - 0.35) spawnSpy();
  }
  for (const mind of [...game.spies]) mind.update(dt, VILLAGE);
}

// --- Interfaccia ---
function toast(text, seconds = 2.6) {
  const element = $('#toast');
  element.textContent = text;
  element.classList.add('on');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => element.classList.remove('on'), seconds * 1000);
}

function announce(text) {
  $('#announce').innerHTML = text ? `<span>${text}</span>` : '';
}

function drawPips() {
  for (const [selector, score] of [['#my-pips', game.score[0]], ['#foe-pips', game.score[1]]]) {
    $(selector).innerHTML = [0, 1].map((i) => `<i class="${i < score ? 'on' : ''}"></i>`).join('');
  }
}

function listVersi() {
  const recent = [...known].filter((id) => power(id)).slice(0, 6).concat([...known].slice(6).slice(-7));
  $('#versi').innerHTML = recent.map((id) => {
    const spec = power(id);
    return `<li data-id="${id}" style="--tone:${spec.color}"><b>${spec.verso}</b>${spec.name}</li>`;
  }).join('');
}

function flashVerso(id) {
  const row = $(`#versi li[data-id="${CSS.escape(id)}"]`);
  if (!row) return;
  row.classList.add('hit');
  setTimeout(() => row.classList.remove('hit'), 130);
}

function refreshInfo() {
  $('#found').textContent = `${known.size} / ${TOTAL}`;
  $('#leaks').textContent = leaked.size;
  $('#leak-row').hidden = !leaked.size;
}

function openGrimoire() {
  const secret = Object.keys(POWERS).filter((id) => !known.has(id));
  $('#grimoire-count').textContent = `${known.size} versi scoperti su ${TOTAL}. Gli altri nascono da come cominci, dalla vocale, dalla melodia e da quanto li tieni.`;
  const pages = [...known].map((id) => {
    const spec = power(id);
    return `<article class="${leaked.has(id) ? 'leaked' : ''}" style="--tone:${spec.color}"><h3>${spec.verso}</h3><h4>${spec.name}</h4><p>${spec.about}</p></article>`;
  });
  pages.push(...secret.map((id) => `<article class="locked"><h3>???</h3><p>${HINTS[id]}</p></article>`));
  $('#pages').innerHTML = pages.join('');
  show('grimoire');
}

function openLadder() {
  $('#rivals').innerHTML = RIVALS.map((rival, i) => {
    const look = LOOKS[rival.id];
    const open = i <= save.beaten;
    return `<button data-rival="${i}" ${open ? '' : 'disabled'}><i style="--skin:${look.skin};--hair:${look.hair};--scarf:${look.suit};background:${look.scarf}"></i><b>${open ? rival.name : '???'}</b><small>${open ? rival.title : `Prima batti ${RIVALS[i - 1].name}`}</small></button>`;
  }).join('');
  show('ladder');
}

async function openSettings() {
  $('#phones').checked = save.phones;
  $('#sensitivity').value = save.sensitivity;
  $('#volume').value = save.volume;
  show('settings');
  if (!voice.active) await openMic(save.phones).catch((error) => ($('#meter-word').textContent = explain(error)));
  const devices = voice.active ? await voice.devices() : [];
  $('#device').replaceChildren(new Option('Predefinito', ''), ...devices.filter((d) => d.deviceId !== 'default').map((d) => new Option(d.label || 'Microfono', d.deviceId)));
  $('#device').value = save.device;
}

function explain(error) {
  return {
    NotAllowedError: 'Il browser ha bloccato il microfono: consentilo dall’icona accanto all’indirizzo e riprova.',
    NotFoundError: 'Non trovo nessun microfono collegato.',
    NotReadableError: 'Il microfono è occupato da un altro programma.',
    OverconstrainedError: 'Quel microfono non è più collegato: scegli «Predefinito».',
  }[error.name] || error.message;
}

async function openMic(phones) {
  save.phones = phones;
  store();
  await voice.open({ headphones: phones, deviceId: save.device });
}

let afterMic = null;
async function withMic(action) {
  sfx.unlock();
  if (voice.active || withMic.muted) {
    action();
    return;
  }
  afterMic = action;
  $('#mic-error').textContent = '';
  show('mic-gate');
}

document.addEventListener('click', async (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  sfx.play('ui');
  const { go, mic, rival, net: netAction, pause, result } = button.dataset;
  if (go === 'forest') withMic(beginForest);
  if (go === 'ladder') openLadder();
  if (go === 'online') {
    $('#nick').value = save.name === 'Tu' ? '' : save.name;
    $('#net-status').textContent = '';
    show('online');
  }
  if (go === 'grimoire') openGrimoire();
  if (go === 'settings') openSettings();
  if (rival) withMic(() => beginDuel(RIVALS[rival]));
  if (mic) {
    if (mic === 'muto') withMic.muted = true;
    else {
      try {
        await openMic(mic === 'cuffie');
      } catch (error) {
        $('#mic-error').textContent = explain(error);
        return;
      }
    }
    afterMic?.();
  }
  if (netAction) withMic(() => online({ t: netAction }));
  if (pause === 'resume') resume();
  if (pause === 'grimoire') openGrimoire();
  if (pause === 'settings') openSettings();
  if (pause === 'quit' || result === 'quit') goTitle();
  if (result === 'again') beginDuel(game.rival);
  if (result === 'forest') beginForest();
  if ('back' in button.dataset) {
    if (button.closest('#online')) net.leave();
    if (game.mode === 'title') goTitle();
    else show('pause');
  }
});

async function online(message) {
  show('online');
  save.name = $('#nick').value.trim() || 'Tu';
  store();
  try {
    await net.ask({ ...message, name: save.name === 'Tu' ? 'Rivale' : save.name });
  } catch (error) {
    $('#net-status').textContent = error.message;
  }
}
$('[data-net=quick]').hidden = DIRECT;
$('#join').addEventListener('submit', (event) => {
  event.preventDefault();
  withMic(() => online({ t: 'join', code: $('#code').value }));
});
$('#sensitivity').addEventListener('input', (event) => {
  save.sensitivity = +event.target.value;
  voice.setSensitivity(30 - save.sensitivity);
  store();
});
$('#volume').addEventListener('input', (event) => {
  save.volume = +event.target.value;
  sfx.setVolume(save.volume);
  store();
});
for (const selector of ['#device', '#phones']) {
  $(selector).addEventListener('change', async () => {
    save.device = $('#device').value;
    try {
      await openMic($('#phones').checked);
      $('#meter-word').textContent = 'Fai un verso';
    } catch (error) {
      $('#meter-word').textContent = explain(error);
    }
  });
}

function pauseGame() {
  if (!['forest', 'duel', 'net'].includes(game.mode) || !$('#pause').hidden) return;
  game.paused = game.mode !== 'net';
  input.keys.clear();
  if (game.player?.sustain) {
    combat.stop(game.player);
    tell({ k: 'e' });
  }
  show('pause');
}
function resume() {
  game.paused = false;
  show(null);
  $('#view').requestPointerLock?.()?.catch?.(() => {});
}

document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === $('#view');
  if (game.locked && !locked) pauseGame();
  game.locked = locked;
});
$('#view').addEventListener('click', () => {
  if (game.mode !== 'title' && !game.locked) $('#view').requestPointerLock?.()?.catch?.(() => {});
});
addEventListener('mousemove', (event) => {
  if (!game.locked) return;
  input.yaw -= event.movementX * 0.0024;
  input.pitch = clamp(input.pitch + event.movementY * 0.002, -0.7, 1.1);
});
addEventListener('keydown', (event) => {
  if (event.target.matches('input, select')) return;
  if (event.repeat) return;
  input.keys.add(event.code);
  if (event.code === 'Escape' && !game.locked) pauseGame();
  if (event.code === 'Space' && !$('#hud').hidden) {
    event.preventDefault();
    const { player } = game;
    if (player?.grounded && player.stun <= 0 && !game.paused && !player.sustain) {
      player.vel.y = 8.2;
      player.grounded = false;
    }
  }
  if (!voice.active && KEYS[event.code]) {
    const id = KEYS[event.code];
    hear({ type: SUSTAINED.has(id) ? 'start' : 'verso', id, loud: 0.6 });
  }
});
addEventListener('keyup', (event) => {
  input.keys.delete(event.code);
  if (!voice.active && SUSTAINED.has(KEYS[event.code])) hear({ type: 'stop' });
});
addEventListener('blur', () => input.keys.clear());

// --- Ciclo ---
function steer(dt) {
  const { player, foe } = game;
  const { keys } = input;
  const x = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  const z = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
  const engaged = !!foe;
  if (engaged) {
    const want = Math.atan2(foe.pos.x - player.pos.x, foe.pos.z - player.pos.z);
    const difference = Math.atan2(Math.sin(want - input.yaw), Math.cos(want - input.yaw));
    input.yaw += difference * (1 - Math.exp(-dt * 7));
    player.target = foe.alive ? foe : null;
  }
  const forward = V(Math.sin(input.yaw), 0, Math.cos(input.yaw));
  const right = V(-forward.z, 0, forward.x);
  const can = game.phase === 'fight' || game.phase === 'free';
  player.move.set(0, 0, 0);
  if (can) player.move.addScaledVector(forward, z).addScaledVector(right, x).clampLength(0, 1);
  player.runSpeed = keys.has('ShiftLeft') ? 9 : 6.4;
  player.aim.set(forward.x * Math.cos(input.pitch), -Math.sin(input.pitch) + 0.1, forward.z * Math.cos(input.pitch)).normalize();
  if (engaged && foe.invis <= 0) player.aim.copy(foe.chest().sub(player.chest()).normalize());
  if (engaged && !player.sustain) player.yaw = input.yaw;
  else if (!player.sustain && player.move.lengthSq() > 0.01 && player.comboTimer < 0.9) {
    const want = Math.atan2(player.move.x, player.move.z);
    player.yaw += Math.atan2(Math.sin(want - player.yaw), Math.cos(want - player.yaw)) * (1 - Math.exp(-dt * 13));
  }
}

const cameraGoal = V();
const cameraLook = V();
const lookNow = V(0, 1.4, 0);
function placeCamera(dt) {
  const { player, foe } = game;
  if (game.mode === 'title') {
    const angle = 0.35 + Math.sin(game.time * 0.13) * 0.22;
    cameraGoal.set(Math.sin(angle) * 4.6, 1.15 + Math.sin(game.time * 0.2) * 0.12, Math.cos(angle) * 4.6);
    // sposta il lottatore nella metà destra dello schermo
    cameraLook.set(-Math.cos(angle) * 1.45, 1.22, Math.sin(angle) * 1.45);
    camera.position.lerp(cameraGoal, 1 - Math.exp(-dt * 5));
    lookNow.copy(cameraLook);
    camera.fov = 48;
  } else {
    const forward = V(Math.sin(input.yaw), 0, Math.cos(input.yaw));
    const right = V(-forward.z, 0, forward.x);
    const head = player.pos.clone().add(V(0, 1.55, 0));
    let distance = 4.5;
    let side = 0.75;
    if (foe) {
      const gap = player.pos.distanceTo(foe.pos);
      distance = 4.9 + Math.min(4, gap * 0.12);
      side = 1.15;
    }
    // Con l'onda energetica la camera si apre di lato: si vedono lottatore, raggio e bersaglio.
    const wide = player.sustain?.id === 'sxiu' ? 1 : 0;
    placeCamera.wide = (placeCamera.wide || 0) + (wide - (placeCamera.wide || 0)) * (1 - Math.exp(-dt * 7));
    side += placeCamera.wide * 1.25;
    distance += placeCamera.wide * 0.9;
    const pitch = foe ? 0.2 + (input.pitch - 0.14) * 0.4 : input.pitch;
    cameraGoal.copy(head).addScaledVector(forward, -distance * Math.cos(pitch)).addScaledVector(right, side);
    cameraGoal.y += distance * Math.sin(pitch) + 0.2;
    cameraGoal.y = Math.max(cameraGoal.y, world.height(cameraGoal.x, cameraGoal.z) + 0.35);
    if (foe) cameraLook.copy(head).lerp(foe.chest(), 0.45).addScaledVector(right, side * 0.4);
    else cameraLook.copy(head).addScaledVector(right, side).addScaledVector(player.aim, 12);
    camera.position.lerp(cameraGoal, 1 - Math.exp(-dt * 17));
    lookNow.lerp(cameraLook, 1 - Math.exp(-dt * 20));
    const kick = player.sustain?.id === 'sxiu' ? 9 : player.sustain?.id === 'wow' ? -5 : 0;
    camera.fov += (60 + kick - camera.fov) * (1 - Math.exp(-dt * 8));
  }
  camera.lookAt(lookNow);
  if (fx.shake > 0.004) {
    camera.position.add(V((Math.random() - 0.5) * fx.shake, (Math.random() - 0.5) * fx.shake, (Math.random() - 0.5) * fx.shake));
    camera.rotation.z += (Math.random() - 0.5) * fx.shake * 0.07;
  }
  camera.updateProjectionMatrix();
}

const scale = (selector, value) => ($(selector).style.transform = `scaleX(${clamp(value, 0, 1).toFixed(3)})`);
function drawHud(dt) {
  const { player, foe } = game;
  scale('#my-life', player.hp / 100);
  scale('#my-ghost', player.hp / 100);
  scale('#my-ki', player.ki / 100);
  if (foe) {
    scale('#foe-life', foe.hp / 100);
    scale('#foe-ghost', foe.hp / 100);
    scale('#foe-ki', foe.ki / 100);
    $('#clock').textContent = Math.max(0, Math.ceil(game.clock));
  }
  game.comboTime = Math.max(0, (game.comboTime || 0) - dt);
  $('#combo').textContent = game.comboTime > 0 && game.combo > 2 ? `${game.combo} colpi` : '';

  const markers = $('#markers');
  const alerted = game.spies.filter((mind) => mind.state === 'flee' && mind.spy.alive);
  while (markers.children.length < alerted.length) markers.append(document.createElement('span'));
  while (markers.children.length > alerted.length) markers.lastChild.remove();
  alerted.forEach((mind, i) => {
    const point = mind.spy.chest().setY(mind.spy.pos.y + 2.3).project(camera);
    if (point.z > 1) {
      point.x = -Math.sign(point.x || 1);
      point.y = 0;
    }
    const x = clamp((point.x * 0.5 + 0.5) * innerWidth, 40, innerWidth - 130);
    const y = clamp((-point.y * 0.5 + 0.5) * innerHeight, 80, innerHeight - 200);
    markers.children[i].style.transform = `translate(${x}px, ${y}px)`;
    markers.children[i].textContent = `! ${Math.round(mind.spy.pos.distanceTo(player.pos))} m`;
  });
}

function updateMatch(dt) {
  game.phaseTime -= dt;
  if (game.phase === 'intro' && game.phaseTime <= 0) {
    game.phase = 'fight';
    announce('Via!');
    sfx.play('gong');
    setTimeout(() => game.phase === 'fight' && announce(''), 650);
  } else if (game.phase === 'fight') {
    game.clock -= dt;
    if (game.clock <= 0 && (game.mode !== 'net' || game.side === 0)) {
      const winner = game.player.hp >= game.foe.hp ? 0 : 1;
      if (game.mode === 'net') tell({ k: 'time', w: winner === 0 ? 0 : 1 });
      endRound(winner);
    }
  } else if (game.phase === 'end' && game.phaseTime <= 0) {
    if (Math.max(...game.score) >= 2) finish(game.score[0] > game.score[1]);
    else startRound();
  }
}

function animateTitle() {
  // Sul titolo il lottatore prova da solo qualche posa; se il microfono è acceso, risponde a te.
  const actor = game.player;
  const cycle = game.time % 9;
  if (cycle < 5) actor.auraPower = Math.min(0.9, actor.auraPower + 0.012);
  if (cycle > 6 && game.time - (animateTitle.last || 0) > 0.24 && cycle < 7.6) {
    actor.body.act('jab');
    animateTitle.last = game.time;
  }
}

let refresh = 1 / 60;
let before = performance.now();
let slow = 0;
function step(now) {
  requestAnimationFrame(step);
  const dt = Math.min(0.05, (now - before) / 1000);
  before = now;
  // Se la scheda video fatica, cala la risoluzione prima della fluidità.
  slow = slow * 0.97 + (dt > refresh * 1.45 ? 0.03 : 0);
  if (slow > 0.75 && pixelRatio > 0.7 && document.hasFocus()) {
    pixelRatio *= 0.85;
    slow = 0;
    resize();
  }
  const { player } = game;
  if (!player) return;
  if (!game.paused) {
    game.time += dt;
    if (game.mode === 'title') animateTitle();
    else if (game.mode !== 'result') steer(dt);
    if (game.mode === 'forest') updateForest(dt);
    if (game.mode === 'duel' || game.mode === 'net') updateMatch(dt);
    if (game.mode === 'duel') {
      if (game.phase === 'fight') game.mind.update(dt);
      else if (game.foe) game.foe.move.set(0, 0, 0);
    }
    if (game.mode === 'net' && game.foe) {
      const { foe } = game;
      if (foe.netPos) {
        foe.pos.lerp(foe.netPos, 1 - Math.exp(-dt * 22));
        if (!foe.sustain) foe.yaw += Math.atan2(Math.sin(foe.netYaw - foe.yaw), Math.cos(foe.netYaw - foe.yaw)) * (1 - Math.exp(-dt * 18));
      }
      sendState(dt);
    }
    const scaled = combat.update(dt, (entity) => game.mode !== 'title' && (entity === player ? !!game.foe || player.comboTimer > 0 : entity.team === 1));
    if (sounding) player.speaking = Math.max(player.speaking, 0.5);
    fx.update(scaled, renderer.domElement.height);
    world.update(dt, player.pos);
  }
  placeCamera(dt);
  if (!$('#hud').hidden) drawHud(dt);
  composer.render(dt);
}

await Promise.all([world.load(), document.fonts.load("40px 'Dela Gothic One'")]);
// Frequenza reale dello schermo, misurata a vuoto: serve a capire quando si è davvero lenti.
refresh = await new Promise((resolve) => {
  const stamps = [];
  const sample = (now) => {
    stamps.push(now);
    if (stamps.length < 24) requestAnimationFrame(sample);
    else resolve(clamp((stamps[23] - stamps[3]) / 20000, 1 / 240, 1 / 24));
  };
  requestAnimationFrame(sample);
});
goTitle();
camera.position.set(2, 1.3, 4.4);
$('#loading').remove();
requestAnimationFrame(step);

// Aggancio per le prove automatiche.
window.ONO = { game, combat, voice, input, hear, known, leaked, beginForest, beginDuel, RIVALS, renderer, composer, refresh, isSignature };
