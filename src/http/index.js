const RequestError = require('./RequestError');
const cli = require('@vbarbarosh/node-helpers/src/cli');
const config = require('../../config');
const dependencies_check = require('../parser/dependencies_check');
const format_log_value = require('../helpers/format_log_value');
const fs_append_utf8 = require('@vbarbarosh/node-helpers/src/fs_append_utf8');
const fs_mkdirp = require('@vbarbarosh/node-helpers/src/fs_mkdirp');
const fs_path_extname = require('@vbarbarosh/node-helpers/src/fs_path_extname');
const fs_path_join = require('@vbarbarosh/node-helpers/src/fs_path_join');
const fs_path_resolve = require('@vbarbarosh/node-helpers/src/fs_path_resolve');
const fs_read_buffer = require('@vbarbarosh/node-helpers/src/fs_read_buffer');
const fs_rename = require('@vbarbarosh/node-helpers/src/fs_rename');
const fs_rmf = require('@vbarbarosh/node-helpers/src/fs_rmf');
const fs_size_enoent = require('@vbarbarosh/node-helpers/src/fs_size_enoent');
const fs_stat = require('@vbarbarosh/node-helpers/src/fs_stat');
const fs_write = require('@vbarbarosh/node-helpers/src/fs_write');
const http = require('http');
const ignore = require('@vbarbarosh/node-helpers/src/ignore');
const log = require('../helpers/log');
const log_group_spawn = require('../helpers/log_group_spawn');
const os = require('os');
const page_version_read = require('./page_version_read');
const path = require('path');

let group_uid = null;
let phone_log_turn = Promise.resolve();

const PUBLIC_DIR = fs_path_join(__dirname, 'public');
const receipts_dir = (process.argv[2] === undefined) ? process.cwd() : fs_path_resolve(process.argv[2]);
const MAX_UPLOAD_BYTES = 30*1024*1024;
// A phone's report is one log line; the longest, an exception, is about 1 kB.
const MAX_REPORT_BYTES = 16*1024;
// A phone.log of this size moves aside to phone.1.log, over the one there, so
// that the two are all the reports ever take.
const MAX_PHONE_LOG_BYTES = 5*1024*1024;
const APK_NAME = 'receipt-camera.apk';

const MIME_BY_EXT = {
    '.apk': 'application/vnd.android.package-archive',
    '.css': 'text/css',
    '.html': 'text/html; charset=utf-8',
    '.ico': 'image/x-icon',
    '.js': 'text/javascript',
    '.ogg': 'audio/ogg',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.txt': 'text/plain',
    '.webmanifest': 'application/manifest+json',
};

const EXT_BY_MIME = {
    'image/heic': '.heic',
    'image/heif': '.heif',
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
};

cli(main);

async function main()
{
    group_uid = log_group_spawn();

    // The combined launcher already waited for the parser's preflight.
    if (!process.send) {
        await dependencies_check(group_uid);
    }
    await fs_mkdirp(receipts_dir);

    const server = http.createServer(function (request, response) {
        request_route(request, response).catch(e => request_fail(request, response, e));
    });

    server.listen(config.port, '0.0.0.0', function () {
        log(group_uid, 'server_listen', `port=${config.port} dir=${format_log_value(receipts_dir)}`);
        // Open on the phone, on the same wifi.
        for (const url of lan_urls_find()) {
            log(group_uid, 'server_lan_url', url);
        }
    });
}

async function request_route(request, response)
{
    if ((request.method === 'POST') && (request.url === '/upload')) {
        await upload_post(request, response);
        return;
    }
    if ((request.method === 'POST') && (request.url === '/client-log')) {
        await client_log_post(request, response);
        return;
    }
    if (request.url === '/apk-version.txt') {
        await apk_version_get(request, response);
        return;
    }
    if (request.url === '/version.js') {
        await page_version_get(request, response);
        return;
    }
    await static_get(request, response);
}

// Every error of a request ends here, and the server goes on. Only the
// message of a RequestError is written for the person; for any other error
// the answer holds the uid that finds it in the log, and nothing of the error.
function request_fail(request, response, error)
{
    const request_uid = log_group_spawn(group_uid, 'req_');
    const is_refusal = error instanceof RequestError;
    log(request_uid, 'request_error', `method=${request.method} path=${format_log_value(request.url.split('?')[0])} error=${format_log_value(error.message)}`);
    if (response.headersSent || response.destroyed) {
        response.destroy();
        return;
    }
    const message = is_refusal ? error.message : `Failed • ${request_uid}`;
    response.writeHead(is_refusal ? error.status : 500, {'content-type': 'application/json'});
    response.end(JSON.stringify({message, request_uid}));
    // What is left of a refused body is read and dropped: a connection closed
    // while the phone still sends can take the answer with it.
    request.resume();
}

// The whole body, refused as soon as it passes the limit. The request stays
// open then, so that it can still be answered.
async function request_body_read(request, max_bytes)
{
    let received_bytes = 0;

    const chunks = [];
    for await (const chunk of request.iterator({destroyOnReturn: false})) {
        received_bytes += chunk.length;
        if (received_bytes > max_bytes) {
            throw new RequestError(413, 'too large');
        }
        chunks.push(chunk);
    }
    return Buffer.concat(chunks);
}

// POST /upload (body, header:content-type)
async function upload_post(request, response)
{
    const photo = await request_body_read(request, MAX_UPLOAD_BYTES);
    if (photo.length === 0) {
        throw new RequestError(400, 'empty body');
    }
    const ext = EXT_BY_MIME[request.headers['content-type']] ?? '.jpg';
    const name = await receipt_write(ext, photo);
    const kb = Math.round(photo.length/1024);
    log(group_uid, 'upload_saved', `file=${format_log_value(name)} kb=${kb}`);
    response.writeHead(200, {'content-type': 'application/json'});
    response.end(JSON.stringify({saved: name, kb}));
}

// POST /client-log (body)
// A phone event, echoed to the console and appended to phone.log.
async function client_log_post(request, response)
{
    const body = await request_body_read(request, MAX_REPORT_BYTES);
    const details = format_phone_report(body.toString());
    log(group_uid, 'phone_report', details);
    await phone_log_append(`[${new Date().toISOString()}][${group_uid}][phone_report] ${details}\n`);
    response.writeHead(204);
    response.end();
}

// GET /apk-version.txt
// The version of the app this server has to install, 0 when it has none: run
// from the sources it has no built app. The app on the phone asks this first,
// to know that the laptop is there.
async function apk_version_get(request, response)
{
    const has_apk = await is_file(fs_path_join(PUBLIC_DIR, APK_NAME));
    const version = has_apk ? await fs_read_buffer(fs_path_join(PUBLIC_DIR, 'apk-version.txt')) : '0\n';
    response.writeHead(200, {'cache-control': 'no-store', 'content-type': 'text/plain'});
    response.end(version);
}

// GET /version.js
// The page loads it with its other modules: the version it shows is that of
// the copy on the phone, though a newer one may lie here by now.
async function page_version_get(request, response)
{
    const version = await page_version_read(PUBLIC_DIR);
    response.writeHead(200, {'cache-control': 'no-store', 'content-type': 'text/javascript'});
    response.end(`export default '${version}';\n`);
}

// GET /<path>
async function static_get(request, response)
{
    const url_path = request.url.split('?')[0];
    const relative = (url_path === '/') ? 'index.html' : url_path.slice(1);
    const file_path = fs_path_join(PUBLIC_DIR, relative);
    if (!file_path.startsWith(`${PUBLIC_DIR}${path.sep}`) || !(await is_file(file_path))) {
        throw new RequestError(404, 'not found');
    }

    response.writeHead(200, {
        'cache-control': 'no-store',
        'content-type': MIME_BY_EXT[fs_path_extname(file_path)] ?? 'application/octet-stream',
    });
    response.end(await fs_read_buffer(file_path));
}

async function is_file(file_path)
{
    try {
        return (await fs_stat(file_path)).isFile();
    }
    catch {
        return false;
    }
}

function format_phone_report(body)
{
    let report = null;
    try {
        report = JSON.parse(body);
    }
    catch {
        // not JSON
    }
    if ((report === null) || (typeof report !== 'object')) {
        return `invalid=${format_log_value(body.slice(0, 200))}`;
    }
    return `version=${format_log_value(report.version)} event=${format_log_value(report.event)} detail=${format_log_value(report.detail)}`;
}

// One report at a time: two that both find the file full would both move it.
function phone_log_append(line)
{
    const out = phone_log_turn.then(() => phone_log_write(line));
    phone_log_turn = out.catch(ignore);
    return out;
}

async function phone_log_write(line)
{
    const file_path = fs_path_join(receipts_dir, 'phone.log');
    if (await fs_size_enoent(file_path) >= MAX_PHONE_LOG_BYTES) {
        await fs_rename(file_path, fs_path_join(receipts_dir, 'phone.1.log'));
    }
    await fs_append_utf8(file_path, line);
}

// The write itself claims the name: "wx" fails when the file is there, so
// two photos of one second are never written over each other.
async function receipt_write(ext, photo)
{
    const base = receipt_base_from_date(new Date());
    for (let counter = 1; ; ++counter) {
        const name = (counter === 1) ? `${base}${ext}` : `${base}_${counter}${ext}`;
        const file_path = fs_path_join(receipts_dir, name);
        try {
            await fs_write(file_path, photo, {flag: 'wx'});
            return name;
        }
        catch (error) {
            if (error.code === 'EEXIST') {
                continue;
            }
            // Half a photo, cut off by a full disk, would be parsed as one.
            await fs_rmf(file_path);
            throw error;
        }
    }
}

function receipt_base_from_date(date)
{
    const ymd = `${date.getFullYear()}-${number_pad(date.getMonth() + 1)}-${number_pad(date.getDate())}`;
    const hms = `${number_pad(date.getHours())}-${number_pad(date.getMinutes())}-${number_pad(date.getSeconds())}`;
    return `receipt_${ymd}_${hms}`;
}

function number_pad(value)
{
    return String(value).padStart(2, '0');
}

function lan_urls_find()
{
    const out = [];
    for (const addresses of Object.values(os.networkInterfaces())) {
        for (const address of addresses) {
            if ((address.family === 'IPv4') && !address.internal) {
                out.push(`http://${address.address}:${config.port}/`);
            }
        }
    }
    return out;
}
