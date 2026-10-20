import sharp from 'sharp';
import { mkdir, readFile } from 'node:fs/promises';
await mkdir('public/icons', { recursive: true });
const source = await readFile('src/app/icon.svg');
for (const size of [192, 512])
  await sharp(source).resize(size, size).png().toFile(`public/icons/icon-${size}.png`);
await sharp({ create: { width: 512, height: 512, channels: 4, background: '#176b4b' } })
  .composite([{ input: await sharp(source).resize(360, 360).png().toBuffer(), gravity: 'centre' }])
  .png()
  .toFile('public/icons/maskable-512.png');
