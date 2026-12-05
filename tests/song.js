// A generated test song: a quiet pad for 8s, then 10s of loud drums at 150 bpm over a bass note
function makeSong() {
  const rate = 22050, seconds = 18, n = rate * seconds;
  const data = Buffer.alloc(44 + n * 2);
  data.write('RIFF', 0); data.writeUInt32LE(36 + n * 2, 4); data.write('WAVE', 8);
  data.write('fmt ', 12); data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22);
  data.writeUInt32LE(rate, 24); data.writeUInt32LE(rate * 2, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34);
  data.write('data', 36); data.writeUInt32LE(n * 2, 40);
  let seed = 1;
  const noise = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 * 2 - 1; };
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    let v;
    if (t < 8) {
      v = 0.03 * Math.sin(2 * Math.PI * 220 * t);
    } else {
      const sinceHit = (t - 8) % 0.4; // 150 bpm
      v = 0.3 * Math.sin(2 * Math.PI * 110 * t) + 0.65 * noise() * Math.exp(-sinceHit * 25);
    }
    data.writeInt16LE(Math.max(-1, Math.min(1, v)) * 32767, 44 + i * 2);
  }
  return data;
}

module.exports = { makeSong };
