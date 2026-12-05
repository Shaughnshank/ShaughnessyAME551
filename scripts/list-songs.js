// Rebuilds songs/songs.json from the audio and video files in songs/. The site can't list a folder by itself, so run
// this after adding or removing songs:  npm run songs
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'songs');
const playable = ['.mp3', '.m4a', '.aac', '.wav', '.ogg', '.oga', '.flac', '.mp4', '.m4v', '.webm', '.mov'];
const files = fs.readdirSync(dir).filter((f) => playable.includes(path.extname(f).toLowerCase())).sort();
fs.writeFileSync(path.join(dir, 'songs.json'), `${JSON.stringify(files, null, 2)}\n`);
console.log(`songs/songs.json lists ${files.length} song(s)`);
for (const f of files) console.log(`  ${f}`);
