// Loaded into the parser with --require by photos.test.js: its clock runs 2000
// times as fast, so that a night of pauses takes fifteen seconds.
const SPEED = 2000;

const date_now = Date.now;
const set_timeout = globalThis.setTimeout;
const time0 = date_now();

Date.now = fast_clock_now;
globalThis.setTimeout = fast_clock_timeout_set;

function fast_clock_now()
{
    return time0 + (date_now() - time0)*SPEED;
}

function fast_clock_timeout_set(fn, ms, ...args)
{
    return set_timeout(fn, ms/SPEED, ...args);
}
