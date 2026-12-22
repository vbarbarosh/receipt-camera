const crypto = require('crypto');
const log = require('./log');

// The prefix says what the group is, "req_" a request, and is part of its uid.
function log_group_spawn(parent_uid = null, prefix = '')
{
    const out = `${prefix}${crypto.randomBytes(6).toString('hex')}`;
    if (parent_uid === null) {
        log(out, 'group_spawn');
    }
    else {
        log(out, 'group_spawn', `parent=${parent_uid}`);
    }
    return out;
}

module.exports = log_group_spawn;
