// Sound-effect cue sheet. Times are film time τ, copied from the constants in film/*.js
// (CLICK18, TYPED, SEARCH_AT …); sync.js maps them onto song time. Retime a shot → update it here too.
// Pitched cues sit in the song's key, D major (pentatonic D E F# A B), measured from audio/music.wav.
// Usage: node audio/cues.js   → writes audio/timeline.json for audio/sfx.py
global.window = {};
require('../film/sync.js');
const fs = require('fs');
const { tOf } = window.Sync;

const MOOD_NOTE = { '-2': 'D5', '-1': 'E5', 0: 'F#5', 1: 'A5', 2: 'B5' };
const WEEK = [0, 1, -1, 2, 1, 2, 2];                      // real moods of 15–21 July
const cues = [];
const cue = (tau, sound, opt = {}) => cues.push({ tau, sound, ...opt });

// Shot 0 · bare Obsidian: the link blooms into the first colour of the film, then the dive.
cue(5.30, 'pluck', { note: 'A5' });
cue(6.20, 'riser', { len: 1.3, db: -24 });
// Shot 1 · pull back to the month.
cue(8.40, 'whoosh', { len: 2.6, db: -22 });
// Shot 2 · callouts pop on the beat, rising through the scale.
['F#5', 'A5', 'B5', 'D6'].forEach((note, i) => cue(15.625 + i * 0.625 + 0.08, 'pop', { note }));
cue(21.80, 'swish', { len: 0.4, dir: 'close' });
// Shot 3 · open 18, create 24.
cue(23.00, 'click');
cue(23.08, 'swish', { len: 0.45, dir: 'open' });
cue(27.30, 'swish', { len: 0.45, dir: 'close' });
cue(28.50, 'click');
cue(28.60, 'pop', { note: 'A4', db: -16 });
cue(29.45, 'click');
cue(29.60, 'pluck', { note: 'A5', db: -15 });
cue(29.72, 'pluck', { note: 'D6', db: -15 });
cue(29.78, 'swish', { len: 0.4, dir: 'open', db: -25 });
cue(31.20, 'swish', { len: 0.4, dir: 'close', db: -25 });
// Shot 4 · the mood dot splits into the scale; the week lands and plays its own moods.
cue(32.20, 'whoosh', { len: 1.2, db: -24 });
cue(33.00, 'pop', { note: 'B5', db: -16 });
['D5', 'E5', 'F#5', 'A5', 'B5'].forEach((note, i) => cue(34.0 + i * 0.06, 'pluck', { note, db: -17 }));
cue(35.40, 'swish', { len: 0.5, dir: 'open', db: -26 });
WEEK.forEach((score, i) => cue(36.9 + i * 0.15, 'pluck', { note: MOOD_NOTE[score], db: -19 }));
cue(39.20, 'swish', { len: 0.6, dir: 'close', db: -25 });
// Shot 5 · weather card, then 去年今日 blooms and three memories drop in.
cue(39.30, 'whoosh', { len: 1.2, db: -24 });
cue(40.30, 'swish', { len: 0.5, dir: 'open' });
cue(42.20, 'tap', { db: -17 });
cue(42.50, 'swish', { len: 0.5, dir: 'open' });
[0, 1, 2].forEach((i) => cue(43.125 + i * 0.625 + 0.15, 'drop'));
cue(46.50, 'swish', { len: 0.45, dir: 'close', db: -25 });
// Shot 6 · whip pan, search "Loop", filter 很好.
cue(47.00, 'whoosh', { len: 0.9, db: -18, pan: 'lr' });
cue(48.60, 'click');
[49.0, 49.15, 49.3, 49.45].forEach((tau, i) => cue(tau, 'key', { seed: i }));
cue(50.05, 'swish', { len: 0.5, dir: 'close' });
cue(51.00, 'click');
cue(51.70, 'click');
cue(51.80, 'swish', { len: 0.5, dir: 'close' });
// Shot 7 · desktop shrinks into the phone; three taps; ride cell 18 in.
cue(57.30, 'whoosh', { len: 1.3, db: -22 });
cue(58.60, 'tap');
cue(61.90, 'tap');
cue(63.75, 'tap');
cue(63.90, 'riser', { len: 1.0, db: -25 });
// Shot 8 · the cell flips to raw Markdown; the window opens, then shrinks into a file.
cue(66.00, 'flip');
cue(66.40, 'swish', { len: 0.6, dir: 'open', db: -25 });
cue(72.00, 'whoosh', { len: 0.9, db: -21 });
cue(72.70, 'tick');
// Shot 9 · the logo closes around the lens and locks on the last chord.
cue(74.30, 'swish', { len: 0.5, dir: 'open', db: -24 });
cue(75.00, 'chime', { notes: ['D5', 'A5', 'D6'] });

const events = cues.map((c) => ({ ...c, t: +tOf(c.tau).toFixed(4) })).sort((a, b) => a.t - b.t);
fs.writeFileSync(__dirname + '/timeline.json', JSON.stringify({ duration: window.Sync.END_T, events }, null, 1));
console.log(`audio/timeline.json: ${events.length} events, ${events[0].t}s … ${events[events.length - 1].t}s`);
