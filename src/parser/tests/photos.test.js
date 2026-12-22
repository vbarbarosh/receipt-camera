// Parses folders of made-up receipts side by side, one photo for each way a
// photo once stopped the ones after it or a record came out wrong.
const assert = require('node:assert/strict');
const cli = require('@vbarbarosh/node-helpers/src/cli');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {spawn, spawnSync} = require('node:child_process');

const HEIC_FIXTURE = path.resolve(__dirname, '../fixtures/receipt-guest1.heic');
const PARSER_ENTRY = path.resolve(__dirname, '../index.js');
const TAX_SITE = 'https://sift-mev.sfs.md/receipt';
// Of each photo: its name, its scale, the text of its QR or "-", its lines.
const ONE_NAME_PHOTOS = [
    ['1-first-guest.jpg', 1, `${TAX_SITE}/GUEST1`, 'CAFE EXEMPLU SRL', 'table 4'],
    ['2-second-guest.jpg', 1, `${TAX_SITE}/GUEST2`, 'CAFE EXEMPLU SRL', 'table 4'],
    ['3-first-guest-again.heic', 1, `${TAX_SITE}/GUEST1`, 'CAFE EXEMPLU SRL', 'table 4'],
    ['4-first-guest-sharper.jpg', 1.2, '-', 'CAFE EXEMPLU SRL', 'TOTAL LEI 25.00', 'NUMERAR LEI 30.00', 'REST LEI 5.00', '21-12-2026 13:05'],
];
const NO_RECEIPT_PHOTOS = [
    ['1-moved-away.jpg', 1, '-', 'CAFE EXEMPLU SRL'],
    ['2-shop-code.jpg', 1, 'https://shop.example/menu', 'follow us'],
    ['3-bakery.webp', 1, `${TAX_SITE}/BAKERY`, 'BRUTARIE'],
];
const OCR_PHOTOS = [
    ['1-discount.jpg', 1, '-', 'MARKET EXEMPLU SRL', 'SUBTOTAL 100.00', 'REDUCERE -10.00', 'TOTAL LEI 90.00', 'NUMERAR LEI 90.00', 'REST LEI 0.00', '21-12-2026 13:05'],
    ['2-dots.jpg', 1, '-', 'KIOSK EXEMPLU SRL', 'TOTAL LEI 45.00', 'NUMERAR LEI 50.00', 'REST LEI 5.00', 'DATA 21.12.2026 ORA 13:05:10'],
];
const GUESSED_PHOTOS = [
    ['1-kiosk.jpg', 1, `${TAX_SITE}/KIOSK`, 'KIOSK EXEMPLU SRL', 'TOTAL LEI 45.00', 'NUMERAR LEI 50.00', 'REST LEI 5.00', '21-12-2026 13:05'],
];
const SILENT_PHOTOS = [
    ['1-silent.jpg', 1, `${TAX_SITE}/SILENT`, 'follow us'],
    ['2-behind-it.jpg', 1, `${TAX_SITE}/BAKERY`, 'follow us'],
];
const WAITING_PHOTOS = [
    ['1-not-on-the-tax-site.jpg', 1, `${TAX_SITE}/UNKNOWN`, 'follow us'],
];

cli(main);

async function main()
{
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'receipt-photos-test-'));
    try {
        const [one_name, no_receipt, ocr, guessed, silent, unknown, waiting] = await Promise.all([
            folder_parse(path.join(root, 'one-name'), ONE_NAME_PHOTOS),
            folder_parse(path.join(root, 'no-receipt'), NO_RECEIPT_PHOTOS),
            folder_parse(path.join(root, 'ocr'), OCR_PHOTOS),
            folder_parse_twice(path.join(root, 'guessed'), GUESSED_PHOTOS),
            folder_parse(path.join(root, 'silent'), SILENT_PHOTOS),
            folder_ask_twice(path.join(root, 'unknown')),
            folder_watch(path.join(root, 'waiting'), WAITING_PHOTOS, /retry_in=21600/),
        ]);
        one_name_check(one_name);
        no_receipt_check(no_receipt);
        ocr_check(ocr);
        guessed_check(guessed);
        silent_check(silent);
        unknown_check(unknown);
        waiting_check(waiting);
        console.log('Passed: every record right, and no photo stopped another');
    }
    finally {
        fs.rmSync(root, {recursive: true, force: true});
    }
}

// Two guests of one cafe pay the same in one minute, and the first one's
// receipt is photographed three times.
function one_name_check({output, record_by_name, urls})
{
    assert.deepEqual(Object.keys(record_by_name), ['20261221_1305_cafe_25', '20261221_1305_cafe_25_2'], output);
    const first = record_by_name['20261221_1305_cafe_25'];
    const second = record_by_name['20261221_1305_cafe_25_2'];
    assert.equal(first.qr_url, `${TAX_SITE}/GUEST1`);
    assert.equal(second.qr_url, `${TAX_SITE}/GUEST2`);
    assert.equal(second.mev.total, 25.4);
    assert.equal(second.image, '20261221_1305_cafe_25_2.jpg');
    // The last photo was read by OCR: a better picture, the record stays.
    assert.match(output, /\[photo_duplicate_replaced\] target=20261221_1305_cafe_25\.jpg/);
    assert.equal(first.source, 'mev');
    assert.deepEqual(urls, [`${TAX_SITE}/GUEST1`, `${TAX_SITE}/GUEST2`, `${TAX_SITE}/GUEST1`]);
}

function no_receipt_check({output, record_by_name, urls})
{
    // The state file of every folder was cut off by a stop.
    assert.match(output, /\[state_unreadable\] /);
    assert.match(output, /\[photo_stage_error\] error=".*1-moved-away\.jpg/);
    assert.match(output, /\[photo_end_error\] \S+ retry_in=60\.000s/);
    assert.match(output, /\[photo_end_error\] \S+ status=failed reason="qr\/mev\/ocr all failed"/);
    // No fiscal QR on the shop's photo, and none was looked for at length.
    const seconds = output.match(/\[qr_decode_end_ok\] ([0-9.]+)s\n\S+\[ocr_begin\]/)[1];
    assert.ok(Number(seconds) < 6, `the QR was looked for ${seconds}s`);
    assert.doesNotMatch(output, /\[qr_seen_unread\]/);
    assert.deepEqual(Object.keys(record_by_name), ['20261221_1410_brutarie_18'], output);
    // The shop's address was not opened.
    assert.deepEqual(urls, [`${TAX_SITE}/BAKERY`]);
}

function ocr_check({output, record_by_name})
{
    assert.deepEqual(Object.keys(record_by_name), ['20261221_1305_kiosk_45', '20261221_1305_market_90'], output);
    assert.equal(record_by_name['20261221_1305_market_90'].ocr.total_confirmed, true);
}

// While the tax site was down OCR made a record, with the link it had not
// followed; once the site answered, its facts took the guess's place.
function guessed_check({guess, output, record_by_name})
{
    assert.deepEqual(Object.keys(guess.record_by_name), ['20261221_1305_kiosk_45'], guess.output);
    assert.equal(guess.record_by_name['20261221_1305_kiosk_45'].source, 'ocr');
    assert.equal(guess.record_by_name['20261221_1305_kiosk_45'].qr_url, `${TAX_SITE}/KIOSK`);
    assert.deepEqual(Object.keys(record_by_name), ['20261221_1305_chiosc_45'], output);
    assert.equal(record_by_name['20261221_1305_chiosc_45'].mev.total, 45.2);
    assert.match(output, /\[guess_replaced\] was=20261221_1305_kiosk_45\.jpg target=20261221_1305_chiosc_45\.jpg/);
}

// Asked three times for the first photo, and not at all for the one behind it.
function silent_check({output, urls})
{
    assert.deepEqual(urls, [`${TAX_SITE}/SILENT`, `${TAX_SITE}/SILENT`, `${TAX_SITE}/SILENT`]);
    assert.match(output, /reason="MEV fetch failed \(out of reach a moment ago\)"/);
}

// The tax site out of order ends nothing, however long it lasts; its own word
// that it has no such receipt does, a week after the first.
function unknown_check({outage, last})
{
    assert.equal(outage.status, 'waiting');
    assert.equal(outage.qr_url, `${TAX_SITE}/UNKNOWN`);
    assert.equal(last.status, 'failed');
    assert.equal(last.qr_url, undefined);
}

// Parsed once; then only its link is asked, each pause twice the last, and
// the site's first word that it has no such receipt is remembered.
function waiting_check({output, state})
{
    assert.equal(typeof state['1-not-on-the-tax-site.jpg'].no_receipt_since, 'number');
    const pauses = [60, 120, 240, 480, 960, 1920, 3840, 7680, 15360, 21600].map(v => `retry_in=${v}`);
    assert.deepEqual(output.match(/retry_in=\d+/g), pauses, output);
    assert.equal(output.match(/\[photo_begin\]/g).length, 1, output);
}

async function folder_parse(dir, photos)
{
    folder_fill(dir, photos);
    return folder_parse_filled(dir);
}

// Once with the tax site out of order, and again with it back.
async function folder_parse_twice(dir, photos)
{
    folder_fill(dir, photos);
    const guess = await folder_parse_filled(dir, {TAX_SITE_DOWN: '1'});
    return {guess, ...await folder_parse_filled(dir)};
}

// A photo parsed long ago, of which the site said eight days ago that it has no
// such receipt: what is remembered of it once the site was asked while out of
// order, and again with it back.
async function folder_ask_twice(dir)
{
    const name = '1-unknown.jpg';
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, name), 'not opened again');
    const {size, mtimeMs} = fs.statSync(path.join(dir, name));
    const known = {size, mtime: mtimeMs, status: 'waiting', qr_url: `${TAX_SITE}/UNKNOWN`, no_receipt_since: Date.now() - 8*24*60*60*1000};
    fs.writeFileSync(path.join(dir, '.receipts_state.json'), JSON.stringify({[name]: known}));
    await folder_parse_filled(dir, {TAX_SITE_DOWN: '1'});
    const outage = state_read(dir)[name];
    await folder_parse_filled(dir);
    return {outage, last: state_read(dir)[name]};
}

async function folder_parse_filled(dir, env = {})
{
    const tax_site_log = `${dir}.tax-site.log`;
    fs.writeFileSync(tax_site_log, '');
    const {code, output} = await parser_run(dir, {...env, TAX_SITE_LOG: tax_site_log});
    assert.equal(code, 0, output);
    const record_by_name = {};
    for (const name of fs.readdirSync(dir).sort()) {
        if (name.endsWith('.json') && !name.startsWith('.')) {
            record_by_name[path.basename(name, '.json')] = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
        }
    }
    return {output, record_by_name, urls: fs.readFileSync(tax_site_log, 'utf8').trim().split('\n')};
}

// Watched as the service does it, by a fast clock, until the line expected.
function folder_watch(dir, photos, expected)
{
    folder_fill(dir, photos);
    return new Promise(function (resolve) {
        let output = '';

        const args = ['--require', path.join(__dirname, 'tax_site.js'), '--require', path.join(__dirname, 'fast_clock.js'), PARSER_ENTRY, dir, '--watch'];
        const child = spawn(process.execPath, args, {env: {...process.env, TAX_SITE_LOG: `${dir}.tax-site.log`}});
        child.stdout.on('data', function (data) {
            output += data;
            if (expected.test(output)) {
                child.kill();
            }
        });
        child.stderr.on('data', v => output += v);
        child.on('close', () => resolve({output, state: state_read(dir)}));
    });
}

function state_read(dir)
{
    return JSON.parse(fs.readFileSync(path.join(dir, '.receipts_state.json'), 'utf8'));
}

function folder_fill(dir, photos)
{
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, '.receipts_state.json'), '{"cut off": {"si');
    for (const [name, scale, url, ...lines] of photos) {
        photo_draw(path.join(dir, name), scale, url, lines);
    }
}

// Nothing here writes HEIC: the one such photo is a file made of the same
// drawing (heif-enc -q 22).
function photo_draw(file, scale, url, lines)
{
    if (file.endsWith('.heic')) {
        fs.copyFileSync(HEIC_FIXTURE, file);
        return;
    }
    const args = [path.join(__dirname, 'receipt_photo.py'), file, String(scale), url, ...lines];
    const result = spawnSync('python3', args, {encoding: 'utf8'});
    assert.equal(result.status, 0, result.stderr);
}

// The photo 1-moved-away.jpg is moved out of the folder while its QR is being
// looked for.
function parser_run(dir, env)
{
    return new Promise(function (resolve) {
        let output = '';

        const args = ['--require', path.join(__dirname, 'tax_site.js'), PARSER_ENTRY, dir];
        const child = spawn(process.execPath, args, {env: {...process.env, ...env}});
        const moving_file = path.join(dir, '1-moved-away.jpg');
        child.stdout.on('data', output_append);
        child.stderr.on('data', output_append);
        child.on('close', v => resolve({code: v, output}));
        function output_append(data) {
            process.stdout.write(data);
            output += data;
            if (output.includes('[qr_decode_begin]') && fs.existsSync(moving_file)) {
                fs.renameSync(moving_file, `${dir}.moved-away.jpg`);
            }
        }
    });
}
