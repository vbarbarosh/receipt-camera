const UserFriendlyError = require('@vbarbarosh/node-helpers/src/errors/UserFriendlyError');

// A refused request: its http status, and a message written for the person.
class RequestError extends UserFriendlyError
{
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

module.exports = RequestError;
