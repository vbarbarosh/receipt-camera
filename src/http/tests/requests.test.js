// Sends the server what phones send, and expects every photo kept.
const assert = require('node:assert/strict');
const cli = require('@vbarbarosh/node-helpers/src/cli');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const {fork} = require('node:child_process');

let base_url = null;
let output = '';

const HTTP_ENTRY = path.resolve(__dirname, '../index.js');

cli(main);

async function main()
{
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'receipt-requests-test-'));
    const receipts_dir = path.join(root, 'receipts');
    const port = await free_port_find();
    base_url = `http://127.0.0.1:${port}`;
    // Forked, as src/run.js does it: the parser's preflight is not repeated.
    const child = fork(HTTP_ENTRY, [receipts_dir], {env: {...process.env, PORT: String(port)}, silent: true});
    child.stdout.on('data', v => output += v);
    child.stderr.on('data', v => output += v);
    try {
        await output_wait(/\[server_listen\]/);
        await photos_at_once_check(receipts_dir);
        console.log('Passed: every photo kept');
    }
    finally {
        child.kill();
        fs.rmSync(root, {recursive: true, force: true});
    }
}

// Twenty photos in the same second, each answered with a name of its own.
async function photos_at_once_check(receipts_dir)
{
    const photos = Array.from({length: 20}, () => crypto.randomBytes(100000));
    const responses = await Promise.all(photos.map(v => photo_send(v)));
    const replies = await Promise.all(responses.map(v => v.json()));
    assert.equal(new Set(replies.map(v => v.saved)).size, photos.length, JSON.stringify(replies));
    for (const [i, reply] of replies.entries()) {
        assert.ok(fs.readFileSync(path.join(receipts_dir, reply.saved)).equals(photos[i]), `${reply.saved} holds another photo`);
    }
}

function photo_send(photo)
{
    return fetch(`${base_url}/upload`, {method: 'POST', headers: {'content-type': 'image/jpeg'}, body: photo});
}

async function output_wait(expected)
{
    for (let i = 0; i < 100; ++i) {
        if (expected.test(output)) {
            return;
        }
        await new Promise(v => setTimeout(v, 50));
    }
    assert.match(output, expected);
}

function free_port_find()
{
    return new Promise(function (resolve) {
        const server = net.createServer();
        server.listen(0, '127.0.0.1', function () {
            const {port} = server.address();
            server.close(() => resolve(port));
        });
    });
}
