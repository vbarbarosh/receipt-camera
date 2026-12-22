const ignore = require('@vbarbarosh/node-helpers/src/ignore');

const {execFile} = require('child_process');

// Runs a program and gives its stdout as a Buffer; input is written to its
// stdin. Its stderr stays out of the log, and is in the message of the error
// when it fails. Without a timeout it may take as long as it likes.
function command_run(cmd, args, {input, timeout = 0} = {})
{
    return new Promise(function (resolve, reject) {
        const child = execFile(cmd, args, {encoding: 'buffer', maxBuffer: 256*1024*1024, timeout}, function (error, stdout) {
            if (error) {
                reject(error.killed ? new Error(`${cmd} was stopped after ${timeout/1000} s`) : error);
            }
            else {
                resolve(stdout);
            }
        });
        // The child may exit before reading stdin.
        child.stdin.on('error', ignore);
        child.stdin.end(input);
    });
}

module.exports = command_run;
