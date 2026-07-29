/*
 * Quibble setup checker.
 *
 * Run with:  npm run check
 *
 * It verifies your .env file and tries to connect to MongoDB, then explains in plain
 * language what is wrong if anything fails — instead of printing a raw stack trace.
 */

require('dotenv/config')
const mongoose = require('mongoose')

const ok   = (m) => console.log('  \x1b[32m✓\x1b[0m ' + m)
const bad  = (m) => console.log('  \x1b[31m✗\x1b[0m ' + m)
const info = (m) => console.log('    ' + m)

console.log('\n=========== QUIBBLE SETUP CHECK ===========\n')

let problems = 0

// ---------- 1. Check the .env values ----------
console.log('1. Checking your .env file')

const conn = process.env.DB_CONNECTOR
const secret = process.env.TOKEN_SECRET

if (!conn) {
    bad('DB_CONNECTOR is missing.')
    info('Create a file named exactly ".env" in this folder (same level as app.js).')
    problems++
} else if (conn.includes('PASTE_YOUR_PASSWORD_HERE')) {
    bad('You have not set your password yet.')
    info('Open .env and replace PASTE_YOUR_PASSWORD_HERE with your Atlas password.')
    problems++
} else if (conn.includes('<') || conn.includes('>')) {
    bad('Your connection string still contains < > brackets.')
    info('Remove them — the password should sit there on its own.')
    problems++
} else {
    ok('DB_CONNECTOR found')
    // Pull the database name out of the string: ...net/<DBNAME>?...
    const dbName = conn.split('/').pop().split('?')[0]
    if (!dbName) {
        bad('No database name in the connection string.')
        info('Add QuibbleDB between the "/" and the "?" — otherwise every query returns [].')
        problems++
    } else {
        ok(`Database name: ${dbName}`)
        if (dbName !== 'QuibbleDB') {
            info(`Note: your models expect the collections "users" and "posts" inside ${dbName}.`)
        }
    }
}

if (!secret) {
    bad('TOKEN_SECRET is missing — login will crash without it.')
    problems++
} else if (secret.length < 16) {
    bad('TOKEN_SECRET is very short. Use a longer random string.')
    problems++
} else {
    ok(`TOKEN_SECRET found (${secret.length} characters)`)
}

// ---------- 2. Try to connect ----------
if (problems > 0 || !conn) {
    console.log('\nFix the above, then run "npm run check" again.\n')
    process.exit(1)
}

console.log('\n2. Connecting to MongoDB (this can take up to 15 seconds)')

mongoose.connect(conn, { serverSelectionTimeoutMS: 15000 })
    .then(async () => {
        ok('Connected to MongoDB')

        // List the collections so the user can see what is actually there.
        const collections = await mongoose.connection.db.listCollections().toArray()
        const names = collections.map(c => c.name)

        if (names.length === 0) {
            info('No collections yet — that is fine. They are created automatically')
            info('the first time you register a user or create a post.')
        } else {
            ok('Collections found: ' + names.join(', '))
            for (const expected of ['users', 'posts']) {
                if (!names.includes(expected)) {
                    info(`Note: no "${expected}" collection yet — it appears on first insert.`)
                }
            }
        }

        console.log('\n\x1b[32mAll good. Run "npm start" and your API is live.\x1b[0m\n')
        await mongoose.disconnect()
        process.exit(0)
    })
    .catch(err => {
        const msg = String(err.message || '')
        bad('Could not connect.')
        console.log()

        // Translate the common Atlas errors into something actionable.
        if (msg.includes('bad auth') || msg.includes('Authentication failed')) {
            info('CAUSE: wrong username or password.')
            info('FIX:   Atlas → Database Access → Edit your user → Edit Password.')
            info('       Use letters and numbers only (symbols break the URL).')
        } else if (msg.includes('ENOTFOUND') || msg.includes('querySrv')) {
            info('CAUSE: the cluster address is wrong, or you have no internet.')
            info('FIX:   Re-copy the string from Atlas → Connect → Drivers → Node.js.')
        } else if (msg.includes('whitelist') || msg.includes('Could not connect to any servers')
                   || msg.includes('timed out') || msg.includes('ServerSelection')) {
            info('CAUSE: Atlas is refusing the connection — almost always the IP whitelist.')
            info('FIX:   Atlas → Network Access → Add IP Address →')
            info('       "Allow Access From Anywhere" (0.0.0.0/0) → Confirm.')
            info('       Wait about a minute for it to take effect, then retry.')
            info('       (If that is already set, check you are online and not on a')
            info('       restricted network such as a university or office VPN.)')
        } else {
            info('Raw error: ' + msg)
        }

        console.log()
        process.exit(1)
    })
