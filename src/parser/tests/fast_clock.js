// Loaded into the parser with --require by photos.test.js: its clock runs 200
// times as fast, so that a pause of a minute takes a third of a second.
const SPEED = 200;

const date_now = Date.now;
const set_timeout = globalThis.setTimeout;
const time0 = date_now();

Date.now = () => time0 + (date_now() - time0)*SPEED;
globalThis.setTimeout = (fn, ms, ...args) => set_timeout(fn, ms/SPEED, ...args);
