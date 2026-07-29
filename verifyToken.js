const jsonwebtoken = require('jsonwebtoken')

// Middleware that runs BEFORE every protected route.
// It reads the JWT from the "auth-token" header, verifies the signature, and attaches
// the decoded user (id + name) to req.user so the route knows who is acting.
// Any request without a valid token is rejected with 401 (Phase B requirement:
// "Unauthorised users are not allowed to access your resources").
function auth(req, res, next) {
    const token = req.header('auth-token')
    if (!token) {
        return res.status(401).send({ message: 'Access denied. No token provided.' })
    }
    try {
        const verified = jsonwebtoken.verify(token, process.env.TOKEN_SECRET)
        req.user = verified   // { _id, name } — set when the token was signed at login
        next()                // token is valid → continue to the actual route handler
    } catch (err) {
        return res.status(401).send({ message: 'Invalid token' })
    }
}

module.exports = auth
