// Takes the bytes of a page: a picture becomes a PNG by ffmpeg, everything else a file.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
export const png = (file, w, h, bytes) =>
  new Promise((done) => {
    const p = spawn(
      'ffmpeg',
      [
        '-v',
        'error',
        '-y',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgba',
        '-s',
        `${w}x${h}`,
        '-i',
        '-',
        '-frames:v',
        '1',
        '-pix_fmt',
        'rgb24',
        file,
      ],
      { stdio: ['pipe', 'inherit', 'inherit'] },
    );
    p.on('close', done);
    p.stdin.end(bytes);
  });
export const put = (dir) => async (q, bytes) => {
  const file = `${dir}/${q.get('file')}`;
  if (q.has('w')) await png(`${file}.png`, q.get('w'), q.get('h'), bytes);
  else writeFileSync(file, bytes);
};
