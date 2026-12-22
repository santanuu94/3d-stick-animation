#!/usr/bin/env node
/**
 * Fast headless exporter:
 * - Serves studio/ locally on an ephemeral port
 * - Opens preview.html?export=1 in headless Chromium (Playwright or Puppeteer)
 * - Calls window.__RENDER_FRAME__(i) deterministically
 * - Streams JPEG/PNG frames directly into ffmpeg stdin (ZERO temp frame files on disk!)
 * - Muxes optional voiceover MP3/WAV into final 1080x1920 H.264 MP4
 */
import http from 'http';
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
};

function parseArgs(argv) {
  const out = {
    film: 'films/demo/film.json',
    audio: '',
    out: 'out/final.mp4',
    width: 1080,
    height: 1920,
    fps: 30,
    crf: 18,
    maxFrames: 0,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--film') out.film = argv[++i];
    else if (a === '--audio') out.audio = argv[++i];
    else if (a === '--out') out.out = argv[++i];
    else if (a === '--width') out.width = parseInt(argv[++i], 10);
    else if (a === '--height') out.height = parseInt(argv[++i], 10);
    else if (a === '--fps') out.fps = parseInt(argv[++i], 10);
    else if (a === '--crf') out.crf = parseInt(argv[++i], 10);
    else if (a === '--max-frames') out.maxFrames = parseInt(argv[++i], 10);
  }
  return out;
}

function startStaticServer(rootDir) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const safePath = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, '');
      let filePath = path.join(rootDir, safePath);
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, 'preview.html');
      }
      if (!fs.existsSync(filePath) || !filePath.startsWith(rootDir)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

async function launchBrowser() {
  const args = [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
  ];
  try {
    const pw = await import('playwright');
    const browser = await pw.chromium.launch({ headless: true, args });
    const page = await browser.newPage();
    return { browser, page, kind: 'playwright' };
  } catch {
    const pup = await import('puppeteer');
    const browser = await pup.default.launch({ headless: true, args });
    const page = await browser.newPage();
    return { browser, page, kind: 'puppeteer' };
  }
}

async function main() {
  const opts = parseArgs(process.argv);
  const absOut = path.resolve(opts.out);
  fs.mkdirSync(path.dirname(absOut), { recursive: true });

  const absFilm = path.resolve(opts.film);
  const filmRel = path.relative(__dirname, absFilm).replace(/\\/g, '/');
  if (filmRel.startsWith('..')) {
    throw new Error(`film.json must live under studio/ (${absFilm})`);
  }

  const { server, port } = await startStaticServer(__dirname);
  const url = `http://127.0.0.1:${port}/preview.html?export=1&film=./${encodeURIComponent(filmRel).replace(/%2F/g, '/')}&w=${opts.width}&h=${opts.height}`;

  const { browser, page, kind } = await launchBrowser();
  try {
    if (kind === 'playwright') {
      await page.setViewportSize({ width: opts.width, height: opts.height });
      await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
    } else {
      await page.setViewport({ width: opts.width, height: opts.height, deviceScaleFactor: 1 });
      await page.goto(url, { waitUntil: 'networkidle2', timeout: 60000 });
    }
    await page.waitForFunction(() => window.__READY__ === true, { timeout: 30000 });

    const totalFrames = opts.maxFrames > 0
      ? Math.min(opts.maxFrames, await page.evaluate(() => window.__TOTAL_FRAMES__))
      : await page.evaluate(() => window.__TOTAL_FRAMES__);
    const fps = opts.fps || (await page.evaluate(() => window.__FPS__));

    console.log(`Rendering ${totalFrames} frames @ ${opts.width}x${opts.height} ${fps}fps -> ${absOut}`);

    const ffArgs = [
      '-y', '-loglevel', 'error',
      '-f', 'image2pipe',
      '-vcodec', 'mjpeg',
      '-r', String(fps),
      '-i', '-',
    ];
    if (opts.audio && fs.existsSync(opts.audio)) {
      ffArgs.push('-i', path.resolve(opts.audio), '-map', '0:v', '-map', '1:a', '-c:a', 'aac', '-b:a', '192k', '-shortest');
    }
    ffArgs.push(
      '-c:v', 'libx264',
      '-preset', 'medium',
      '-crf', String(opts.crf),
      '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart',
      absOut
    );

    const ff = spawn('ffmpeg', ffArgs, { stdio: ['pipe', 'inherit', 'inherit'] });
    const ffDone = new Promise((resolve, reject) => {
      ff.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}`))));
    });

    const tStart = Date.now();
    for (let i = 0; i < totalFrames; i++) {
      const dataUrl = await page.evaluate((frameIdx) => {
        window.__RENDER_FRAME__(frameIdx);
        return document.querySelector('#stage canvas').toDataURL('image/jpeg', 0.94);
      }, i);
      const buf = Buffer.from(dataUrl.split(',')[1], 'base64');
      if (!ff.stdin.write(buf)) {
        await new Promise((r) => ff.stdin.once('drain', r));
      }
      if (i % 60 === 0 || i === totalFrames - 1) {
        const elapsed = ((Date.now() - tStart) / 1000).toFixed(1);
        console.log(`  frame ${i + 1}/${totalFrames} (${elapsed}s)`);
      }
    }
    ff.stdin.end();
    await ffDone;
    console.log(`Done! Saved ${absOut}`);
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
