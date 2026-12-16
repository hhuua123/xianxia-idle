// Draw the original landscape panels and gilt seals with Canvas 2D.
// Run from repository root with node scripts/renown-art.cjs.
const fs = require('node:fs');
const { chromium } = require(
  require.resolve('@playwright/test', { paths: [process.cwd() + '/apps/web'] }),
);
const dest = 'apps/web/public/assets/renown';
fs.mkdirSync(dest, { recursive: true });
async function draw() {
  const canvas = document.createElement('canvas'),
    c = canvas.getContext('2d');
  const out = {};
  let seed = 4729;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const fill = (color, shape) => {
    c.fillStyle = color;
    c.fill(new Path2D(shape));
  };
  const stroke = (color, line, width = 1) => {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke(new Path2D(line));
  };
  const grad = (x, y, u, v, ...colors) => {
    const g = c.createLinearGradient(x, y, u, v);
    colors.forEach((a, i) => g.addColorStop(i / (colors.length - 1), a));
    return g;
  };
  const disk = (x, y, r, color) => {
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = color;
    c.fill();
  };
  const line = (points) => 'M' + points.map((x) => x.join(' ')).join('L');
  function save(name, format = 'png') {
    out[name + '.' + format] = canvas.toDataURL('image/' + format, 0.91).split(',')[1];
  }
  function pagoda(x, y, s, n, ink) {
    c.save();
    c.translate(x, y);
    c.scale(s, s);
    for (let j = 0; j < n; j++) {
      const a = 1 - j * 0.11;
      c.save();
      c.translate(0, -j * 26);
      c.scale(a, 1);
      fill(ink, 'M-31 0V-26H31V0Z M-41 -4H41V1H-41Z');
      for (let i = -24; i <= 24; i += 8) fill(i % 16 ? '#ffdfa1' : '#b36a36', 'M' + i + ' -17h3v11h-3z');
      stroke(ink, 'M-40 -9H40 M-38 -13V-4M38 -13V-4', 2);
      fill(ink, 'M-53 -32Q-34 -21 -8 -44L0 -51 8 -44Q34 -21 53 -32Q42 -20 25 -20H-25Q-42 -20 -53 -32Z');
      stroke('#f2cb8a', 'M-53 -32Q-34 -21 -8 -44L0 -51 8 -44Q34 -21 53 -32', 1.6);
      for (let i of [-47, 47]) {
        stroke('#cb935d', 'M' + i + ' -28v7');
        disk(i, -20, 2, '#ffcf87');
      }
      c.restore();
    }
    stroke(ink, 'M0 ' + (-26 * n - 21) + 'v-18', 2.5);
    disk(0, -26 * n - 38, 2.8, ink);
    c.restore();
  }
  function pine(x, y, scale, ink) {
    c.save();
    c.translate(x, y);
    c.scale(scale, scale);
    fill(ink, 'M-6 1Q6 -43 -15 -77L-6 -110 2 -130 -9 -76Q13 -35 6 0Z');
    for (let i = 0; i < 9; i++) {
      const u = (i % 2 === 0 ? 1 : -1) * (36 - i * 3 + 9 * rnd()),
        v = -41 - 10 * i - rnd() * 8;
      stroke(ink, 'M-4 ' + (v + 17) + ' Q' + u * 0.8 + ' ' + (v + 13) + ' ' + u + ' ' + v, 2.8);
      for (let j = 0; j < 24; j++) {
        const dx = (rnd() - 0.5) * (48 - i * 2);
        disk(u + dx, v + Math.abs(dx) * 0.28 + rnd() * 6, 1 + rnd() * 5, ink);
      }
    }
    c.restore();
  }
  for (const theme of [0, 1, 2]) {
    canvas.width = 1080;
    canvas.height = 330;
    const warm = theme === 2,
      dark = ['#102e2d', '#142f38', '#392027'][theme];
    const sky = warm ? '#e7ab72' : theme === 1 ? '#b4cbc0' : '#8fb9a4';
    c.fillStyle = grad(780, 0, 866, 290, warm ? '#844634' : '#39675e', sky, '#f3ddb1');
    c.fillRect(0, 0, 1080, 330);
    const sun = warm ? 795 : theme === 1 ? 685 : 803;
    for (let r = 111; r > 55; r -= 3) disk(sun, 107, r, '#ffe1a009');
    disk(sun, 107, 56, '#ffe1a2');
    for (let j = 0; j < 44; j++) {
      let x = rnd() * 1060,
        y = 48 + rnd() * 176;
      fill('#fff4c835', 'M' + x + ' ' + y + 'q24 -6 95 -2l60 2q-23 3 -155 0');
    }
    for (let i = 0; i < 5; i++) {
      const peaks = [];
      let noise = 0;
      for (let x = 0; x <= 1086; x += 3) {
        noise = 0.83 * noise + 7 * (rnd() - 0.5);
        const y =
          134 +
          i * 38 +
          35 * Math.sin(x * 0.013 + i * 2) +
          20 * Math.cos(x * 0.029 - i * 2) +
          10 * Math.sin(x * 0.061 + i) +
          noise;
        peaks.push([x, y]);
      }
      const palette = warm
        ? ['#c48b61', '#a56446', '#884238', '#562e2b', '#351f24']
        : ['#7da290', '#567f72', '#325c55', '#214543', '#102e2d'];
      fill(
        grad(0, 90 + i * 38, 0, 286 + i * 26, palette[i], i < 3 ? sky : dark),
        line(peaks) + 'V332H0Z',
      );
      for (const [x, y] of peaks) {
        if (rnd() < 0.45) fill('#fff2c813', 'M' + x + ' ' + y + 'l-6 28 10 -20Z');
        if (i > 1 && rnd() < 0.24) pine(x, y + 3, rnd() * 0.095 + 0.035, palette[i]);
      }
      if (i < 4)
        for (let j = 0; j < 8; j++) {
          const y = 164 + i * 31 + 25 * rnd(),
            x = rnd() * 970;
          fill('#fff5cf24', 'M' + x + ' ' + y + 'q85 -8 218 -2l112 1q-113 4 -330 1');
        }
    }
    const x = theme === 1 ? 617 : 916;
    fill(dark, 'M' + (x - 157) + ' 330l65 -60 52 -57 79 -9 79 37 28 89Z');
    pagoda(x, 214, theme === 1 ? 0.75 : 1.05, theme === 1 ? 2 : 4, dark);
    pagoda(x - 66, 259, 0.58, 2, dark);
    for (let j = 0; j < 47; j++) pine(x - 42 - rnd() * 90, 234 + rnd() * 113, rnd() * 0.32 + 0.1, dark);
    pine(1052, 339, 1.62, dark);
    pine(996, 339, 0.96, dark);
    pine(531, 350, 0.7, dark);
    for (let j = 0; j < 6; j++) {
      const x = theme === 1 ? 735 + rnd() * 75 : 630 + rnd() * 143,
        y = 35 + rnd() * 83;
      stroke(dark, 'M' + x + ' ' + y + 'q6 0 10 5q6 -8 11 -8', 1.6);
    }
    c.fillStyle = grad(0, 0, 810, 0, dark, dark + 'ed', dark + '93', dark + '00');
    c.fillRect(0, 0, 1080, 330);
    for (let i = 0; i < 31000; i++) {
      c.fillStyle = rnd() > 0.5 ? '#fff4c516' : '#0c231a18';
      c.fillRect(rnd() * 1080, rnd() * 330, 1.4, 1.4);
    }
    save(['peaks', 'guest', 'pavilion'][theme], 'webp');
  }
  for (let i = 0; i < 9; i++) {
    canvas.width = 160;
    canvas.height = 160;
    const gold = grad(10, 0, 132, 154, '#96572d', '#ffedb7', '#d3994b', '#fff0b4', '#9f5933');
    const jade = [
      '#758483',
      '#647d66',
      '#397e79',
      '#266c84',
      '#4f648a',
      '#77557e',
      '#9b483a',
      '#ad7227',
      '#b45238',
    ][i];
    const base = grad(50, 0, 95, 157, jade, '#162d2d');
    if (i === 8) {
      fill(base, 'M8 40L138 24 151 118 20 135Z');
      stroke(gold, 'M8 40L138 24 151 118 20 135Z', 5);
      fill('#ffe1a4', 'M13 43L135 28 74 94Z');
      stroke(gold, 'M22 129L62 82M146 114L94 78', 3);
      disk(79, 85, 24, gold);
      disk(79, 85, 21, '#a43327');
      fill('#ffe4a7', 'M63 91L75 77 79 82 85 70 96 91 85 81 80 91 75 86Z');
      save('letter');
      continue;
    }
    const rim = (r) =>
      line(
        Array.from({ length: 8 }, (_, j) => [
          80 + r * Math.sin(((j + 0.5) * Math.PI) / 4),
          80 - r * Math.cos(((j + 0.5) * Math.PI) / 4),
        ]),
      ) + 'Z';
    fill(gold, rim(77));
    fill(base, rim(71));
    stroke(gold, rim(65), 1.5);
    if (i >= 3)
      for (let j = 0; j < 8; j++) {
        c.save();
        c.translate(80, 80);
        c.rotate((j * Math.PI) / 4);
        fill(gold, 'M0 -80L6 -69 0 -62 -6 -69Z');
        c.restore();
      }
    disk(80, 71, 34, '#fff1bb16');
    disk(90, 58, 12 + i, '#ffe7a4');
    fill(jade, 'M29 91L60 65 83 84 99 67 133 94Z');
    fill(
      gold,
      'M25 102L50 83 55 90 74 51 99 91 110 77 135 103 110 88 95 105 74 76 65 90 75 67 52 106 49 95Z',
    );
    stroke(gold, 'M39 110Q55 103 81 110T119 109 M57 119Q67 115 82 119T104 118', 2.3);
    for (let k = 0; k <= i; k++) {
      const x = 80 - i * 6 + k * 12,
        y = 33 + Math.abs(x - 80) * 0.22;
      fill(gold, 'M' + x + ' ' + (y - 4.5) + 'l3.8 5 -3.8 5 -3.8 -5Z');
    }
    save('seal-' + i);
  }
  return out;
}
(async () => {
  const b = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await b.newPage();
    for (const [f, bytes] of Object.entries(await page.evaluate(draw)))
      fs.writeFileSync(dest + '/' + f, Buffer.from(bytes, 'base64'));
  } finally {
    await b.close();
  }
})();
