// Parses folders of made-up receipts side by side, one photo for each way a
// photo once stopped the ones after it or a record came out wrong.
const assert = require('node:assert/strict');
const cli = require('@vbarbarosh/node-helpers/src/cli');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {spawn, spawnSync} = require('node:child_process');

const PARSER_ENTRY = path.resolve(__dirname, '../index.js');
const TAX_SITE = 'https://sift-mev.sfs.md/receipt';
// Of each photo: its name, its scale, the text of its QR or "-", its lines.
const ONE_NAME_PHOTOS = [
    ['1-first-guest.jpg', 1, `${TAX_SITE}/GUEST1`, 'CAFE EXEMPLU SRL', 'table 4'],
    ['2-second-guest.jpg', 1, `${TAX_SITE}/GUEST2`, 'CAFE EXEMPLU SRL', 'table 4'],
    ['3-first-guest-again.jpg', 1, `${TAX_SITE}/GUEST1`, 'CAFE EXEMPLU SRL', 'table 4'],
    ['4-first-guest-sharper.jpg', 1.2, '-', 'CAFE EXEMPLU SRL', 'TOTAL LEI 25.00', 'NUMERAR LEI 30.00', 'REST LEI 5.00', '21-12-2026 13:05'],
];
const NO_RECEIPT_PHOTOS = [
    ['1-moved-away.jpg', 1, '-', 'CAFE EXEMPLU SRL'],
    ['2-shop-code.jpg', 1, 'https://shop.example/menu', 'follow us'],
    ['3-bakery.jpg', 1, `${TAX_SITE}/BAKERY`, 'BRUTARIE'],
];
const OCR_PHOTOS = [
    ['1-discount.jpg', 1, '-', 'MARKET EXEMPLU SRL', 'SUBTOTAL 100.00', 'REDUCERE -10.00', 'TOTAL LEI 90.00', 'NUMERAR LEI 90.00', 'REST LEI 0.00', '21-12-2026 13:05'],
    ['2-dots.jpg', 1, '-', 'KIOSK EXEMPLU SRL', 'TOTAL LEI 45.00', 'NUMERAR LEI 50.00', 'REST LEI 5.00', 'DATA 21.12.2026 ORA 13:05:10'],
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
        const [one_name, no_receipt, ocr, silent, waiting] = await Promise.all([
            folder_parse(path.join(root, 'one-name'), ONE_NAME_PHOTOS),
            folder_parse(path.join(root, 'no-receipt'), NO_RECEIPT_PHOTOS),
            folder_parse(path.join(root, 'ocr'), OCR_PHOTOS),
            folder_parse(path.join(root, 'silent'), SILENT_PHOTOS),
            folder_watch(path.join(root, 'waiting'), WAITING_PHOTOS, /retry_in=240/),
        ]);
        one_name_check(one_name);
        no_receipt_check(no_receipt);
        ocr_check(ocr);
        silent_check(silent);
        waiting_check(waiting);
        console.log('Passed: every record right, and no photo stopped another');
    }
    finally {
        fs.rmSync(root, {recursive: true, force: true});
    }
}

// Two guests of one cafe pay the same in one minute, and the first one's
// receipt is photographed three times.
function one_name_check({output, records_by_name, urls})
{
    assert.deepEqual(Object.keys(records_by_name), ['20261221_1305_cafe_25', '20261221_1305_cafe_25_2'], output);
    const first = records_by_name['20261221_1305_cafe_25'];
    const second = records_by_name['20261221_1305_cafe_25_2'];
    assert.equal(first.qr_url, `${TAX_SITE}/GUEST1`);
    assert.equal(second.qr_url, `${TAX_SITE}/GUEST2`);
    assert.equal(second.mev.total, 25.4);
    assert.equal(second.image, '20261221_1305_cafe_25_2.jpg');
    // The last photo was read by OCR: a better picture, the record stays.
    assert.match(output, /\[photo_duplicate_replaced\] target=20261221_1305_cafe_25\.jpg/);
    assert.equal(first.source, 'mev');
    assert.deepEqual(urls, [`${TAX_SITE}/GUEST1`, `${TAX_SITE}/GUEST2`, `${TAX_SITE}/GUEST1`]);
}

function no_receipt_check({output, records_by_name, urls})
{
    // The state file of every folder was cut off by a stop.
    assert.match(output, /\[state_unreadable\] /);
    assert.match(output, /\[photo_stage_error\] error=".*1-moved-away\.jpg/);
    assert.match(output, /\[photo_end_error\] \S+ retry_in=60\.000s/);
    assert.match(output, /\[photo_end_error\] \S+ status=failed reason="qr\/mev\/ocr all failed"/);
    assert.deepEqual(Object.keys(records_by_name), ['20261221_1410_brutarie_18'], output);
    // The shop's address was not opened.
    assert.deepEqual(urls, [`${TAX_SITE}/BAKERY`]);
}

function ocr_check({output, records_by_name})
{
    assert.deepEqual(Object.keys(records_by_name), ['20261221_1305_kiosk_45', '20261221_1305_market_90'], output);
    assert.equal(records_by_name['20261221_1305_market_90'].ocr.total_confirmed, true);
}

// Asked three times for the first photo, and not at all for the one behind it.
function silent_check({output, urls})
{
    assert.deepEqual(urls, [`${TAX_SITE}/SILENT`, `${TAX_SITE}/SILENT`, `${TAX_SITE}/SILENT`]);
    assert.match(output, /reason="MEV fetch failed \(out of reach a moment ago\)"/);
}

// Each pause is twice the last.
function waiting_check({output})
{
    assert.deepEqual(output.match(/retry_in=\d+/g), ['retry_in=60', 'retry_in=120', 'retry_in=240'], output);
}

async function folder_parse(dir, photos)
{
    folder_fill(dir, photos);
    const tax_site_log = `${dir}.tax-site.log`;
    fs.writeFileSync(tax_site_log, '');
    const {code, output} = await parser_run(dir, tax_site_log);
    assert.equal(code, 0, output);
    const records_by_name = {};
    for (const name of fs.readdirSync(dir).sort()) {
        if (name.endsWith('.json') && !name.startsWith('.')) {
            records_by_name[path.basename(name, '.json')] = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
        }
    }
    return {output, records_by_name, urls: fs.readFileSync(tax_site_log, 'utf8').trim().split('\n')};
}

// Watched as the service does it, by a fast clock, until the line expected.
function folder_watch(dir, photos, expected)
{
    folder_fill(dir, photos);
    return new Promise(function (resolve) {
        const args = ['--require', path.join(__dirname, 'tax_site.js'), '--require', path.join(__dirname, 'fast_clock.js'), PARSER_ENTRY, dir, '--watch'];
        const child = spawn(process.execPath, args, {env: {...process.env, TAX_SITE_LOG: `${dir}.tax-site.log`}});
        let output = '';
        child.stdout.on('data', function (data) {
            output += data;
            if (expected.test(output)) {
                child.kill();
            }
        });
        child.stderr.on('data', v => output += v);
        child.on('close', () => resolve({output}));
    });
}

function folder_fill(dir, photos)
{
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, '.receipts_state.json'), '{"cut off": {"si');
    for (const [name, scale, url, ...lines] of photos) {
        photo_draw(path.join(dir, name), scale, url, lines);
    }
}

function photo_draw(file, scale, url, lines)
{
    const args = [path.join(__dirname, 'receipt_photo.py'), file, String(scale), url, ...lines];
    const result = spawnSync('python3', args, {encoding: 'utf8'});
    assert.equal(result.status, 0, result.stderr);
}

// The photo 1-moved-away.jpg is moved out of the folder while its QR is being
// looked for.
function parser_run(dir, tax_site_log)
{
    return new Promise(function (resolve) {
        const args = ['--require', path.join(__dirname, 'tax_site.js'), PARSER_ENTRY, dir];
        const child = spawn(process.execPath, args, {env: {...process.env, TAX_SITE_LOG: tax_site_log}});
        const moving_file = path.join(dir, '1-moved-away.jpg');
        let output = '';
        child.stdout.on('data', output_append);
        child.stderr.on('data', output_append);
        child.on('close', code => resolve({code, output}));
        function output_append(data) {
            process.stdout.write(data);
            output += data;
            if (output.includes('[qr_decode_begin]') && fs.existsSync(moving_file)) {
                fs.renameSync(moving_file, `${dir}.moved-away.jpg`);
            }
        }
    });
}
