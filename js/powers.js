// Catalogo dei poteri. I "segreti" non sono elencati nel gioco finché non li si scopre.
// Tutto ciò che non è in catalogo genera un potere dalla firma fonetica: stesso verso, stesso potere.

export const POWERS = {
  pa: { name: 'Pugno', verso: 'pa', cost: 0, color: '#ffb13b', core: true, about: 'Un pugno per ogni «pa». Più vai veloce, più la combo sale.' },
  paam: { name: 'Pugno Finale', verso: 'paaammm', cost: 6, color: '#ff5a2a', core: true, about: 'Chiudi la combo a bocca chiusa: spazza via tutto.' },
  ts: { name: 'Mitragliatrice', verso: 'ts ts ts', cost: 1.3, color: '#ffe27a', core: true, about: 'Un proiettile per ogni «ts».' },
  sxiu: { name: 'Onda Energetica', verso: 'sxiuuuwww', cost: 8, drain: 21, color: '#49c8ff', core: true, about: 'La «sss» carica, la «iuuu» spara. Dura quanto il fiato, e in uno scontro vince chi urla di più.' },
  wow: { name: 'Aura', verso: 'wowowowo', cost: 0, color: '#ffd23e', core: true, about: 'Ricarica il ki e potenzia colpi e difesa.' },
  zium: { name: 'Teletrasporto', verso: 'zium', cost: 11, color: '#b58cff', core: true, about: 'Alle spalle del rivale, o nella direzione in cui ti muovi.' },

  piu: { name: 'Raggio Laser', verso: 'piu piu', cost: 4, color: '#ff4f9a', about: 'Un raggio sottile e rapidissimo.' },
  boom: { name: 'Bomba di Petto', verso: 'booom', cost: 20, color: '#ff7a2f', about: 'Una palla di pressione che esplode ad area.' },
  brr: { name: 'Terremoto', verso: 'brrrrr', cost: 6, drain: 17, color: '#d99b5b', about: 'Finché vibri, trema tutto intorno a te.' },
  wiip: { name: 'Salto del Drago', verso: 'wiiip', cost: 8, color: '#7dffcf', about: 'La voce sale e tu con lei.' },
  mmm: { name: 'Meditazione', verso: 'mmmmm', cost: 0, drain: 9, color: '#8dff8a', about: 'Un mormorio che rimargina le ferite. Resti immobile.' },
  aaa: { name: 'Urlo Primordiale', verso: 'aaaAAAH', cost: 42, color: '#fff1b8', about: 'Un grido lungo che esplode in ogni direzione.' },
  zzz: { name: 'Fulmine a Catena', verso: 'zzzzz', cost: 5, drain: 20, color: '#8ea2ff', about: 'Un ronzio elettrico che insegue chi è vicino.' },
  iii: { name: 'Grido Sonico', verso: 'iiiiii', cost: 5, drain: 18, color: '#ff9df2', about: 'Un cono acuto: stordisce e cancella i proiettili.' },
  sss: { name: 'Serpente', verso: 'sssss', cost: 16, color: '#9be34a', about: 'Striscia fino al bersaglio e lo avvelena.' },
  shh: { name: 'Silenzio', verso: 'shhhh', cost: 18, color: '#b9c7d6', about: 'Invisibile finché non attacchi.' },
  fff: { name: 'Soffio', verso: 'fffff', cost: 3, drain: 12, color: '#d7f6ff', about: 'Vento che respinge avversari e colpi.' },
  tk: { name: 'Parata', verso: 'tk', cost: 3, color: '#ffffff', about: 'Uno schiocco al momento giusto rimanda il colpo al mittente.' },
  fiu: { name: 'Falco', verso: 'fischio', cost: 17, color: '#ffcf8a', about: 'Un fischio e qualcosa scende in picchiata.' },
};

const ELEMENTS = {
  P: { name: 'di Pietra', color: '#d9a066', effect: { push: 7 }, about: 'spinge via', sound: 'p' },
  S: { name: 'di Ghiaccio', color: '#8fe9ff', effect: { slow: 1.8 }, about: 'rallenta', sound: 's' },
  Z: { name: 'di Tuono', color: '#a99bff', effect: { stun: 0.35 }, about: 'stordisce', sound: 'z' },
  V: { name: 'di Fuoco', color: '#ff6a33', effect: { burn: 2.5 }, about: 'brucia', sound: '' },
  M: { name: "d'Ombra", color: '#c14bff', effect: { drain: 14 }, about: 'ruba il ki', sound: 'm' },
};

const FORMS = {
  'I-': { id: 'lame', name: 'Lame', about: 'un ventaglio di lame' },
  'I+': { id: 'pioggia', name: 'Pioggia', about: 'schegge che cadono dal cielo' },
  'I~': { id: 'falce', name: 'Falce', about: 'una falce che va e torna' },
  'A-': { id: 'onda', name: 'Onda', about: "un'onda che corre sul terreno" },
  'A+': { id: 'colonna', name: 'Colonna', about: 'una colonna che erutta sotto il bersaglio' },
  'A~': { id: 'anello', name: 'Anello', about: 'un anello che si allarga da te' },
  'U-': { id: 'sfera', name: 'Sfera', about: 'una sfera lenta che insegue' },
  'U+': { id: 'meteora', name: 'Meteora', about: 'un masso che precipita' },
  'U~': { id: 'vortice', name: 'Vortice', about: 'un vortice che risucchia' },
};

const VOWEL = { I: 'i', A: 'a', U: 'u' };

export const GENERATED_TOTAL = Object.keys(ELEMENTS).length * Object.keys(FORMS).length * 2;
export const TOTAL = Object.keys(POWERS).length + GENERATED_TOTAL;

export function isSignature(id) {
  return /^[PSZVM][IAU][-+~][CL]$/.test(id);
}

export function power(id) {
  if (Object.hasOwn(POWERS, id)) return POWERS[id];
  if (!isSignature(id)) return null;
  const element = ELEMENTS[id[0]];
  const form = FORMS[id[1] + id[2]];
  const long = id[3] === 'L';
  const vowel = VOWEL[id[1]];
  const arrow = { '-': '', '+': ' ↗', '~': ' ↘' }[id[2]];
  return {
    name: `${long ? 'Gran ' : ''}${form.name} ${element.name}`,
    verso: element.sound + vowel.repeat(long ? 5 : 2) + arrow,
    cost: long ? 24 : 13,
    color: element.color,
    about: `${form.about[0].toUpperCase()}${form.about.slice(1)}: ${element.about}.`,
    form: form.id,
    effect: element.effect,
    scale: long ? 1.45 : 1,
    generated: true,
  };
}
