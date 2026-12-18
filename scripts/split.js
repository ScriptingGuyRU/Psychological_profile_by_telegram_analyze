const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_MAX_CHARS = 250000;

function formatLine(m) {
  return `${m.date} | ${m.from} → ${m.to}: ${m.text}`;
}

function splitChat(cleanedData, options = {}) {
  const maxChars = options.maxChars ?? DEFAULT_MAX_CHARS;
  const header = `# Чат: ${cleanedData.chat} | Владелец архива: ${cleanedData.owner || '?'} | Сообщений: ${cleanedData.messages.length}\n\n`;
  const budget = Math.max(1, maxChars - header.length);
  const lines = cleanedData.messages.map(formatLine);
  const segments = [];
  let buf = [];
  let size = 0;

  const flush = () => {
    if (!buf.length) return;
    const text = header + buf.join('\n') + '\n';
    segments.push({
      index: segments.length + 1,
      lines: buf,
      chars: text.length,
      firstDate: buf[0].slice(0, 16),
      lastDate: buf[buf.length - 1].slice(0, 16),
      text,
    });
    buf = [];
    size = 0;
  };

  for (const line of lines) {
    if (size + line.length + 1 > budget && buf.length > 0) flush();
    buf.push(line);
    size += line.length + 1;
  }
  flush();
  return { segments, totalLines: lines.length };
}

function slugify(value) {
  const slug = String(value).trim().replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '');
  return slug || 'chat';
}

function splitFile(inputPath, outDir, options = {}) {
  const cleanedData = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
  const { segments, totalLines } = splitChat(cleanedData, options);
  const base = path.basename(inputPath).replace(/\.cleaned\.json$/i, '').replace(/\.json$/i, '');
  const slug = slugify(base);
  fs.mkdirSync(outDir, { recursive: true });

  const entries = segments.map(seg => {
    const file = `${slug}_seg${String(seg.index).padStart(2, '0')}.txt`;
    fs.writeFileSync(path.join(outDir, file), seg.text, 'utf8');
    return {
      chat: cleanedData.chat,
      seg: seg.index,
      file,
      chars: seg.chars,
      lines: seg.lines.length,
      firstDate: seg.firstDate,
      lastDate: seg.lastDate,
    };
  });

  const manifestPath = path.join(outDir, 'manifest.json');
  let manifest = [];
  if (fs.existsSync(manifestPath)) {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')).filter(e => e.chat !== cleanedData.chat);
  }
  manifest.push(...entries);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

  return { segmentCount: segments.length, totalLines, entries };
}

function parseArgs(argv) {
  const args = { input: null, outDir: 'segments', maxChars: DEFAULT_MAX_CHARS };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-o' || arg === '--out') args.outDir = argv[++i];
    else if (arg === '--max-chars') args.maxChars = Number(argv[++i]);
    else if (!args.input) args.input = arg;
  }
  return args;
}

function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (!args.input || Number.isNaN(args.maxChars) || args.maxChars <= 0) {
    console.error('Использование: node scripts/split.js <cleaned.json|папка> [-o segments] [--max-chars 250000]');
    process.exitCode = 1;
    return;
  }
  const stat = fs.statSync(args.input);
  const files = stat.isDirectory()
    ? fs.readdirSync(args.input).filter(f => f.endsWith('.cleaned.json')).map(f => path.join(args.input, f))
    : [args.input];

  let totalSegments = 0;
  for (const file of files) {
    const result = splitFile(file, args.outDir, args);
    totalSegments += result.segmentCount;
    console.log(`${path.basename(file)} → ${result.segmentCount} сегментов (${result.totalLines} реплик)`);
  }
  console.log(`Готово: ${totalSegments} сегментов в ${args.outDir}/manifest.json`);
}

if (require.main === module) main();

module.exports = { splitChat, splitFile, main };
