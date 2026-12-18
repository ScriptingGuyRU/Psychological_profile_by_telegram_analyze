const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { prepareExports } = require('../scripts/prepare.js');

test('prepareExports cleans and splits all chats in a single run', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-prepare-'));
  const exportsDir = path.join(tmpDir, 'exports');
  const analysisDir = path.join(tmpDir, 'analysis');
  for (const [folder, chat] of [['Partner', 'Борис'], ['Friend', 'Олег']]) {
    const dir = path.join(exportsDir, folder);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify({
      name: chat,
      type: 'personal_chat',
      messages: [
        { type: 'message', date: '2024-03-01T10:00:00', from: 'Илья', text: 'Привет!' },
        { type: 'message', date: '2024-03-01T10:05:00', from: chat, media_type: 'voice_message', text: '' },
      ],
    }));
  }

  const summary = prepareExports(exportsDir, { analysisDir, owner: 'Илья', maxChars: 5000 });
  assert.equal(summary.chats, 2);
  assert.equal(summary.segments, 2);
  assert.equal(summary.failed, 0);
  assert.ok(fs.existsSync(path.join(analysisDir, 'cleaned', 'Борис.cleaned.json')));
  assert.ok(fs.existsSync(path.join(analysisDir, 'segments', 'Борис_seg01.txt')));
  assert.ok(fs.existsSync(path.join(analysisDir, 'segments', 'Олег_seg01.txt')));
  const manifest = JSON.parse(fs.readFileSync(path.join(analysisDir, 'segments', 'manifest.json'), 'utf8'));
  assert.equal(manifest.length, 2);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('prepareExports reports zero chats instead of crashing when folder has no exports', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-prepare-empty-'));
  const summary = prepareExports(tmpDir, { analysisDir: path.join(tmpDir, 'analysis') });
  assert.equal(summary.chats, 0);
  assert.equal(summary.segments, 0);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
