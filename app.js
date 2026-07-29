const express = require('express')
const app = express()

const mongoose = require('mongoose') //adding mongoose packet 
require('dotenv/config')

// Parse incoming JSON request bodies (built into modern Express).
app.use(express.json())

// A tiny health-check route so we can confirm the server is up from a browser.
app.get('/', (req, res) => {
    res.send('Quibble API is running. See /api/user and /api/posts.')
})

// Mount the two route groups.
const authRoute = require('./routes/auth')
const postsRoute = require('./routes/posts')
app.use('/api/user', authRoute)     // register + login
app.use('/api/posts', postsRoute)   // all Quibble actions (protected by JWT)

// Connected to MongoDB using the connection string from the .env file.
const MURL = process.env.DB_CONNECTOR
mongoose.connect(MURL)
    .then(() => console.log('MongoDB connector is on...'))
    .catch(err => console.error('MongoDB connection error:', err.message))

// Start the HTTP server. Port comes from .env, defaulting to 3000 (as taught in class).
const PORT = process.env.PORT || 3000
app.listen(PORT, () => console.log(`Server is running on port ${PORT}`))

module.exports = app
