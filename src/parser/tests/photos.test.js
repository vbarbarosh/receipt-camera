// Parses folders of made-up receipts side by side, one photo for each way a
// photo once stopped the ones after it.
const assert = require('node:assert/strict');
const cli = require('@vbarbarosh/node-helpers/src/cli');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {spawn, spawnSync} = require('node:child_process');

const PARSER_ENTRY = path.resolve(__dirname, '../index.js');
const TAX_SITE = 'https://sift-mev.sfs.md/receipt';
// Of each photo: its name, its scale, the text of its QR or "-", its lines.
const NO_RECEIPT_PHOTOS = [
    ['1-moved-away.jpg', 1, '-', 'CAFE EXEMPLU SRL'],
    ['2-shop-code.jpg', 1, 'https://shop.example/menu', 'follow us'],
    ['3-bakery.jpg', 1, `${TAX_SITE}/BAKERY`, 'BRUTARIE'],
];

cli(main);

async function main()
{
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'receipt-photos-test-'));
    try {
        const [no_receipt] = await Promise.all([
            folder_parse(path.join(root, 'no-receipt'), NO_RECEIPT_PHOTOS),
        ]);
        no_receipt_check(no_receipt);
        console.log('Passed: no photo stopped another');
    }
    finally {
        fs.rmSync(root, {recursive: true, force: true});
    }
}

function no_receipt_check({output, records_by_name, urls})
{
    assert.match(output, /\[photo_stage_error\] error=".*1-moved-away\.jpg/);
    assert.match(output, /\[photo_end_error\] \S+ retry_in=60\.000s/);
    assert.match(output, /\[photo_end_error\] \S+ status=failed reason="qr\/mev\/ocr all failed"/);
    assert.deepEqual(Object.keys(records_by_name), ['20261221_1410_brutarie_18'], output);
    // The shop's address was not opened.
    assert.deepEqual(urls, [`${TAX_SITE}/BAKERY`]);
}

async function folder_parse(dir, photos)
{
    fs.mkdirSync(dir);
    for (const [name, scale, url, ...lines] of photos) {
        photo_draw(path.join(dir, name), scale, url, lines);
    }
    const tax_site_log = `${dir}.tax-site.log`;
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
