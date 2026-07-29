const mongoose = require('mongoose')

// User collection: stores the identity and login credentials of each Quibble user.
// The password is never stored in plain text — routes/auth.js hashes it with bcrypt first.
const userSchema = mongoose.Schema({
    username: {
        type: String,
        required: true,
        min: 3,
        max: 256
    },
    email: {
        type: String,
        required: true,
        min: 6,
        max: 256
    },
    password: {
        type: String,
        required: true,
        min: 6,
        max: 1024
    },
    date: {
        type: Date,
        default: Date.now
    }
})

module.exports = mongoose.model('users', userSchema)
