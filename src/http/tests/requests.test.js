// Sends the server what a phone, a full folder and a stranger send, and
// expects every photo kept and the server still there after each.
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
const PHONE_LOG_BYTES = 5*1024*1024;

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
        await server_wait();
        await photos_at_once_check(receipts_dir);
        await odd_paths_check();
        await reports_check(receipts_dir);
        await full_phone_log_check(receipts_dir);
        await refusals_check(receipts_dir);
        await hang_up_check(port, receipts_dir);
        await lost_folder_check(receipts_dir);
        assert.equal(child.exitCode, null, output);
        console.log('Passed: every photo kept, the server up after every request');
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
    for (let i = 0, end = replies.length; i < end; ++i) {
        const {saved} = replies[i];
        assert.ok(fs.readFileSync(path.join(receipts_dir, saved)).equals(photos[i]), `${saved} holds another photo`);
    }
}

async function odd_paths_check()
{
    assert.equal((await fetch(`${base_url}/`)).status, 200);
    assert.equal((await fetch(`${base_url}//`)).status, 404);
    // The version answers, and says 0 only when there is no app to install.
    const has_apk = (await fetch(`${base_url}/receipt-camera.apk`)).status === 200;
    const version = await (await fetch(`${base_url}/apk-version.txt`)).text();
    assert.equal(Number(version) > 0, has_apk, version);
    // The page's version is a module it imports.
    const page_version = await fetch(`${base_url}/version.js`);
    assert.equal(page_version.headers.get('content-type'), 'text/javascript');
    assert.match(await page_version.text(), /^export default '\d{4}\/\d\d\/\d\d \d\d:\d\d:\d\d';\n$/);
    const missing = await fetch(`${base_url}/no-such-file?token=1`);
    const reply = await missing.json();
    assert.equal(missing.status, 404);
    assert.equal(reply.message, 'not found');
    await output_wait(new RegExp(`\\[${reply.request_uid}\\]\\[request_error\\] method=GET path=/no-such-file error="not found"`));
}

async function reports_check(receipts_dir)
{
    const phone_log = path.join(receipts_dir, 'phone.log');
    for (const body of ['null', '7', '"text"', 'not json', '']) {
        assert.equal((await report_send(body)).status, 204, body);
    }
    assert.equal((await report_send('{"version": 1, "event": "seen", "detail": "a\\nb"}')).status, 204);
    const lines = fs.readFileSync(phone_log, 'utf8').trim().split('\n');
    assert.equal(lines.length, 6, lines.join('\n'));
    assert.match(lines[0], /\[phone_report\] invalid=null$/);
    assert.match(lines[5], /\[phone_report\] version=1 event=seen detail="a\\nb"$/);

    // Each is told so, though the server stops listening long before its end.
    const size = fs.statSync(phone_log).size;
    for (let i = 0; i < 20; ++i) {
        assert.equal((await report_send(JSON.stringify({event: 'A'.repeat(20*1024*1024)}))).status, 413);
    }
    assert.equal(fs.statSync(phone_log).size, size);
}

// A full phone.log moves aside once, though ten reports find it full.
async function full_phone_log_check(receipts_dir)
{
    const phone_log = path.join(receipts_dir, 'phone.log');
    fs.writeFileSync(phone_log, Buffer.alloc(PHONE_LOG_BYTES, 'x'));
    await Promise.all(Array.from({length: 10}, () => report_send('{"event": "seen"}')));
    assert.equal(fs.statSync(path.join(receipts_dir, 'phone.1.log')).size, PHONE_LOG_BYTES);
    assert.equal(fs.readFileSync(phone_log, 'utf8').trim().split('\n').length, 10);
}

async function refusals_check(receipts_dir)
{
    const count = fs.readdirSync(receipts_dir).length;
    const empty = await photo_send(Buffer.alloc(0));
    assert.equal(empty.status, 400);
    assert.equal((await empty.json()).message, 'empty body');
    const large = await photo_send(Buffer.alloc(31*1024*1024, 1));
    assert.equal(large.status, 413);
    assert.equal((await large.json()).message, 'too large');
    assert.equal(fs.readdirSync(receipts_dir).length, count);
}

// The phone goes out of reach in the middle of a photo.
async function hang_up_check(port, receipts_dir)
{
    const count = fs.readdirSync(receipts_dir).length;
    await new Promise(function (resolve) {
        const socket = net.connect(port, '127.0.0.1', function () {
            socket.write('POST /upload HTTP/1.1\r\nhost: test\r\ncontent-type: image/jpeg\r\ncontent-length: 1000\r\n\r\nhalf');
            setTimeout(() => socket.destroy(), 100);
        });
        socket.on('close', resolve);
    });
    await output_wait(/\[request_error\] .* path=\/upload error=aborted/);
    assert.equal(fs.readdirSync(receipts_dir).length, count);
    assert.equal((await fetch(`${base_url}/`)).status, 200);
}

// The folder cannot be written, as on a full disk: the phone is told, with
// the uid that finds the reason in the log, and the next photo is saved.
async function lost_folder_check(receipts_dir)
{
    fs.rmSync(receipts_dir, {recursive: true, force: true});
    const response = await photo_send(crypto.randomBytes(1000));
    const reply = await response.json();
    assert.equal(response.status, 500);
    assert.match(reply.request_uid, /^req_[0-9a-f]{12}$/);
    assert.equal(reply.message, `Failed • ${reply.request_uid}`);
    await output_wait(new RegExp(`\\[${reply.request_uid}\\]\\[request_error\\] method=POST path=/upload error="ENOENT`));
    fs.mkdirSync(receipts_dir);
    assert.equal((await photo_send(crypto.randomBytes(1000))).status, 200);
}

function photo_send(photo)
{
    return fetch(`${base_url}/upload`, {method: 'POST', headers: {'content-type': 'image/jpeg'}, body: photo});
}

function report_send(body)
{
    return fetch(`${base_url}/client-log`, {method: 'POST', body});
}

async function server_wait()
{
    await output_wait(/\[server_listen\]/);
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
