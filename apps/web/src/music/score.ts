// 川国三调。按场景在 Worker 中合成一轮，随机变化只用于音色，固定种子保证每次试听一致。
export type Track = 'quiet' | 'travel' | 'battle';
export type MusicLoop = { sr: number; left: Float32Array<ArrayBuffer>; right: Float32Array<ArrayBuffer> };
export function renderLoop(track: Track): MusicLoop {
  const id = { quiet: 0, travel: 1, battle: 2 }[track];
  const sr = 24000,
    seconds = [80, 60, 48][id],
    N = sr * seconds;
  const n = N + sr * 12,
    L = new Float32Array(n),
    R = new Float32Array(n);
  const { exp, sqrt, min, max, pow, round, sin, cos, PI } = Math;
  const tau = 2 * PI;
  let seed = 271828 + id;
  function rand() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function signed() {
    return rand() * 2 - 1;
  }
  const tab = new Float32Array(32768);
  for (let i = 0; i < tab.length; i++) tab[i] = sin((tau * i) / 32768);
  function s(p: number) {
    return tab[(p * 32768) & 32767];
  }
  function ramp(x: number) {
    return x > 1 ? 1 : x < 0 ? 0 : x * x * (3 - 2 * x);
  }
  function freq(note: number) {
    return 440 * pow(2, (note - 69) / 12);
  }
  // 每声部单独落位，保留中间的位置给箫声。
  function mix(buf: Float32Array, when: number, amp: number, pan: number) {
    const a = amp * sqrt((1 - pan) * 0.5),
      b = amp * sqrt((1 + pan) * 0.5);
    const start = round(when * sr);
    for (let j = 0; j < buf.length; j++) {
      let k = start + j;
      if (k < 0) k += N;
      L[k] += buf[j] * a;
      R[k] += buf[j] * b;
    }
  }
  // 拨弦，按音区和力度调节弦身共振、泛音和退音。mode 1 短拨，2 泛音。
  function silk(time: number, note: number, vel: number, pan: number, mode = 0, bend = 0) {
    const f = freq(note) * (1 + signed() * 0.0009),
      short = mode === 1,
      chime = mode === 2;
    const decay = (short ? 0.38 : chime ? 1.12 : 0.94) * pow(240 / f, 0.25);
    const len = round(sr * decay * 7),
      w = new Float32Array(len);
    const pick = 0.14 + rand() * 0.07,
      bright = 0.68 + vel * 0.33;
    const pitch = new Float32Array(len);
    let p = 0,
      a = 1,
      u = 1,
      d = exp(-1 / (0.028 * sr)),
      e = exp(-1 / (0.081 * sr)),
      noise = 0,
      prev = 0;
    for (let j = 0; j < len; j++) {
      const t = j / sr;
      p += (f / sr) * (1 + 0.008 * a + bend * u + 0.0037 * s(t * 4.51) * ramp((t - 0.2) * 3) * bend * 16);
      pitch[j] = p;
      a *= d;
      u *= e;
      if (j < sr * 0.11) {
        const r = signed();
        noise = noise * 0.79 + 0.21 * r;
        w[j] = (0.47 * noise + 0.033 * (r - prev)) * a * (chime ? 0.18 : 1);
        prev = r;
      }
    }
    const partials = chime
      ? [1, 2.007, 2.993, 4.21, 5.42, 6.8, 8.11]
      : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18];
    const strengths = chime
      ? [1, 0.16, 0.26, 0.056, 0.049, 0.036, 0.011]
      : [
          1, 0.58, 0.41, 0.29, 0.195, 0.183, 0.117, 0.13, 0.094, 0.064, 0.09, 0.046, 0.068, 0.046, 0.05,
          0.035, 0.031, 0.026,
        ];
    for (let h = 0; h < partials.length; h++) {
      const r = partials[h] * (1 + (chime ? 0 : 0.000066 * h * h));
      if (f * r > 10400) break;
      const weight =
        h === 0
          ? 1
          : chime
            ? 1
            : (0.26 + 0.82 * Math.abs(s(r * pick * 0.5))) * bright * (f * r > 3500 ? 0.64 : 1);
      let v = strengths[h] * weight,
        phi = rand() * 0.07,
        drop = exp(-(1 + 0.41 * h + 0.047 * h * h) / (decay * sr));
      const end = min(len, round((8 * decay * sr) / (1 + h * 0.4 + h * h * 0.047)));
      for (let j = 0; j < end; j++) {
        w[j] += v * s(pitch[j] * r + phi);
        v *= drop;
      }
    }
    // 木腔短促的共鸣和触弦声。
    let z = rand(),
      b1 = 0,
      b2 = 0,
      c1 = 0,
      c2 = 0;
    const pole = 1.967 * cos((tau * (short ? 711 : 437)) / sr),
      pole2 = 1.938 * cos((tau * 1267) / sr);
    if (!chime)
      for (let j = 0; j < sr * 0.115; j++) {
        const strike = signed() * (1 - j / (sr * 0.115)) ** 5;
        const body = 0.015 * strike + pole * b1 - 0.96745 * b2;
        const click = 0.029 * strike + pole2 * c1 - 0.93996 * c2;
        b2 = b1;
        b1 = body;
        c2 = c1;
        c1 = click;
        w[j] += 0.54 * b1 + 0.41 * c1;
      }
    for (let j = 0; j < len; j++) {
      const t = j / sr;
      w[j] *=
        ramp(t * (chime ? 50 : short ? 530 : 400)) * ramp((len - j) / 750) * (0.87 + 0.13 * s(z + t * 0.83));
    }
    mix(w, time, vel * (chime ? 0.66 : 0.83) * pow(240 / f, 0.23), pan);
  }
  // 一管气息。噪声经两组管腔共振，气音略早于基音，长音有迟到的揉音。
  function xiao(time: number, note: number, dur: number, vel: number, pan: number, scoop: number) {
    const f = freq(note),
      w = new Float32Array(round(sr * (dur + 0.23)));
    const rate = 4.55 + rand() * 0.66,
      off = rand(),
      detune = signed() * 0.002;
    let breath = 0,
      air = 0,
      air2 = 0,
      x = 0,
      y = 0,
      px = 0,
      py = 0,
      p = 0;
    const c1 = 1.88 * cos((tau * f * 1.07) / sr),
      c2 = 1.65 * cos((tau * 2190) / sr);
    for (let j = 0; j < w.length; j++) {
      const t = j / sr;
      breath = 0.988 * breath + 0.012 * signed();
      const input = signed(),
        old = x;
      x = 0.061 * input + c1 * x - 0.8836 * px;
      px = old;
      const last = y;
      y = 0.19 * input + c2 * y - 0.680625 * py;
      py = last;
      air = air * 0.7 + 0.3 * x;
      air2 = air2 * 0.49 + 0.51 * y;
      const vibr = s(rate * t + off + 0.075 * s(0.93 * t)),
        long = ramp((t - 0.15) / 0.49);
      const level =
        ramp((t - 0.017) / min(0.113, 0.22 * dur)) * ramp((dur + 0.2 - t) / min(0.37, dur * 0.49 + 0.091));
      const curve = 1 - ramp(t / 0.187);
      p +=
        (f / sr) *
        (1 +
          detune +
          scoop * curve * curve +
          0.0049 * vibr * long +
          0.0018 * s(1.5 * t + off) +
          0.024 * breath -
          0.008 * ramp((t - dur + 0.04) / 0.23));
      const core =
        s(p + 0.007 * air) +
        (0.077 + 0.048 * level) * s(2 * p + 0.021) +
        0.041 * s(3 * p + 0.17) +
        0.022 * s(4 * p) +
        0.01 * s(5 * p + 0.26);
      w[j] =
        level * (0.94 + 0.036 * long * vibr + 0.037 * s(1.88 * t) + 0.33 * breath) * core +
        (0.15 * air + 0.235 * air2) * ramp(t / 0.04) * (0.81 + 1.02 * curve) * ramp((dur + 0.141 - t) / 0.21);
    }
    mix(w, time - 0.027, vel * 0.502 * pow(360 / f, 0.035), pan);
  }
  // 长弦底。多根弦各有微小音差，左右声部独立起落。
  function mist(time: number, note: number, dur: number, vel: number, pan: number, bass = false) {
    const f = freq(note),
      rise = bass ? 0.29 : min(1.08, dur * 0.39),
      rel = bass ? 0.87 : 1.64;
    for (let v = 0; v < 2; v++) {
      const w = new Float32Array(round(sr * (dur + rel)));
      const a = rand(),
        b = rand(),
        c = rand(),
        rate = 0.24 + rand() * 0.18;
      const step = (f / sr) * (1 + (v - 0.5) * (bass ? 0.0027 : 0.0067));
      let p = a;
      for (let j = 0; j < w.length; j++) {
        const t = j / sr,
          drift = s(rate * t + b);
        p += step * (1 + 0.0017 * drift + 0.001 * s(4.79 * t + c) + 0.0006 * s(5.63 * t + a));
        const amp = ramp(t / rise) * ramp((dur + rel - t) / rel) * (0.83 + 0.17 * s(t * 0.42 + c));
        w[j] =
          amp *
          (s(p) +
            0.294 * s(2 * p + 0.01 * drift) +
            0.147 * s(3 * p + b) +
            0.07 * s(4 * p + c) +
            0.052 * s(5 * p + a) +
            0.021 * s(7 * p + a));
      }
      mix(w, time - rise * 0.53, vel * (bass ? 0.59 : 0.376), pan * 0.62 + (v - 0.5) * (bass ? 0.14 : 1.02));
    }
  }
  // 双面鼓、木边。叠加几组独立衰减的膜振动。
  function drum(time: number, k: number, vel: number, pan: number) {
    const f = [66, 107, 376, 960][k] * (1 + signed() * 0.036),
      d = [0.36, 0.188, 0.061, 0.037][k];
    const w = new Float32Array(round(sr * 6.5 * d));
    let amp = 1,
      u = 1,
      p = 0,
      z = 0,
      y = 0,
      h = 0;
    const loss = exp(-1 / (sr * d)),
      fast = exp(-1 / (sr * 0.021));
    for (let j = 0; j < w.length; j++) {
      const input = signed();
      z = z * 0.89 + 0.11 * input;
      y = y * 0.47 + 0.53 * input;
      p += (f / sr) * (1 + u * (k < 2 ? 1.05 : 0.081) + 0.062 * amp * amp);
      const skin = s(p) + 0.52 * s(1.51 * p) + 0.33 * s(2.08 * p) + 0.19 * s(2.45 * p) + 0.09 * s(3.53 * p);
      const hit =
        k === 3 ? (input - h) * 0.42 + 0.21 * s(p) : skin + u * (k < 2 ? z * 3.81 + (y - z) * 1.03 : y);
      w[j] = hit * amp * ramp(j / 31) * ramp((w.length - j) / 222);
      amp *= loss;
      u *= fast;
      h = input;
    }
    mix(w, time, vel * [1.61, 1.07, 0.5, 0.38][k], pan);
  }
  // 曲谱。以 D 为参照，1…6 是低音区，d e f g a b 是中音区，D E F A 为高音区。
  // 一格一个八分音符，横线延长，点留空，竖线分小节。
  const root = [62, 64, 65][id],
    slots = id === 1 ? 6 : 8,
    bar = seconds / [24, 32, 24][id],
    step = bar / slots;
  const pitches: Record<string, number> = {
    '1': -12,
    '2': -10,
    '3': -8,
    '4': -7,
    '5': -5,
    '6': -3,
    d: 0,
    e: 2,
    f: 4,
    g: 5,
    a: 7,
    b: 9,
    D: 12,
    E: 14,
    F: 16,
    A: 19,
  };
  // 低音、支撑音、三种和声色彩。b 为羽，d 为宫。
  const chords: Record<string, number[]> = {
    b: [-15, -8, -3, 0, 4],
    g: [-19, -12, -5, -3, 4],
    d: [-12, -5, 0, 4, 9],
    a: [-17, -10, -5, -1, 2],
    s: [-17, -10, -5, 0, 2],
    e: [-22, -15, -7, 0, 4],
    f: [-20, -13, -5, -3, 2],
    h: [-20, -12, -5, 0, 4],
    m: [-15, -8, -3, 2, 7],
    q: [-19, -12, -7, -3, 2],
  };
  // x 箫，q 长拨，p 短拨，o 泛音。
  function play(
    start: number,
    notes: string,
    voice: 'x' | 'q' | 'p' | 'o',
    amp: number,
    pan: number,
    shift = 0,
  ) {
    const parts = notes.split('|');
    let previous = -1,
      lastEnd = -2;
    parts.forEach((measure, i) => {
      if (measure.length !== slots) throw Error(measure);
      for (let j = 0; j < slots; j++) {
        if ('.-'.includes(measure[j])) continue;
        let len = 1;
        while (measure[j + len] === '-') len++;
        const pitch = pitches[measure[j]] + root + shift;
        const at = (start + i) * bar + j * step;
        const time = at + 0.018 * signed() + 0.012 * (j % 2) + 0.017;
        const level = amp * (1 + 0.06 * signed()) * (len > 2 ? 1.05 : j % 2 ? 0.89 : 0.97);
        if (!Number.isFinite(pitch)) throw Error(measure);
        const slide = previous > 0 && at - lastEnd < 0.07 && pitch > previous;
        if (voice === 'x') {
          xiao(time, pitch, step * len - 0.076, level, pan, slide ? -0.071 : len > 1 ? -0.048 : -0.008);
        } else {
          const mode = voice === 'p' ? 1 : voice === 'o' ? 2 : 0;
          if (voice === 'q' && slide && len > 2 && pitch - previous > 2)
            silk(time - 0.072, pitch - 2, level * 0.29, pan, 1);
          silk(time, pitch, level, pan + 0.06 * signed(), mode, slide && len > 1 ? -0.056 : 0);
        }
        previous = pitch;
        lastEnd = at + step * len;
      }
    });
  }
  function bed(progression: string, patterns: string[]) {
    const bars = progression.replaceAll(' ', '');
    if (bars.length * slots !== round(seconds / step)) throw Error(bars);
    for (let i = 0; i < bars.length; i++) {
      const chord = chords[bars[i]].map((x) => x + root),
        t = i * bar;
      const air =
        id === 0
          ? i < 4
            ? 0.7
            : i >= 20
              ? 0.57
              : 0.93
          : id === 1
            ? i < 8
              ? 0.61
              : i >= 24
                ? 0.7
                : 1
            : i < 4 || i >= 20
              ? 0.68
              : 1;
      mist(t, chord[0] - (chord[0] >= 50 ? 12 : 0), bar, 0.32 * air, -0.08, true);
      for (let m = 1; m < 5; m++) {
        mist(
          t + 0.042 * m,
          chord[m],
          bar,
          0.258 * air * (m === 4 ? 0.61 : m === 1 ? 0.89 : 1),
          m % 2 ? 0.47 : -0.47,
        );
      }
      const pat = patterns[i % patterns.length];
      if (pat.length !== slots) throw Error(pat);
      for (let j = 0; j < slots; j++) {
        if (pat[j] === '.') continue;
        const index = Number(pat[j]),
          pitch = index < 5 ? chord[index] : chord[index - 5] + 12;
        const amp = [0.48, 0.44, 0.42][id] * (j === 0 ? 1.18 : j % 2 ? 0.72 : 0.93) * (1 + signed() * 0.081);
        silk(
          t + step * j + 0.017 + 0.015 * signed(),
          pitch,
          amp,
          index < 2 ? -0.29 : 0.32,
          id === 0 || j === 0 ? 0 : 1,
        );
      }
    }
  }
  if (id === 0) {
    // 松间一息 · 4/4，72。琴先问，箫隔四小节才答。
    bed('bgds bghs eqda gbem qhga eqsb', [
      '0..1..2.',
      '0...1.3.',
      '01.2...4',
      '0.1..2..',
      '0.1.2...',
      '0..1.3.4',
      '01...2..',
      '0..1....',
    ]);
    play(0, '..5-6-e-|d---6-..|..edf-a-|e----...', 'q', 0.92, -0.17);
    play(4, '..5-6-e-|d---6-..|..5-de--|5----...|..23e-f-|a--fed--|..6-5-d-|e----...', 'x', 1.04, 0.105);
    play(4, 'b---....|..a...f-|d----...|..e.56d-|....b---|.d......|a---....|..6-d-f-', 'q', 0.48, -0.37);
    play(12, '..a-b-E-|D---b-a-|f--aef--|b----...|.a-bD-b-|a--fe-d-|..6-5-e-|d----...', 'x', 0.98, 0.115);
    play(12, '..d.....|......d.|..6.....|..56d-e-|..d.....|........|...de.f-|...a.bD-', 'q', 0.59, -0.39);
    play(20, '..ef6-e-|d---6-..|5---.2-.|6---....', 'q', 0.8, -0.14);
    play(1, '....D---|.....a..|..E-----', 'o', 0.35, 0.52);
    play(7, 'a-----..|....E-..', 'o', 0.36, 0.56);
    play(15, '...F--E-|D-------', 'o', 0.28, 0.51);
    play(21, '..a-----|..E-d---|.b------', 'o', 0.35, 0.38);
  }
  if (id === 1) {
    // 天川灯市 · 6/8，附点四分音符 64。小舟的摇摆节奏。
    bed('dhgb eqsa dhgb qsdd gbda ebga ghsd bqsa', [
      '0.213.',
      '0.21.3',
      '01.2.3',
      '0..13.',
      '0.2134',
      '0.31.2',
      '0.1.23',
      '0.21..',
    ]);
    play(0, 'f-ab-a|e-d.56|d-e.f-|6--...|.6dfe-|d-6.5-|2-56e-|5--...', 'q', 0.89, -0.17);
    play(0, '...D--|......|....a-|.b-a-f|......|...b--|......|.e-fa-', 'o', 0.41, 0.44);
    play(8, '..abE-|D--b-a|f-a.de|6--...|.fe6d-|e-a.b-|a--fe-|d--...', 'x', 1.12, 0.13);
    play(8, 'f-....|.d....|.b....|.56de-|...b--|...d..|......|.5def-', 'p', 0.59, -0.46);
    play(16, 'b-a.Db|a-f...|.abEa-|f--...|e-f.ab|D--b-a|.fae-f|a--...', 'x', 1.05, 0.12);
    play(16, '..d...|...de-|......|.56de-|......|...d--|......|..faD-', 'q', 0.59, -0.31);
    play(24, 'b-D.b-|a-fe-d|e-56e-|d--...|..5-6e|d-6.5-|2-5de-|5--...', 'q', 0.89, -0.16);
    play(24, '......|....a-|......|.abED-|b--...|....d-|....a-|.e-a--', 'o', 0.41, 0.41);
    for (let i = 0; i < 32; i++) {
      if (i >= 4 && i < 28) {
        drum(i * bar + 0.018, 1, 0.225, -0.16);
        drum(i * bar + 3 * step + 0.02, 2, 0.25, 0.27);
        if (i % 2 === 0) drum(i * bar + 5 * step + 0.016, 2, 0.125, 0.26);
      }
    }
  }
  if (id === 2) {
    // 弓弦短奏，鼓点后用低音弦接住。两侧错开少许。
    function bow(time: number, note: number, level: number, pan: number, long: boolean) {
      const dur = long ? 0.397 : 0.193,
        w = new Float32Array(round(sr * dur));
      const f = freq(note) * (1 + 0.002 * signed());
      for (let h = 1; h <= 13; h++) {
        let p = rand(),
          step = ((f * h) / sr) * (1 + 0.001 * signed()),
          v = pow(h, -1.02);
        for (let j = 0; j < w.length; j++) {
          p += step;
          w[j] += s(p) * v;
        }
      }
      let grit = 0;
      for (let j = 0; j < w.length; j++) {
        const t = j / sr;
        grit = 0.62 * grit + signed() * 0.38;
        w[j] =
          (w[j] + 0.19 * grit) * ramp(t / 0.027) * ramp(1 - t / dur) * (1 - 0.25 * ramp((t - 0.055) / 0.04));
      }
      mix(w, time, level, pan);
    }
    function swell(t: number) {
      for (let channel of [-1, 1]) {
        const w = new Float32Array(round(3.2 * sr));
        let x = 0,
          old = 0,
          lo = 0;
        for (let j = 0; j < w.length; j++) {
          let phase = j / sr - 1.16,
            y = signed();
          x += 0.43 * (y - x);
          lo += 0.19 * (x - lo);
          const shape = phase < 0 ? ramp(1 + phase / 1.16) ** 2 : exp(-phase * 3);
          w[j] = (0.85 * (x - lo) + 0.14 * (y - old)) * shape;
          old = y;
        }
        mix(w, t - 1.16, 0.42, 0.74 * channel);
      }
    }
    // 问鼎风雷 · 4/4，120。前三拍的问句变作弦与鼓的重音。
    const ground = 'bgbsbghsbgedqdbsghebqfmb';
    bed(ground, [
      '0.121.32',
      '01.31.2.',
      '0.12.132',
      '01.2.31.',
      '012.1.32',
      '0.13.12.',
      '01.21.42',
      '0.1..21.',
    ]);
    play(0, '5.6.e-d-|6---..35|6.ede-f-|e---....', 'q', 0.89, -0.18);
    play(4, '5-6-e-d-|6---..5-|d-ed5-6-|e----...|..6-de-f|a---f-e-|6-5-de--|f----...', 'x', 1.25, 0.09, 12);
    play(4, '......b-|..a.f...|........|..efabe-|f-......|...d....|..a.....|..a-b-D-', 'p', 0.69, -0.44);
    play(12, 'a-b-E-D-|b---..a-|f-a.b-D-|E----...|F--E.D-b|a---f-e-|.6de.f-a|b----...', 'x', 1.27, 0.08);
    play(12, '5-6-e-d-|6---..5-|3-5.6-d-|e----...|f--e.d-6|5---3-2-|.6de.f-a|b----...', 'q', 0.62, 0.31);
    play(12, '..d...d.|..6...5.|..d...e.|..efabD-|..d...6.|..a...d.|..6...e.|..de5-6-', 'q', 0.67, -0.38);
    play(20, 'a-b-E-D-|a-fe5---|.56-e-d-|6---....', 'q', 0.88, -0.13);
    play(3, '...E----', 'o', 0.53, 0.5);
    play(11, '..abE---', 'o', 0.5, 0.49);
    play(19, '...D--b-|...a----', 'o', 0.49, 0.48);
    for (let i of [0, 4, 12, 16, 20]) swell(i * bar);
    for (let i = 0; i < 24; i++) {
      const base = chords[ground[i]][0] + root;
      const rhythm = ['X.xX..x.', 'Xx..X.x.', 'X..X.xx.', 'Xx..x...'][i % 4];
      for (let j = 0; j < 8; j++) {
        if (rhythm[j] === '.' || (i >= 20 && j > 2)) continue;
        const beat = bar * i + j * step + 0.006,
          strong = rhythm[j] === 'X';
        const vol = (strong ? 0.46 : 0.31) * (i < 4 ? 0.68 : i < 12 ? 0.92 : 1.15);
        bow(beat, base + (j === 6 ? 7 : 0), vol, -0.44, strong);
        bow(beat + 0.012, base + (j === 6 ? 7 : 12), vol * 0.67, 0.52, strong);
        if (i >= 12 && i < 20 && j % 2 === 0) bow(beat + 0.009, base + 7, vol * 0.48, 0.25, false);
      }
      const beat = ['X..o..x.', 'X.x..o..', 'X..oX..x', 'X.x..oox'][i % 4];
      const scale = i < 4 ? 0.81 : i < 12 ? 0.96 : i < 20 ? 1.08 : 0.8;
      for (let j = 0; j < 8; j++) {
        const t = bar * i + step * j + 0.014 + 0.008 * signed();
        if (beat[j] !== '.')
          drum(
            t,
            beat[j] === 'o' ? 1 : 0,
            (beat[j] === 'X' ? 0.77 : 0.51) * scale,
            beat[j] === 'o' ? 0.27 : -0.09,
          );
        if (i >= 4 && i < 20) {
          if (j === 2 || j === 6) drum(t, 2, 0.36, 0.36);
          if (j % 2 === 1) drum(t, 3, 0.28, -0.45);
        }
        if (i % 4 === 3 && j >= 6) drum(t + step / 2, 1, 0.36 + (j - 6) * 0.1, -0.24);
      }
    }
  }
  // 极轻的风与溪水，细流的高音由随机水泡合成。
  if (id !== 2) {
    for (let side of [0, 1]) {
      const buf = side ? R : L;
      let lo = 0,
        hi = 0,
        wind = 0;
      for (let i = 0; i < N; i++) {
        let r = signed();
        lo += 0.13 * (r - lo);
        hi += 0.65 * (r - hi);
        wind += 0.046 * (r - wind);
        const t = i / N;
        const a = 0.63 + 0.21 * s(5 * t + side * 0.25) + 0.16 * s(13 * t);
        buf[i] += (0.121 * wind + 0.034 * lo + 0.006 * hi) * a * ramp(i / 6000) * ramp((N - i) / 6000);
      }
      for (let k = 0; k < (id ? 90 : 340); k++) {
        const start = rand() * (seconds - 0.208),
          f = 620 + 1320 * rand(),
          a = 0.003 + 0.024 * rand() ** 4;
        for (let j = 0; j < sr * 0.2; j++) {
          let t = j / sr;
          buf[round(start * sr) + j] += a * ramp(t * 650) * exp(-t * 45) * s(t * f * (1 + t * 1.43));
        }
      }
    }
  }
  // 山谷反射。立体声早期反射、节拍回声、八路正交反馈和高频吸收。
  const dry = new Float32Array(n);
  for (let i = 0; i < n; i++) dry[i] = (L[i] + R[i]) * 0.56;
  const delay = round(step * 1.5 * sr);
  const taps = [863, 991, 1151, 1259, 1439, 1553, 1801, 2027];
  const lines = taps.map((l) => new Float32Array(l)),
    pointer = new Int32Array(8),
    gains = taps.map((l) => pow(0.001, l / sr / [4.48, 3.51, 3.96][id]));
  const y = new Float64Array(8);
  const wet = [0.355, 0.273, 0.28][id];
  let low = 0,
    sl = 0,
    sp = 0,
    sr1 = 0,
    sr2 = 0;
  function tap(i: number) {
    return i < 0 ? 0 : dry[i];
  }
  for (let i = 0; i < n; i++) {
    low += 0.032 * (dry[i] - low);
    let sum = 0;
    for (let h = 0; h < 8; h++) {
      y[h] += 0.59 * (lines[h][pointer[h]] - y[h]);
      sum += y[h];
    }
    const excitation = (tap(i - 737) - low * 0.61 + tap(i - 1225) * 0.38) * 0.46;
    for (let h = 0; h < 8; h++) {
      lines[h][pointer[h]] = (sum * 0.25 - y[h]) * gains[h] + (h % 2 ? -1 : 1) * excitation;
      if (++pointer[h] === taps[h]) pointer[h] = 0;
    }
    const left =
      tap(i - 397) * 0.56 +
      tap(i - 1103) * 0.34 +
      tap(i - 1651) * 0.3 +
      tap(i - delay) * 0.56 +
      tap(i - delay * 3) * 0.113;
    const right =
      tap(i - 571) * 0.52 +
      tap(i - 971) * 0.37 +
      tap(i - 1871) * 0.32 +
      tap(i - 2 * delay) * 0.33 +
      tap(i - delay - 477) * 0.26;
    let a = L[i] + wet * (left + 0.48 * (y[0] + y[1] - y[2] - y[3] + y[4] + y[5] - y[6] - y[7]));
    let b = R[i] + wet * (right + 0.48 * (y[0] - y[1] - y[2] + y[3] + y[4] - y[5] - y[6] + y[7]));
    sl += 0.0073 * (a - sl);
    sr1 += 0.0073 * (b - sr1);
    sp += 0.86 * (a - sl - sp);
    sr2 += 0.86 * (b - sr1 - sr2);
    L[i] = sp;
    R[i] = sr2;
  }
  // 末尾的余音平移一轮叠回开头，不截断混响。
  let sum = 0;
  for (let i = 0; i < N; i++) {
    if (i < n - N) {
      let a = ramp((n - N - i) / sr);
      L[i] += L[N + i] * a;
      R[i] += R[N + i] * a;
    }
    sum += L[i] * L[i] + R[i] * R[i];
  }
  const gain = 0.108 / sqrt(sum / (2 * N));
  for (let i = 0; i < N; i++) {
    L[i] = 0.91 * Math.tanh(L[i] * gain);
    R[i] = 0.91 * Math.tanh(R[i] * gain);
  }
  return { sr, left: L.slice(0, N), right: R.slice(0, N) };
}
