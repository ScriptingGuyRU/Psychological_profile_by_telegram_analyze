const fs = require('node:fs');
const path = require('node:path');
const { processFile, findJsonFiles } = require('./clean.js');
const { splitFile } = require('./split.js');

function prepareExports(inputPath, options = {}) {
  const analysisDir = options.analysisDir || 'analysis';
  const cleanedDir = path.join(analysisDir, 'cleaned');
  const segmentsDir = path.join(analysisDir, 'segments');
  const files = fs.statSync(inputPath).isDirectory() ? findJsonFiles(inputPath) : [inputPath];

  let chats = 0;
  let segments = 0;
  let failed = 0;

  for (const file of files) {
    try {
      const cleaned = processFile(file, cleanedDir, options);
      const split = splitFile(cleaned.outputPath, segmentsDir, options);
      chats++;
      segments += split.segmentCount;
      console.log(
        `✔ ${cleaned.chat}: ${cleaned.stats.messageCount} сообщений ` +
        `(−${cleaned.stats.reductionPct}% объёма) → ${split.segmentCount} сегментов`
      );
    } catch (err) {
      failed++;
      console.error(`✖ ${file}: ${err.message}`);
    }
  }

  return {
    chats,
    segments,
    failed,
    manifestPath: path.join(segmentsDir, 'manifest.json'),
  };
}

function main(argv = process.argv.slice(2)) {
  const args = { input: 'exports', analysisDir: 'analysis', owner: null, maxMb: 8, maxChars: 250000, force: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--analysis-dir') args.analysisDir = argv[++i];
    else if (arg === '--owner') args.owner = argv[++i];
    else if (arg === '--max-mb') args.maxMb = Number(argv[++i]);
    else if (arg === '--max-chars') args.maxChars = Number(argv[++i]);
    else if (arg === '--force') args.force = true;
    else if (!arg.startsWith('-')) args.input = arg;
  }

  if (!fs.existsSync(args.input)) {
    console.error(
      `Не найдена папка или файл «${args.input}».\n` +
      `Создайте папку exports рядом со скриптом и положите туда JSON-экспорты Telegram ` +
      `(или укажите путь: node scripts/prepare.js <путь> --owner "Ваше Имя").`
    );
    process.exitCode = 1;
    return;
  }

  console.log(`Подготовка данных из ${args.input} → ${args.analysisDir}/ …`);
  const summary = prepareExports(args.input, args);
  if (summary.chats === 0 && summary.failed === 0) {
    console.error(`В ${args.input} не найдено JSON-экспортов Telegram.`);
    process.exitCode = 1;
    return;
  }
  console.log(
    `\nИтог: обработано чатов — ${summary.chats}, сегментов — ${summary.segments}` +
    `${summary.failed ? `, ошибок — ${summary.failed}` : ''}.\n` +
    `Манифест для анализа: ${summary.manifestPath}`
  );
  if (summary.failed > 0) process.exitCode = 1;
}

if (require.main === module) main();

module.exports = { prepareExports, main };
