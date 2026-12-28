// MIT License, Copyright (c) 2026 Andrew Zigler
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in
// all copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
// THE SOFTWARE.

const db = (value) => 10 ** (value / 20);
const clamp = (value, min, max, fallback) =>
  Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
const defaults = { master: 0.8, fire: 0.65, pieces: 0.85, music: 0.38 };
const styles = { kitchen: { music: 1, contact: db(-11) }, musicbox: { music: db(3), contact: db(-17) } };
const materials = {
  gingerbread: 'crack', 'dark gingerbread': 'crack', shortbread: 'crack', wafer: 'crack',
  chocolate: 'crack', 'white chocolate': 'crack', icing: 'soft', caramel: 'soft',
  candy: 'soft', 'candy glass': 'tap', gumdrop: 'soft', marshmallow: 'soft', licorice: 'soft',
  'gold leaf': 'soft', 'sugar snow': 'soft',
};
const clips = {
  crack: [0, 0.29], soft: [1, 0.52], tap: [2, 0.38],
};
const recordedMaterials = ['gumdrop', 'marshmallow', 'icing'];
// The filenames use written pitches. These are the sounding MIDI pitches.
const bells = [[84, 3], [79, 4], [91, 5], [96, 6], [103, 7], [108, 8]];
const assetsByName = {
  table: new URL('./table.mp3', import.meta.url),
  hearth: new URL('./hearth.mp3', import.meta.url),
  carol: new URL('./carol.mp3', import.meta.url),
  gramophone: new URL('./gramophone.mp3', import.meta.url),
};
const musicAssets = { gramophone: 'gramophone', piano: 'carol' };
// The first cut has vocals. The second is instrumental.
const sleighRideStart = 76;
const firstTuneEnd = { gramophone: sleighRideStart, piano: 44.535 };
const sleighRideNotes = [0, 4, 7];
const slowCracks = [0.98, 3.09, 5.46, 8.23, 10.88, 14.11, 16.62, 18.39];
// Begin carol timing
const eighths = [
  120, 446, 776, 1108, 1443, 1778, 2114, 2448, 2781, 3110, 3435, 3757, 4077, 4394, 4710, 5027,
  5345, 5666, 5989, 6316, 6647, 6980, 7315, 7651, 7986, 8320, 8652, 8981, 9308, 9634, 9959, 10286,
  10616, 10933, 11252, 11573, 11898, 12226, 12557, 12891, 13227, 13563, 13898, 14231, 14561, 14888, 15212, 15532,
  15850, 16166, 16483, 16800, 17120, 17442, 17768, 18097, 18429, 18764, 19100, 19436, 19774, 20110, 20447, 20783,
  21119, 21438, 21756, 22072, 22389, 22707, 23027, 23350, 23677, 24007, 24340, 24675, 25011, 25347, 25681, 26012,
  26340, 26665, 26987, 27306, 27623, 27939, 28256, 28574, 28895, 29220, 29548, 29880, 30216, 30556, 30899, 31244,
  31591, 31922, 32249, 32573, 32894, 33212, 33528, 33845, 34162, 34481, 34803, 35129, 35458, 35790, 36124, 36459,
  36795, 37130, 37463, 37792, 38118, 38441, 38761, 39079, 39395, 39712, 40030, 40351, 40676, 41007, 41344, 41687,
  46285, 46568, 46854, 47143, 47433, 47725, 48016, 48306, 48595, 48880, 49163, 49442, 49719, 49995, 50269, 50544,
  50820, 51098, 51380, 51668, 51964, 52253, 52544, 52835, 53126, 53416, 53704, 53988, 54270, 54549, 54825, 55100,
  55375, 55650, 55928, 56210, 56501, 56786, 57073, 57363, 57654, 57946, 58237, 58526, 58812, 59096, 59377, 59655,
  59931, 60206, 60481, 60761, 61047, 61326, 61609, 61895, 62183, 62473, 62765, 63056, 63347, 63635, 63921, 64204,
  64484, 64761, 65037, 65316, 65599, 65875, 66153, 66434, 66718, 67004, 67293, 67584, 67875, 68167, 68456, 68744,
  69029, 69311, 69591, 69872, 70156, 70430, 70705, 70982, 71260, 71542, 71826, 72114, 72403, 72694, 72986, 73277,
  73566, 73853, 74138, 74423, 74710, 74986, 75261, 75536, 75811, 76088, 76367, 76650, 76935, 77223, 77514, 77805,
  78096, 78387, 78676, 78966, 79258, 79539, 79816, 80092, 80366, 80641, 80917, 81195, 81475, 81758, 82045, 82333,
  82624, 82915, 83208, 83502, 88048, 88300, 88555, 88812, 89071, 89330, 89590, 89848, 90105, 90359, 90611, 90860,
  91107, 91352, 91597, 91842, 92088, 92336, 92586, 92839, 93094, 93352, 93611, 93870, 94130, 94388, 94644, 94899,
  95151, 95403, 95655, 95908, 96163, 96408, 96654, 96903, 97154, 97408, 97664, 97922, 98181, 98441, 98700, 98957,
  99213, 99466, 99716, 99963, 100209, 100454, 100698, 100944, 101191, 101440, 101692, 101946, 102203, 102462, 102722, 102982,
  103243, 103503, 103763, 104023, 104283, 104530, 104775, 105020, 105264, 105510, 105758, 106008, 106260, 106516, 106773, 107032,
  107292, 107551, 107809, 108066, 108319, 108571, 108819, 109066, 109311, 109555, 109800, 110046, 110295, 110546, 110799, 111056,
  111316, 111579, 111844, 112111, 112379, 112635, 112888, 113138, 113386, 113632, 113877, 114121, 114366, 114613, 114862, 115114,
  115368, 115625, 115883, 116143, 116402, 116661, 116918, 117173, 117425, 117675, 117922, 118168, 118412, 118657, 118902, 119150,
  119400, 119652, 119907, 120164, 120423, 120683, 120942, 121202, 121460, 121718, 121974, 122231,
];
const chords = [
  [120, 41, 57, 60],
  [2781, 41, 57, 60],
  [5345, 43, 58, 62],
  [7986, 48, 52, 55],
  [9308, 41, 57, 60],
  [10616, 41, 57, 60],
  [13227, 41, 57, 60],
  [15850, 43, 58, 62],
  [18429, 48, 52, 55],
  [19774, 41, 57, 60],
  [21119, 43, 58, 62],
  [23677, 41, 57, 60],
  [26340, 46, 53, 62],
  [28895, 45, 55, 61, 64],
  [31591, 41, 57, 60],
  [34162, 41, 57, 60],
  [36795, 43, 58, 62],
  [39395, 48, 52, 55],
  [40676, 41, 57, 60],
  [42035],
  [46285, 44, 55, 60, 63],
  [47433, 44, 55, 60, 63],
  [48595, 44, 55, 60, 63],
  [49719, 44, 55, 60, 63],
  [50820, 49, 53, 56],
  [51964, 49, 53, 56],
  [53126, 51, 55, 58],
  [54270, 51, 55, 58],
  [55375, 44, 55, 60, 63],
  [56501, 44, 55, 60, 63],
  [57654, 44, 55, 60, 63],
  [58812, 44, 55, 60, 63],
  [59931, 49, 53, 56],
  [61047, 49, 53, 56],
  [62183, 51, 55, 58],
  [63347, 51, 55, 58],
  [64484, 44, 55, 60, 63],
  [65599, 44, 55, 60, 63],
  [66718, 44, 55, 60, 63],
  [67875, 41, 56, 60],
  [69029, 48, 52, 55, 58],
  [70156, 46, 50, 56, 65],
  [71260, 44, 55, 60, 63],
  [72403, 51, 55, 58],
  [73566, 44, 55, 60, 63],
  [74710, 44, 55, 60, 63],
  [75811, 44, 55, 60, 63],
  [76935, 41, 56, 60],
  [78096, 48, 52, 55, 58],
  [79258, 51, 55, 58],
  [80366, 46, 50, 56, 65],
  [81475, 51, 55, 58],
  [82624, 44, 55, 60, 63],
  [83798],
  [88048, 43, 55, 59, 62],
  [90105, 43, 55, 59, 62],
  [92088, 40, 55, 59],
  [94130, 50, 54, 57],
  [96163, 43, 55, 59, 62],
  [98181, 43, 55, 59, 62],
  [100209, 40, 55, 59],
  [102203, 50, 54, 57],
  [104283, 43, 55, 59, 62],
  [106260, 50, 54, 57],
  [108319, 40, 55, 59],
  [110295, 50, 54, 57],
  [112379, 43, 55, 59, 62],
  [114366, 50, 54, 57],
  [116402, 43, 55, 59, 62],
  [118412, 50, 54, 57],
  [120423, 43, 55, 59, 62],
  [122488],
];
// End carol timing
const roomDelay = 0.018;
const gatherTime = 0.085;

export function createKitchenSound({ context, recordings = true, folder, random = Math.random } = {}) {
  let ctx = context;
  const offline = typeof context?.startRendering === 'function';
  const levels = { ...defaults };
  const assets = new Map();
  const contactTakes = new Map();
  const sources = new Set();
  const beds = new Map();
  const bedRequests = new Map();
  const pending = new Map();
  const queue = [];
  let graph;
  let loading;
  let resumeRequest;
  let generation = 0;
  let timer;
  let selection = 'kitchen';
  let enabled = true;
  let microphone = false;
  let talking = false;
  let notes = true;
  let stage = 0;
  let lastBells = [];
  let musicSet = 'gramophone';
  let musicStart;
  let record;
  let icingLine;
  let previousDuck;
  let recent = [];
  const now = () => ctx?.currentTime ?? 0;
  const time = (at, lead = 0.012) => Math.max(now(), Number.isFinite(at) ? at : now() + lead);
  const hidden = () => !offline && Boolean(globalThis.document?.hidden);
  const ready = () => enabled && graph && !hidden();

  function gain(value, output) {
    const node = ctx.createGain();
    node.gain.value = value;
    if (output) node.connect(output);
    return node;
  }

  function smooth(param, value, at = now(), duration = 0.02) {
    param.cancelScheduledValues(at);
    param.setTargetAtTime(value, at, duration / 3);
  }

  function visibility() {
    if (graph) smooth(graph.visible.gain, hidden() ? 0 : 1);
    if (hidden()) {
      queue.length = 0;
      icingLine = undefined;
      clearTimeout(timer);
      timer = undefined;
    }
  }

  function lowpass(frequency, output) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = frequency;
    filter.Q.value = -3;
    filter.connect(output);
    return filter;
  }

  function slowHearth(buffer) {
    const slow = ctx.createBuffer(buffer.numberOfChannels, buffer.length, buffer.sampleRate);
    for (const at of slowCracks) {
      const start = Math.round((at - 0.14) * buffer.sampleRate);
      const length = Math.round(0.47 * buffer.sampleRate);
      for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
        const input = buffer.getChannelData(channel);
        const output = slow.getChannelData(channel);
        for (let i = 0; i < length; i++) {
          output[start + i] = input[start + i] * Math.min(1, i / (length * 0.19),
            (length - i) / (length * 0.58));
        }
      }
    }
    return slow;
  }

  function resume() {
    if (resumeRequest) return resumeRequest.promise;
    const view = globalThis.window;
    if (!view || globalThis.navigator?.userActivation?.isActive !== false) return ctx.resume();

    // A touch pointerdown can precede activation. Resume inside the release gesture.
    const gestures = ['pointerup', 'click', 'keydown'];
    const request = {};
    request.promise = new Promise((resolve, reject) => {
      function clear() {
        for (const gesture of gestures) view.removeEventListener(gesture, activate, true);
        resumeRequest = undefined;
      }
      function activate(event) {
        if (!event.isTrusted || !globalThis.navigator.userActivation.isActive) return;
        clear();
        ctx.resume().then(resolve, reject);
      }
      request.cancel = () => {
        clear();
        resolve();
      };
      for (const gesture of gestures) view.addEventListener(gesture, activate, true);
    });
    resumeRequest = request;
    return request.promise;
  }

  function assetLocation(name, fallback) {
    return folder ? new URL(name, new URL(folder, import.meta.url)) : fallback;
  }

  async function loadContactTakes() {
    const manifest = await fetch(assetLocation('contact-takes.json',
      new URL('./contact-takes.json', import.meta.url)));
    if (!manifest.ok) return;
    const takes = await manifest.json();
    if (!recordedMaterials.some((of) => Array.isArray(takes?.[of]) && takes[of].length)) return;
    const audio = await fetch(assetLocation('contact-takes.wav',
      new URL('./contact-takes.wav', import.meta.url)));
    if (!audio.ok) return;
    const buffer = await ctx.decodeAudioData(await audio.arrayBuffer());
    for (const of of recordedMaterials) {
      if (!Array.isArray(takes[of])) continue;
      const valid = takes[of].filter((clip) => {
        if (!Array.isArray(clip) || clip.length !== 2) return false;
        const [offset, length] = clip;
        return Number.isFinite(offset) && offset >= 0 && Number.isFinite(length) &&
          length > 0 && offset + length <= buffer.duration + 1 / buffer.sampleRate;
      });
      if (valid.length) contactTakes.set(of, valid);
    }
    assets.set('contact-takes', buffer);
  }

  async function unlock() {
    if (!enabled) return;
    if (!ctx) {
      const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
      ctx = new Audio();
    }
    const attempt = generation;
    if (!offline && ctx.state !== 'running') await resume();
    if (!enabled || attempt !== generation) return;
    if (!graph) {
      const visible = gain(hidden() ? 0 : 1, ctx.destination);
      const mic = gain(microphone ? 0 : 1, visible);
      const master = gain(levels.master, mic);
      const speech = gain(talking ? db(-10) : 1, master);
      const duck = gain(1, speech);
      const carol = gain(levels.music * styles[selection].music, duck);
      const fireLevel = gain(levels.fire, master);
      const hearth = gain(1);
      const fullFire = gain(1, fireLevel);
      const slowFire = gain(0, lowpass(1100, fireLevel));
      hearth.connect(fullFire);
      const table = gain(levels.pieces, master);
      const room = ctx.createDelay(roomDelay + 0.01);
      room.delayTime.value = roomDelay;
      room.connect(gain(db(-18), table));
      const contactFilter = lowpass(selection === 'kitchen' ? 950 : 22000, table);
      const contacts = gain(styles[selection].contact, contactFilter);
      contacts.connect(room);
      const chimes = gain(notes ? 1 : 0, table);
      graph = { visible, mic, master, speech, duck, carol, hearth, fireLevel, fullFire, slowFire,
        table, contacts, contactFilter, chimes };
      if (!offline) globalThis.document?.addEventListener('visibilitychange', visibility);
    }
    if (!loading && recordings) {
      let previous = Promise.resolve();
      for (const [name, url] of Object.entries(assetsByName)) {
        const request = previous.then(async () => {
          if (assets.has(name)) return;
          const response = await fetch(assetLocation(name + '.mp3', url));
          if (!response.ok) throw new Error('Kitchen audio: ' + response.status + ' ' + name);
          const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
          if (name === 'hearth') assets.set('slowHearth', slowHearth(buffer));
          assets.set(name, buffer);
        });
        // A broken bed still leaves the earlier assets usable, and the next unlock retries it.
        pending.set(name, request);
        if (name === 'hearth') pending.set('slowHearth', request);
        request.catch(() => {
          if (pending.get(name) === request) loading = undefined;
        });
        previous = request.catch(() => {});
      }
      if (!pending.has('contact-takes')) {
        pending.set('contact-takes', loadContactTakes().catch(() => {}));
      }
      loading = Promise.all(pending.values());
      loading.catch(() => {});
    }
    // Lab starts the room after unlock. Landings are usable while the beds load.
    await Promise.all([pending.get('table'), pending.get('contact-takes')]);
  }

  function play(buffer, output, at, { pan = 0, level = 1, loop = false, offset = 0,
    length, rate = 1, attack = 0 } = {}) {
    const source = ctx.createBufferSource();
    const voice = gain(level);
    if (attack) {
      voice.gain.setValueAtTime(0, at);
      voice.gain.linearRampToValueAtTime(level, at + attack);
    }
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    source.buffer = buffer;
    source.loop = loop;
    source.playbackRate.value = rate;
    source.connect(voice).connect(panner).connect(output);
    sources.add(source);
    source.onended = () => {
      sources.delete(source);
      source.disconnect();
      voice.disconnect();
      panner.disconnect();
    };
    source.start(at, offset, length);
    return { source, voice, panner };
  }

  function bed(name, output, level, pan, at) {
    const current = beds.get(name);
    if (current) {
      if (level) {
        smooth(current.voice.gain, level, at);
        smooth(current.panner.pan, pan, at);
      } else {
        smooth(current.voice.gain, 0, at, 0.06);
        current.source.stop(at + 0.09);
        beds.delete(name);
      }
    } else if (level && assets.has(name)) {
      beds.set(name, play(assets.get(name), output, at, { loop: true, pan, level }));
    }
  }

  function requestBed(name, target, level, pan, at) {
    if (!enabled || !graph) return;
    const start = () => {
      const when = time(at);
      const fresh = !beds.has(name);
      bed(name, graph[target], level, pan, when);
      if (name === musicAssets[musicSet]) {
        if (!level) musicStart = undefined;
        else if (fresh && beds.has(name)) musicStart = when;
      }
      if (name === 'gramophone') recordFire(!beds.has(name), when, 0.1);
    };
    const request = {};
    bedRequests.set(name, request);
    if (!level || assets.has(name)) start();
    else pending.get(name)?.then(() => {
      if (bedRequests.get(name) === request) start();
    }, () => {});
  }

  function fire({ level = 0.7, pan = -0.65, distance = 2, at } = {}) {
    const gain = clamp(level, 0, 1, 0.7) / clamp(distance, 1, 4, 2);
    const position = clamp(pan, -1, 1, 0);
    requestBed('hearth', 'hearth', gain, position, at);
    requestBed('slowHearth', 'slowFire', gain, position, at);
  }

  function recordFire(full, at, duration) {
    smooth(graph.fullFire.gain, Number(full), at, duration);
    smooth(graph.slowFire.gain, full ? 0 : db(3), at, duration);
  }

  function playRecord(buffer, at, offset = 0) {
    const length = Math.min(buffer.duration, firstTuneEnd[musicSet]) - offset;
    const end = at + length;
    const fade = Math.max(at, end - 2.5);
    const part = play(buffer, graph.carol, at, { offset, length, pan: musicSet === 'gramophone' ? 0.23 : 0 });
    part.voice.gain.setValueAtTime(Math.min(1, length / 2.5), fade);
    part.voice.gain.linearRampToValueAtTime(0, end);
    record.part = { ...part, at, end, offset };
    if (musicSet === 'gramophone') {
      recordFire(false, at, 0.1);
      recordFire(true, fade, 3);
    }
  }

  function cutRecord(at, duration) {
    const part = record.part;
    record.part = record.paused = undefined;
    if (!part || at >= part.end) return;
    if (at <= part.at) part.source.stop(at);
    else {
      const end = Math.min(at + duration, part.end);
      const param = part.voice.gain;
      param.cancelScheduledValues(at);
      param.linearRampToValueAtTime(Math.min(1, (part.end - at) / 2.5), at);
      param.linearRampToValueAtTime(0, end);
      part.source.stop(end);
    }
    if (musicSet === 'gramophone') recordFire(true, at, 3);
  }

  function music({ on = true, set = musicSet, at, once } = {}) {
    if (!Object.hasOwn(musicAssets, set)) return;
    if ((record || once) && graph) {
      const when = time(at);
      if (on && once && (record?.waiting || record?.paused || when < record?.part?.end)) return;
      if (record) {
        cutRecord(when, 0.6);
        record = on ? undefined : {};
        if (!on) return;
      }
      if (on && once) {
        requestBed(musicAssets[musicSet], 'carol', 0, 0, when);
        musicSet = set;
        const name = musicAssets[set];
        const request = record = { waiting: pending.has(name) };
        const start = () => {
          if (record !== request) return;
          request.waiting = false;
          const atStart = time(at);
          if (microphone) request.paused = { at: atStart, offset: 0 };
          else playRecord(assets.get(name), atStart);
        };
        if (assets.has(name)) start();
        else pending.get(name)?.then(start, () => { request.waiting = false; });
        return;
      }
    }
    if (set !== musicSet) {
      requestBed(musicAssets[musicSet], 'carol', 0, 0, at);
      musicSet = set;
    }
    requestBed(musicAssets[musicSet], 'carol', Number(Boolean(on)),
      musicSet === 'gramophone' ? 0.23 : 0, at);
  }

  function take(clip, output, at, options, bank = 'table') {
    const buffer = assets.get(bank);
    if (buffer) play(buffer, output, at, { ...options, offset: clip[0], length: clip[1] });
  }

  function duck(at, end) {
    const param = graph.duck.gain;
    const low = db(-2);
    const prior = previousDuck;
    let from = 1;
    if (prior && at < prior.release) {
      if (at < prior.attack) from = prior.from + (low - prior.from) *
        (at - prior.start) / (prior.attack - prior.start);
      else if (at <= prior.end) from = low;
      else from = low + (1 - low) * (at - prior.end) / (prior.release - prior.end);
      end = Math.max(end, prior.end);
    }
    const attack = at + 0.018;
    const release = end + 0.17;
    param.cancelScheduledValues(at);
    // Keep the earlier ramp segment when a second landing interrupts it.
    if (prior && at < prior.release) param.linearRampToValueAtTime(from, at);
    else param.setValueAtTime(from, at);
    param.linearRampToValueAtTime(low, attack);
    param.setValueAtTime(low, end);
    param.linearRampToValueAtTime(1, release);
    previousDuck = { from, start: at, attack, end, release };
  }

  function landingBell(at) {
    const part = record?.part;
    const start = part ? part.at - part.offset : musicStart;
    if (start === undefined || at < (part?.at ?? start) || at >= part?.end) return;
    const duration = assets.get(musicAssets[musicSet]).duration;
    const position = (at - start) % duration;
    let chord = sleighRideNotes;
    let shift = 0;
    if (musicSet === 'gramophone') {
      if (position < sleighRideStart || position > duration - 0.95) return;
    } else {
      const milliseconds = position * 1000;
      const delay = eighths.find((tick) => tick >= milliseconds) - milliseconds;
      shift = delay >= 0 && delay <= 60 ? delay : 0;
      const chordIndex = chords.findLastIndex(([start]) => start <= milliseconds + shift + .001);
      if (chordIndex < 0) return;
      chord = chords[chordIndex].slice(1);
    }
    const when = at + shift / 1000;
    if (when >= part?.end) return;
    lastBells = lastBells.filter((noteAt) => noteAt > when - 1);
    if (lastBells.length >= 2) return;
    const registers = [[76, 83], [84, 95], [96, 107], [108, 110]];
    const variation = random();
    const register = variation < .23 ? 0 : variation < .73 ? 1 : variation < .96 ? 2 : 3;
    const [low, high] = registers[register];
    const pitches = [];
    for (let pitch = low; pitch <= high; pitch++) {
      if (chord.some((note) => note % 12 === pitch % 12)) pitches.push(pitch);
    }
    if (!pitches.length) {
      for (let pitch = 76; pitch <= 107; pitch++) {
        if (chord.some((note) => note % 12 === pitch % 12)) pitches.push(pitch);
      }
    }
    if (!pitches.length) return;
    const pitch = pitches[Math.floor(random() * pitches.length)];
    const [root, offset] = bells.reduce((best, current) =>
      Math.abs(current[0] - pitch) < Math.abs(best[0] - pitch) ? current : best);
    const rate = 2 ** ((pitch - root) / 12);
    lastBells.push(when);
    return { when, clip: [offset, .95], rate, level: (.29 + .24 * random()) * db(-7 - Math.max(0, pitch - 83) * .36) };
  }

  function place(hit, count) {
    const { at, of, kind, pan, weight, pitched } = hit;
    recent = recent.filter((past) => past.at > at - 1 || past.end > at);
    const limit = selection === 'kitchen' ? 3 : 4;
    if (recent.filter((past) => past.at > at - 1).length >= limit ||
        recent.filter((past) => past.end > at).length >= 2) return;

    const gathered = count > 1;
    const level = (0.7 + 0.4 * clamp(weight, 0, 1, 0.5)) * (gathered ? 0.68 : 1);
    if (pitched) stage += 1;
    const note = selection === 'musicbox' && notes && pitched && stage % 4 !== 0
      ? landingBell(at) : undefined;
    const takes = contactTakes.get(of);
    const contact = takes
      ? takes[takes.length === 1 ? 0 : Math.floor(random() * takes.length)]
      : clips[gathered ? 'soft' : kind];
    const rate = takes ? 0.96 + 0.08 * random() : 1;
    const variation = takes ? 0.94 + 0.12 * random() : 1;
    const end = at + contact[1] / rate + roomDelay;
    const contactLevel = kind === 'tap' && !gathered ? level * db(-12) : level * variation;
    take(contact, graph.contacts, at, { pan, level: contactLevel, rate,
      attack: selection === 'kitchen' ? 0.014 : 0 }, takes ? 'contact-takes' : 'table');
    if (note) take(note.clip, graph.chimes, note.when, { pan, level: note.level, rate: note.rate });
    recent.push({ at, end });
    duck(at, end);
  }

  function enqueue(of, { at, pan, weight, copies } = {}, pitched = true) {
    if (!ready() || !assets.has('table')) return;
    const hit = { at: time(at, 0.11), of, kind: Object.hasOwn(materials, of) ? materials[of] : 'crack',
      pan: clamp(pan, -1, 1, 0), weight, copies: clamp(copies, 1, 40, 1), pitched };
    const index = queue.findIndex((next) => next.at > hit.at);
    queue.splice(index < 0 ? queue.length : index, 0, hit);
    if (index === 0 && timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    schedule();
  }

  function advance(until) {
    if (!ready()) return;
    while (icingLine && icingLine.at < until) {
      enqueue('icing', icingLine, false);
      icingLine.at += 0.75;
    }
    while (queue[0]?.at < until) {
      const hit = queue.shift();
      let count = hit.copies;
      while (queue[0]?.at < hit.at + gatherTime) {
        const next = queue.shift();
        count += next.copies;
        if (next.of !== hit.of) hit.of = undefined;
      }
      if (hit.at >= now() - 0.08) place({ ...hit, at: Math.max(now(), hit.at) }, count);
    }
  }

  function schedule() {
    if (offline || timer !== undefined || !ready() || (!queue.length && !icingLine)) return;
    const next = Math.min(queue[0]?.at ?? Infinity, icingLine?.at ?? Infinity);
    timer = setTimeout(() => {
      timer = undefined;
      advance(now() + 0.055);
      schedule();
    }, Math.max(8, (next - now() - 0.04) * 1000));
  }

  function stop() {
    generation += 1;
    resumeRequest?.cancel();
    clearTimeout(timer);
    timer = undefined;
    for (const source of sources) source.stop();
    sources.clear();
    graph?.visible.disconnect();
    globalThis.document?.removeEventListener('visibilitychange', visibility);
    beds.clear();
    bedRequests.clear();
    musicStart = undefined;
    record = undefined;
    lastBells = [];
    queue.length = 0;
    recent = [];
    graph = undefined;
    previousDuck = undefined;
    icingLine = undefined;
    microphone = false;
    talking = false;
    stage = 0;
  }

  function style(value) {
    if (!Object.hasOwn(styles, value)) return selection;
    selection = value;
    if (graph) {
      smooth(graph.carol.gain, levels.music * styles[selection].music);
      smooth(graph.contacts.gain, styles[selection].contact);
      smooth(graph.contactFilter.frequency, selection === 'kitchen' ? 950 : 22000);
    }
    return selection;
  }

  function on(value = true) {
    if (typeof value?.notes === 'boolean') {
      notes = value.notes;
      if (graph) smooth(graph.chimes.gain, Number(notes));
    } else if (typeof value === 'boolean') {
      enabled = value;
      if (!enabled) stop();
    }
  }

  function volume(values = {}) {
    for (const [key, target] of Object.entries({ master: 'master', fire: 'fireLevel', pieces: 'table', music: 'carol' })) {
      if (!Number.isFinite(values[key])) continue;
      levels[key] = clamp(values[key], 0, 1, levels[key]);
      const multiplier = key === 'music' ? styles[selection].music : 1;
      if (graph) smooth(graph[target].gain, levels[key] * multiplier);
    }
  }

  function icing(action, options = {}) {
    if (action === 'stop' || action === false) {
      if (offline && icingLine) advance(time(options.at));
      icingLine = undefined;
    } else if ((action === 'start' || action === true) && ready() && !icingLine) {
      icingLine = { ...options, at: time(options.at, 0.11) };
      schedule();
    }
  }

  return {
    unlock, stop, on, volume, fire, music, advance, style, icing,
    land: ({ of, ...options } = {}) => enqueue(of, options),
    piece: (of, { size, ...options } = {}) => enqueue(of, { ...options, weight: size }, false),
    done({ at } = {}) {
      if (ready() && notes && selection === 'musicbox') {
        const when = time(at);
        if (record || (musicSet === 'gramophone' && beds.has('gramophone'))) {
          const note = landingBell(when);
          if (note) take(note.clip, graph.chimes, note.when, { level: .12, rate: note.rate });
        } else {
          take([bells[0][1], .95], graph.chimes, when, { level: .12 });
        }
      }
    },
    speaking(value, { at } = {}) {
      talking = Boolean(value);
      if (graph) smooth(graph.speech.gain, talking ? db(-10) : 1, time(at), talking ? 0.18 : 0.92);
    },
    listening(value, { at } = {}) {
      const changed = microphone !== Boolean(value);
      microphone = Boolean(value);
      if (!graph) return;
      const when = time(at);
      smooth(graph.mic.gain, microphone ? 0 : 1, when, microphone ? 0.09 : 0.45);
      if (!changed || !record) return;
      if (microphone && when < record.part?.end) {
        const { offset, at: start } = record.part;
        cutRecord(when, 0.09);
        record.paused = { at: when, offset: offset + Math.max(0, when - start) };
      } else if (!microphone && record.paused) {
        const paused = record.paused;
        record.paused = undefined;
        if (when - paused.at < 8) playRecord(assets.get(musicAssets[musicSet]), when, paused.offset);
      }
    },
    get currentTime() { return now(); },
    get recordingsReady() { return loading; },
  };
}

let kitchen;
let preference = true;
let microphone = false;
let activation;
let landingNotes = true;
let choice = 'kitchen';

export function style(value) {
  if (Object.hasOwn(styles, value)) choice = value;
  kitchen?.style(choice);
  return choice;
}

export function on(value = true) {
  if (typeof value === 'boolean') {
    preference = value;
    if (!value) activation = undefined;
  }
  if (typeof value?.notes === 'boolean') landingNotes = value.notes;
  kitchen?.on(value);
}

export function listening(value) {
  microphone = Boolean(value);
  kitchen?.listening(microphone);
}

export async function land(hit) {
  if (!preference || microphone) return;
  if (!kitchen) {
    kitchen = createKitchenSound();
    kitchen.style(choice);
    kitchen.on({ notes: landingNotes });
  }
  if (!activation) {
    const start = kitchen.unlock().then(() => kitchen.recordingsReady).then(() => {
      if (activation !== start || !preference) return;
      kitchen.fire();
      kitchen.music();
    });
    activation = start;
  }
  const request = activation;
  try {
    await request;
  } catch (error) {
    if (activation === request) activation = undefined;
    throw error;
  }
  if (request === activation && preference && !microphone) kitchen.land(hit);
}

export function buildHouse(kitchen, { at = kitchen.currentTime + 0.12, set = 'gramophone' } = {}) {
  kitchen.fire({ at, distance: 1.4 });
  kitchen.music({ at, set });
  const stages = [
    ['gingerbread', 'icing', 'gingerbread', 'gingerbread', 'icing'],
    ['wafer', 'icing', 'gingerbread', 'marshmallow', 'icing'],
    ['gumdrop', 'gumdrop', 'icing', 'marshmallow', 'candy'],
    ['chocolate', 'icing', 'gumdrop', 'candy glass', 'marshmallow'],
    ['candy', 'icing', 'gumdrop', 'candy', 'sugar snow'],
  ];
  const spacing = [0, 0.82, 0.86, 1.64, 2.46, 2.50, 3.44, 4.38, 5.57, 5.62];
  stages.forEach((stage, pass) => {
    spacing.forEach((offset, index) => {
      kitchen.land({
        of: stage[index % stage.length],
        at: at + 0.62 + pass * 6.63 + offset,
        weight: 0.39 + (index % 5) * 0.115,
        pan: ((index * 5) % 11 - 5) * 0.065,
      });
    });
  });
}
