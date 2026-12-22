const assert = require('node:assert/strict');
const cli = require('@vbarbarosh/node-helpers/src/cli');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {spawnSync} = require('node:child_process');

const REPO = path.resolve(__dirname, '../../..');
const PARSER_ENTRY = path.join(REPO, 'src/parser/index.js');
const LAUNCHER_ENTRY = path.join(REPO, 'src/run.js');
const HTTP_ENTRY = path.join(REPO, 'src/http/index.js');
const ENTRIES = [PARSER_ENTRY, LAUNCHER_ENTRY, HTTP_ENTRY];
const original_path = process.env.PATH;

cli(main);

function main()
{
    let checks = 0;

    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'receipt-startup-test-'));
    const env = {PATH: `${root}:${original_path}`};
    try {
        fake_write(root, 'python3', 'echo "missing scanner" >&2; exit 1');
        for (const entry of ENTRIES) {
            refusal_check(root, entry, env, /Native QR scanners are required/);
            checks++;
        }
        fake_write(root, 'python3', 'exit 0');
        // The language is the value of -l: one of the two is not there.
        fake_write(root, 'tesseract', 'test "$4" = ron || exit 1');
        for (const entry of ENTRIES) {
            refusal_check(root, entry, env, /tesseract is required/);
            checks++;
        }
        fake_write(root, 'tesseract', 'exit 0');
        fake_write(root, 'rembg', 'echo "broken backend" >&2; exit 1');
        for (const entry of ENTRIES) {
            refusal_check(root, entry, env, /rembg \(u2net\) is required/);
            checks++;
        }
        fs.unlinkSync(path.join(root, 'rembg'));
        refusal_check(root, LAUNCHER_ENTRY, {PATH: root}, /rembg \(u2net\) is required/);
        checks++;
        fake_write(root, 'rembg', 'echo "not a mask"');
        refusal_check(root, LAUNCHER_ENTRY, env, /rembg \(u2net\) is required/);
        checks++;
        console.log(`Passed ${checks} startup refusal checks`);
    }
    finally {
        fs.rmSync(root, {recursive: true, force: true});
    }
}

function fake_write(root, name, body)
{
    fs.writeFileSync(path.join(root, name), `#!/bin/sh\n${body}\n`, {mode: 0o755});
}

function refusal_check(root, entry, env, expected)
{
    const args = (entry === PARSER_ENTRY) ? [entry, '--check-dependencies'] : [entry];
    const result = spawnSync(process.execPath, args, {cwd: root, env: {...process.env, PORT: '0', ...env}, timeout: 15000, encoding: 'utf8'});
    const output = `${result.stdout}${result.stderr}`;
    assert.equal(result.status, 1, output);
    assert.match(output, expected);
    assert.doesNotMatch(output, /\[server_listen\]|\[server_lan_url\]/);
}
