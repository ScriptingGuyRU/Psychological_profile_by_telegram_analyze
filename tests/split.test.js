const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { splitChat, splitFile } = require('../scripts/split.js');

const sampleChat = {
  chat: 'Анна',
  owner: 'Илья',
  messages: Array.from({ length: 8 }, (_, i) => ({
    date: `2024-01-15 09:${String(30 + i).padStart(2, '0')}`,
    from: i % 2 === 0 ? 'Илья' : 'Анна',
    to: i % 2 === 0 ? 'Анна' : 'Илья',
    text: `Сообщение номер ${i + 1} с достаточно длинным текстом для проверки нарезки.`,
  })),
};

test('formats lines as "date | from → to: text"', () => {
  const { segments } = splitChat(sampleChat, { maxChars: 10000 });
  assert.equal(segments.length, 1);
  assert.match(segments[0].lines[0], /^2024-01-15 09:30 \| Илья → Анна: Сообщение номер 1 /);
});

test('splits into segments within maxChars without breaking lines', () => {
  const { segments } = splitChat(sampleChat, { maxChars: 260 });
  assert.ok(segments.length >= 2);
  for (const seg of segments) {
    assert.ok(seg.chars <= 260, `segment has ${seg.chars} chars, expected <= 260`);
    assert.ok(seg.lines.length > 0);
    assert.ok(seg.firstDate.startsWith('2024-01-15'));
  }
  const totalLines = segments.reduce((sum, s) => sum + s.lines.length, 0);
  assert.equal(totalLines, 8);
});

test('keeps an oversized single message intact instead of dropping it', () => {
  const longChat = { chat: 'Тест', messages: [{ date: '2024-01-01 00:00', from: 'A', to: 'B', text: 'я'.repeat(500) }] };
  const { segments } = splitChat(longChat, { maxChars: 100 });
  assert.equal(segments.length, 1);
  assert.equal(segments[0].lines.length, 1);
});

test('splitFile writes segment files and manifest.json', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-split-'));
  const inputPath = path.join(tmpDir, 'Анна.cleaned.json');
  const outDir = path.join(tmpDir, 'segments');
  fs.writeFileSync(inputPath, JSON.stringify(sampleChat));

  const result = splitFile(inputPath, outDir, { maxChars: 260 });
  assert.ok(result.segmentCount >= 2);
  assert.ok(fs.existsSync(path.join(outDir, 'manifest.json')));
  const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
  assert.equal(manifest.length, result.segmentCount);
  assert.ok(fs.existsSync(path.join(outDir, manifest[0].file)));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
