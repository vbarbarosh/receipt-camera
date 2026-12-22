const command_run = require('../helpers/command_run');
const config = require('../../config');
const format_seconds = require('../helpers/format_seconds');
const fs_path_join = require('@vbarbarosh/node-helpers/src/fs_path_join');
const log = require('../helpers/log');

async function dependencies_check(group_uid)
{
    await qr_scanners_check(group_uid);
    await tesseract_check(group_uid);
    await rembg_check(group_uid);
}

async function qr_scanners_check(group_uid)
{
    const time0 = performance.now();
    log(group_uid, 'dependencies_qr_check_begin');
    try {
        await command_run('python3', [fs_path_join(__dirname, 'qr_wechat.py'), '--check'], {timeout: 15000});
    }
    catch (error) {
        log(group_uid, 'dependencies_qr_check_end_error', format_seconds(performance.now() - time0));
        throw new Error(`Native QR scanners are required and failed their decode check.
Install opencv-contrib-python-headless and zxing-cpp in the python3 environment.
${error.message}`);
    }
    log(group_uid, 'dependencies_qr_check_end_ok', format_seconds(performance.now() - time0));
}

// Asked for two languages, tesseract goes on with the one that loads: each is
// asked for on its own.
async function tesseract_check(group_uid)
{
    const time0 = performance.now();
    log(group_uid, 'dependencies_tesseract_check_begin');
    try {
        const input = Buffer.concat([Buffer.from('P5\n64 64\n255\n'), Buffer.alloc(64*64, 255)]);
        for (const lang of ['ron', 'eng']) {
            await command_run('tesseract', ['-', 'stdout', '-l', lang, '--psm', '4'], {input, timeout: 15000});
        }
    }
    catch (error) {
        log(group_uid, 'dependencies_tesseract_check_end_error', format_seconds(performance.now() - time0));
        throw new Error(`tesseract is required and could not read in Romanian and English.
Install tesseract-ocr, tesseract-ocr-ron and tesseract-ocr-eng.
${error.message}`);
    }
    log(group_uid, 'dependencies_tesseract_check_end_ok', format_seconds(performance.now() - time0));
}

// First use may download the model.
async function rembg_check(group_uid)
{
    const model = config.rembg_model;
    const time0 = performance.now();
    log(group_uid, 'dependencies_rembg_check_begin', `model=${model}`);
    try {
        // Exercise the actual CLI/backend/model, not merely command presence.
        const pixels = Buffer.alloc(32*64*3);
        for (let y = 8; y < 56; ++y) {
            for (let x = 8; x < 24; ++x) {
                pixels.fill(255, (y*32 + x)*3, (y*32 + x + 1)*3);
            }
        }
        const input = Buffer.concat([Buffer.from('P6\n32 64\n255\n'), pixels]);
        const mask = await command_run('rembg', ['i', '-m', model, '-om', '-', '-'], {input, timeout: 120000});
        const size = await command_run('convert', ['-', '-format', '%w %h', 'info:'], {input: mask, timeout: 15000});
        if (size.toString() !== '32 64') {
            throw new Error('rembg did not return a readable mask with the expected dimensions');
        }
    }
    catch (error) {
        log(group_uid, 'dependencies_rembg_check_end_error', format_seconds(performance.now() - time0));
        throw new Error(`rembg (${model}) is required and failed its model check.
Install rembg[cpu,cli] and ImageMagick; verify the model can load.
${error.message}`);
    }
    log(group_uid, 'dependencies_rembg_check_end_ok', format_seconds(performance.now() - time0));
}

module.exports = dependencies_check;
