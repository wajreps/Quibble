const express = require('express')
const router = express.Router()

const User = require('../models/User')
const { registerValidation, loginValidation } = require('../validations/validation')

const bcryptjs = require('bcryptjs')
const jsonwebtoken = require('jsonwebtoken')

// -------- REGISTER: POST /api/user/register --------
// Creates a new user. Password is hashed before storage. (Action 1 / Phase B)
router.post('/register', async (req, res) => {
    // The WHOLE handler is wrapped: if any database call fails, we return an error
    // response instead of letting the rejection crash the Node process.
    try {
        // 1) Validate the shape of the input (username/email/password).
        const { error } = registerValidation(req.body)
        if (error) {
            return res.status(400).send({ message: error.details[0].message })
        }

        // 2) Reject duplicate accounts (same email).
        const userExists = await User.findOne({ email: req.body.email })
        if (userExists) {
            return res.status(400).send({ message: 'User already exists' })
        }

        // 3) Hash the password so we never store it in plain text.
        const salt = await bcryptjs.genSalt(5)
        const hashedPassword = await bcryptjs.hash(req.body.password, salt)

        // 4) Save the user.
        const user = new User({
            username: req.body.username,
            email: req.body.email,
            password: hashedPassword
        })
        const savedUser = await user.save()

        // Return only safe fields (never echo the password hash back).
        res.status(201).send({ _id: savedUser._id, username: savedUser.username, email: savedUser.email })
    } catch (err) {
        res.status(500).send({ message: 'Registration failed: ' + err.message })
    }
})

// -------- LOGIN: POST /api/user/login --------
// Verifies credentials and returns a JWT (the OAuth2-style bearer token). (Action 1 / TC2)
router.post('/login', async (req, res) => {
    try {
        // 1) Validate input.
        const { error } = loginValidation(req.body)
        if (error) {
            return res.status(400).send({ message: error.details[0].message })
        }

        // 2) The user must exist.
        const user = await User.findOne({ email: req.body.email })
        if (!user) {
            return res.status(400).send({ message: 'User does not exist' })
        }

        // 3) The password must match the stored hash.
        const passwordValid = await bcryptjs.compare(req.body.password, user.password)
        if (!passwordValid) {
            return res.status(400).send({ message: 'Password is wrong' })
        }

        // 4) Sign a token carrying the user's id AND name, so later interactions know who acted.
        const token = jsonwebtoken.sign(
            { _id: user._id, name: user.username },
            process.env.TOKEN_SECRET
        )
        res.header('auth-token', token).send({ 'auth-token': token })
    } catch (err) {
        res.status(500).send({ message: 'Login failed: ' + err.message })
    }
})

module.exports = router
