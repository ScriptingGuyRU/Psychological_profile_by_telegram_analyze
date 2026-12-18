const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { cleanExport, processFile, findJsonFiles } = require('../scripts/clean.js');

const fixturePath = path.join(__dirname, 'fixtures', 'sample_export.json');
const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));

test('keeps only date, from, to, text and strips service fields', () => {
  const result = cleanExport(fixture);
  assert.equal(result.chat, 'Анна');
  assert.equal(result.owner, 'Илья');
  assert.equal(result.messages.length, 4);
  for (const msg of result.messages) {
    assert.deepEqual(Object.keys(msg), ['date', 'from', 'to', 'text']);
  }
});

test('normalizes date, flattens newlines and joins entity-array text', () => {
  const { messages } = cleanExport(fixture);
  assert.deepEqual(messages[0], {
    date: '2024-01-15 09:30',
    from: 'Илья',
    to: 'Анна',
    text: 'Привет! Как дела?',
  });
  assert.equal(messages[1].from, 'Анна');
  assert.equal(messages[1].to, 'Илья');
  assert.equal(messages[1].text, 'Привет, мир');
});

test('replaces media-only messages with compact tags', () => {
  const { messages } = cleanExport(fixture);
  assert.equal(messages[2].text, '[ФОТО]');
  assert.equal(messages[3].text, '[СТИКЕР 😊]');
});

test('handles empty or service-only chats without crashing', () => {
  const empty = cleanExport({ name: 'Пусто', type: 'personal_chat', messages: [] });
  assert.deepEqual(empty.messages, []);
  assert.equal(empty.owner, null);
});

test('enforces raw file size limit unless force is set', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-clean-'));
  const bigFile = path.join(tmpDir, 'big.json');
  const payload = JSON.stringify({
    name: 'Тест',
    type: 'personal_chat',
    messages: [{ type: 'message', date: '2024-01-01T00:00:00', from: 'A', text: 'x'.repeat(9 * 1024 * 1024) }],
  });
  fs.writeFileSync(bigFile, payload);

  assert.throws(() => processFile(bigFile, tmpDir, {}), /превышает лимит/i);
  const out = processFile(bigFile, tmpDir, { force: true });
  assert.equal(out.stats.messageCount, 1);
  assert.ok(fs.existsSync(out.outputPath));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('does not overwrite exports that share the generic result.json filename', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-clean-'));
  const outDir = path.join(tmpDir, 'out');
  const files = [
    { dir: 'ChatExport_A', chat: 'Борис' },
    { dir: 'ChatExport_B', chat: 'Олег' },
  ];
  const outputs = files.map(({ dir, chat }) => {
    const folder = path.join(tmpDir, dir);
    fs.mkdirSync(folder);
    const file = path.join(folder, 'result.json');
    fs.writeFileSync(file, JSON.stringify({ ...fixture, name: chat }));
    return processFile(file, outDir, {});
  });
  assert.notEqual(outputs[0].outputPath, outputs[1].outputPath);
  assert.equal(path.basename(outputs[0].outputPath), 'Борис.cleaned.json');
  assert.equal(path.basename(outputs[1].outputPath), 'Олег.cleaned.json');
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('findJsonFiles discovers exports inside per-chat subfolders', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-find-'));
  const nested = path.join(tmpDir, 'ChatB');
  fs.mkdirSync(nested);
  fs.writeFileSync(path.join(tmpDir, 'ChatA.json'), '{}');
  fs.writeFileSync(path.join(nested, 'result.json'), '{}');
  fs.writeFileSync(path.join(nested, 'notes.txt'), 'skip');
  const found = findJsonFiles(tmpDir).map(f => path.relative(tmpDir, f)).sort();
  assert.deepEqual(found, [path.join('ChatB', 'result.json'), 'ChatA.json'].sort());
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('maps Telegram Desktop media_type and location/contact payloads to readable tags', () => {
  const data = {
    name: 'Борис',
    messages: [
      { type: 'message', date: '2024-02-01T12:00:00', from: 'Илья', media_type: 'voice_message', file: 'voice_1.ogg', text: '' },
      { type: 'message', date: '2024-02-01T12:01:00', from: 'Борис', media_type: 'video_message', file: '(File not included. Change data exporting settings to download.)', text: '' },
      { type: 'message', date: '2024-02-01T12:02:00', from: 'Илья', media_type: 'video_file', file: 'vid.mp4', text: '' },
      { type: 'message', date: '2024-02-01T12:03:00', from: 'Борис', media_type: 'audio_file', file: 'song.mp3', text: '' },
      { type: 'message', date: '2024-02-01T12:04:00', from: 'Борис', location_information: { latitude: 55.7, longitude: 37.6 }, text: '' },
      { type: 'message', date: '2024-02-01T12:05:00', from: 'Илья', contact_information: { first_name: 'X' }, text: '' },
    ],
  };
  const { messages } = cleanExport(data);
  assert.deepEqual(messages.map(m => m.text), ['[ГОЛОСОВОЕ]', '[ВИДЕОКРУЖОК]', '[ВИДЕО]', '[АУДИО]', '[ГЕО]', '[КОНТАКТ]']);
});

test('marks multi-participant chats with the group title in the to field', () => {
  const group = {
    name: 'Рабочий чат',
    type: 'private_group',
    messages: [
      { type: 'message', date: '2024-02-01T12:00:00', from: 'Илья', text: 'Привет' },
      { type: 'message', date: '2024-02-01T12:01:00', from: 'Борис', text: 'Здравствуй' },
      { type: 'message', date: '2024-02-01T12:02:00', from: 'Вера', text: 'Добрый день' },
    ],
  };
  const { messages } = cleanExport(group);
  assert.equal(messages[2].to, 'Рабочий чат [группа]');
});
