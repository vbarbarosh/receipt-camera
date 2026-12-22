const format_date = require('@vbarbarosh/node-helpers/src/format_date');
const fs_path_join = require('@vbarbarosh/node-helpers/src/fs_path_join');
const fs_readdir = require('@vbarbarosh/node-helpers/src/fs_readdir');
const fs_stat = require('@vbarbarosh/node-helpers/src/fs_stat');

// Built into the same folder, the app has a version of its own.
const APP_FILES = ['apk-version.txt', 'receipt-camera.apk'];

// The page's version is the time its files last changed, so that no change
// waits for someone to raise a number.
async function page_version_read(dir)
{
    const names = (await fs_readdir(dir)).filter(v => !APP_FILES.includes(v));
    const stats = await Promise.all(names.map(v => fs_stat(fs_path_join(dir, v))));
    return format_date(new Date(Math.max(...stats.map(v => v.mtimeMs))));
}

module.exports = page_version_read;
