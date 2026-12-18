const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_MAX_MB = 8;
const WARN_MB = 5;

function extractText(rawText) {
  if (typeof rawText === 'string') return rawText;
  if (Array.isArray(rawText)) {
    return rawText.map(part => (typeof part === 'string' ? part : (part && part.text) || '')).join('');
  }
  return '';
}

const MEDIA_TYPE_TAGS = {
  voice_message: '[ГОЛОСОВОЕ]',
  video_message: '[ВИДЕОКРУЖОК]',
  video_file: '[ВИДЕО]',
  audio_file: '[АУДИО]',
  animation: '[GIF]',
};

function mediaTag(m) {
  if (m.media_type && MEDIA_TYPE_TAGS[m.media_type]) return MEDIA_TYPE_TAGS[m.media_type];
  if (m.photo) return '[ФОТО]';
  if (m.sticker) return `[СТИКЕР${m.sticker_emoji ? ' ' + m.sticker_emoji : ''}]`;
  if (m.voice) return '[ГОЛОСОВОЕ]';
  if (m.video) return '[ВИДЕО]';
  if (m.video_note) return '[ВИДЕОКРУЖОК]';
  if (m.audio) return '[АУДИО]';
  if (m.location || m.location_information) return '[ГЕО]';
  if (m.contact || m.contact_information) return '[КОНТАКТ]';
  if (m.file) return `[ФАЙЛ${m.file_name ? ': ' + m.file_name : ''}]`;
  if (m.poll) return `[ОПРОС: ${m.poll.question || ''}]`;
  return null;
}

function messageBody(m) {
  const text = extractText(m.text).replace(/\s+/g, ' ').trim();
  if (text) return text;
  return mediaTag(m);
}

function cleanExport(rawData, options = {}) {
  const rawMessages = Array.isArray(rawData.messages) ? rawData.messages : [];
  const counts = {};
  for (const m of rawMessages) {
    if (m.type !== 'message') continue;
    const sender = m.from || m.from_id || '?';
    counts[sender] = (counts[sender] || 0) + 1;
  }
  const participants = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
  const owner = options.owner || participants[0] || null;
  const chatTitle = rawData.name || 'chat';

  const messages = [];
  let skippedService = 0;
  let skippedEmpty = 0;

  for (const m of rawMessages) {
    if (m.type !== 'message') {
      skippedService++;
      continue;
    }
    const text = messageBody(m);
    if (!text) {
      skippedEmpty++;
      continue;
    }
    const from = m.from || m.from_id || '?';
    const isGroup = participants.length > 2 || /group/i.test(rawData.type || '');
    const to = isGroup ? `${chatTitle} [группа]` : (participants.find(p => p !== from) || chatTitle);
    const date = String(m.date || '').replace('T', ' ').slice(0, 16);
    messages.push({ date, from, to, text });
  }

  return {
    chat: chatTitle,
    owner,
    participants,
    messages,
    stats: {
      totalMessages: rawMessages.length,
      messageCount: messages.length,
      skippedService,
      skippedEmpty,
      firstDate: messages.length ? messages[0].date : null,
      lastDate: messages.length ? messages[messages.length - 1].date : null,
    },
  };
}

function slugify(value) {
  const slug = String(value).trim().replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '');
  return slug || 'chat';
}

function processFile(inputPath, outDir, options = {}) {
  const sizeBytes = fs.statSync(inputPath).size;
  const inputMb = sizeBytes / (1024 * 1024);
  const maxMb = options.maxMb ?? DEFAULT_MAX_MB;
  const baseName = path.basename(inputPath, path.extname(inputPath));

  if (inputMb > maxMb && !options.force) {
    throw new Error(
      `Файл ${path.basename(inputPath)} (${inputMb.toFixed(1)} МБ) превышает лимит ${maxMb} МБ. ` +
      `Сократите диапазон дат при экспорте в Telegram Desktop или запустите с --force.`
    );
  }
  if (inputMb > WARN_MB) {
    console.warn(`Предупреждение: ${baseName} весит ${inputMb.toFixed(1)} МБ (рекомендуемый максимум 5–${maxMb} МБ).`);
  }

  const rawData = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
  const cleaned = cleanExport(rawData, { owner: options.owner });
  const cleanedJson = JSON.stringify(cleaned);
  fs.mkdirSync(outDir, { recursive: true });
  const genericName = /^(result|messages|chat_export)$/i.test(baseName);
  const rawSlug = genericName
    ? (cleaned.chat && cleaned.chat !== 'chat' ? cleaned.chat : path.basename(path.dirname(inputPath)))
    : baseName;
  const outputPath = path.join(outDir, `${slugify(rawSlug)}.cleaned.json`);
  fs.writeFileSync(outputPath, cleanedJson, 'utf8');

  const outputKb = Buffer.byteLength(cleanedJson, 'utf8') / 1024;
  const reductionPct = sizeBytes > 0 ? Math.max(0, Math.round((1 - (outputKb * 1024) / sizeBytes) * 100)) : 0;
  return {
    outputPath,
    chat: cleaned.chat,
    owner: cleaned.owner,
    stats: {
      ...cleaned.stats,
      inputMb: Number(inputMb.toFixed(2)),
      outputKb: Number(outputKb.toFixed(1)),
      reductionPct,
    },
  };
}

function parseArgs(argv) {
  const args = { input: null, outDir: 'cleaned', maxMb: DEFAULT_MAX_MB, force: false, owner: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-o' || arg === '--out') args.outDir = argv[++i];
    else if (arg === '--max-mb') args.maxMb = Number(argv[++i]);
    else if (arg === '--force') args.force = true;
    else if (arg === '--owner') args.owner = argv[++i];
    else if (!args.input) args.input = arg;
  }
  return args;
}

function findJsonFiles(dir, depth = 0) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isFile() && entry.name.toLowerCase().endsWith('.json') && !entry.name.endsWith('.cleaned.json')) {
      results.push(full);
    } else if (entry.isDirectory() && depth < 2) {
      results.push(...findJsonFiles(full, depth + 1));
    }
  }
  return results;
}

function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (!args.input || Number.isNaN(args.maxMb)) {
    console.error('Использование: node scripts/clean.js <input.json|папка> [-o cleaned] [--max-mb 8] [--force] [--owner "Имя"]');
    process.exitCode = 1;
    return;
  }
  const stat = fs.statSync(args.input);
  const files = stat.isDirectory() ? findJsonFiles(args.input) : [args.input];
  if (!files.length) {
    console.error(`В папке ${args.input} не найдено JSON-экспортов.`);
    process.exitCode = 1;
    return;
  }

  let failed = 0;
  for (const file of files) {
    try {
      const result = processFile(file, args.outDir, args);
      console.log(
        `${path.basename(file)} → ${result.outputPath} | ` +
        `чат: ${result.chat}, владелец: ${result.owner} | ` +
        `${result.stats.messageCount} сообщений (${result.stats.firstDate} — ${result.stats.lastDate}) | ` +
        `${result.stats.inputMb} МБ → ${result.stats.outputKb} КБ (−${result.stats.reductionPct}%)`
      );
    } catch (err) {
      failed++;
      console.error(`Ошибка (${file}): ${err.message}`);
    }
  }
  if (failed > 0) process.exitCode = 1;
}

if (require.main === module) main();

module.exports = { cleanExport, processFile, findJsonFiles, main };
