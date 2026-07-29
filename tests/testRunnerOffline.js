/*
 * Offline Phase D runner (no MongoDB binary needed).
 *
 * It intercepts require() so that the REAL route files (routes/auth.js, routes/posts.js) and
 * the REAL validation/JWT/bcrypt logic load our in-memory models instead of the Mongoose ones.
 * Everything else — Express, Joi validation, bcrypt hashing, JWT signing/verifying, and every
 * business rule in the routes — is the genuine application code. Then it drives all 20 TCs.
 *
 * Run with:  npm test   (package.json points "test" here)
 */

const path = require('path')
const Module = require('module')
const { User, Post } = require('./inMemoryModels')

// --- require() interception: map the model paths to the in-memory versions ---
const realResolve = Module._resolveFilename
const userModelPath = path.resolve(__dirname, '../models/User.js')
const postModelPath = path.resolve(__dirname, '../models/Post.js')
const origLoad = Module._load
Module._load = function (request, parent, isMain) {
    if (parent) {
        const resolved = (() => { try { return realResolve.call(Module, request, parent, isMain) } catch { return null } })()
        if (resolved === userModelPath) return User
        if (resolved === postModelPath) return Post
    }
    return origLoad.apply(this, arguments)
}

// --- env needed by verifyToken/auth ---
process.env.TOKEN_SECRET = 'test_secret_for_quibble'

// Load the real Express app pieces WITHOUT starting a server or connecting to Mongo.
const express = require('express')
const authRoute = require('../routes/auth')
const postsRoute = require('../routes/posts')
const app = express()
app.use(express.json())
app.use('/api/user', authRoute)
app.use('/api/posts', postsRoute)

const request = require('supertest')

// --- test bookkeeping ---
let passed = 0, failed = 0
function check(name, condition, detail = '') {
    if (condition) { passed++; console.log(`  PASS  ${name}${detail ? '  — ' + detail : ''}`) }
    else { failed++; console.log(`  FAIL  ${name}${detail ? '  — ' + detail : ''}`) }
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const authed = (req, token) => req.set('auth-token', token)

async function main() {
    console.log('\n================ QUIBBLE PHASE D — 20 TEST CASES (offline harness) ================\n')

    // TC1 — register four users
    console.log('TC1 — Olga, Nick, Mary, Nestor register')
    const reg = {}
    for (const [name, email] of [['Olga', 'olga@q.com'], ['Nick', 'nick@q.com'], ['Mary', 'mary@q.com'], ['Nestor', 'nestor@q.com']]) {
        const r = await request(app).post('/api/user/register').send({ username: name, email, password: 'pass123' })
        reg[name] = r.statusCode
    }
    check('TC1 all four registered (201)', Object.values(reg).every(c => c === 201), JSON.stringify(reg))

    // TC2 — login → tokens
    console.log('\nTC2 — all four log in and receive JWT tokens')
    const tok = {}
    for (const [name, email] of [['Olga', 'olga@q.com'], ['Nick', 'nick@q.com'], ['Mary', 'mary@q.com'], ['Nestor', 'nestor@q.com']]) {
        const r = await request(app).post('/api/user/login').send({ email, password: 'pass123' })
        tok[name] = r.body['auth-token']
    }
    check('TC2 four tokens issued', Object.values(tok).every(t => typeof t === 'string' && t.length > 20))

    // TC3 — no token → 401
    console.log('\nTC3 — Olga calls the API without a token (should be 401)')
    const noTok = await request(app).get('/api/posts/topic/Tech')
    check('TC3 unauthorised without token (401)', noTok.statusCode === 401, `got ${noTok.statusCode}`)

    // TC4 — Olga posts in Tech, short expiry (2s) to demonstrate expiry rule later
    console.log('\nTC4 — Olga posts in Tech with a short expiry')
    const olgaPost = await authed(request(app).post('/api/posts'), tok.Olga)
        .send({ title: 'Olga on Tech', body: 'AI is booming', topics: ['Tech'], expiresInMinutes: 2 / 60 })
    check('TC4 Olga post created (201)', olgaPost.statusCode === 201, `status=${olgaPost.body.status}`)

    // TC5 — Nick posts in Tech
    console.log('\nTC5 — Nick posts in Tech')
    const nickPost = await authed(request(app).post('/api/posts'), tok.Nick)
        .send({ title: 'Nick on Tech', body: 'New GPUs', topics: ['Tech'], expiresInMinutes: 30 })
    check('TC5 Nick post created (201)', nickPost.statusCode === 201)
    const nickPostId = nickPost.body._id

    // TC6 — Mary posts in Tech
    console.log('\nTC6 — Mary posts in Tech')
    const maryPost = await authed(request(app).post('/api/posts'), tok.Mary)
        .send({ title: 'Mary on Tech', body: 'Quantum leaps', topics: ['Tech'], expiresInMinutes: 30 })
    check('TC6 Mary post created (201)', maryPost.statusCode === 201)
    const maryPostId = maryPost.body._id

    // TC7 — browse Tech: 3 posts, zero engagement
    console.log('\nTC7 — Nick & Olga browse Tech: 3 posts, zero likes/dislikes/comments')
    const browse7 = await authed(request(app).get('/api/posts/topic/Tech'), tok.Nick)
    check('TC7 three Tech posts exist', browse7.body.length === 3, `count=${browse7.body.length}`)
    check('TC7 all posts have zero engagement',
        browse7.body.every(p => p.likes.length === 0 && p.dislikes.length === 0 && p.comments.length === 0))

    // TC8 — Nick & Olga like Mary's post
    console.log("\nTC8 — Nick & Olga like Mary's Tech post")
    await authed(request(app).post(`/api/posts/${maryPostId}/like`), tok.Nick)
    const like8b = await authed(request(app).post(`/api/posts/${maryPostId}/like`), tok.Olga)
    check('TC8 Mary post now has 2 likes', like8b.body.likes === 2, `likes=${like8b.body.likes}`)

    // TC9 — Nestor likes Nick's, dislikes Mary's
    console.log("\nTC9 — Nestor likes Nick's post and dislikes Mary's post")
    const like9 = await authed(request(app).post(`/api/posts/${nickPostId}/like`), tok.Nestor)
    const dis9 = await authed(request(app).post(`/api/posts/${maryPostId}/dislike`), tok.Nestor)
    check('TC9 Nick post has 1 like', like9.body.likes === 1, `likes=${like9.body.likes}`)
    check('TC9 Mary post has 2 likes, 1 dislike', dis9.body.likes === 2 && dis9.body.dislikes === 1,
        `likes=${dis9.body.likes} dislikes=${dis9.body.dislikes}`)

    // TC10 — Nick browses Tech: counts visible, no comments
    console.log('\nTC10 — Nick browses Tech: like/dislike counts visible, no comments yet')
    const browse10 = await authed(request(app).get('/api/posts/topic/Tech'), tok.Nick)
    const mary10 = browse10.body.find(p => p._id === maryPostId)
    const nick10 = browse10.body.find(p => p._id === nickPostId)
    check('TC10 Mary: 2 likes / 1 dislike', mary10.likes.length === 2 && mary10.dislikes.length === 1)
    check('TC10 Nick: 1 like', nick10.likes.length === 1)
    check('TC10 no comments anywhere', browse10.body.every(p => p.comments.length === 0))

    // TC11 — Mary likes her own post → fail
    console.log("\nTC11 — Mary likes her OWN post (must fail)")
    const own11 = await authed(request(app).post(`/api/posts/${maryPostId}/like`), tok.Mary)
    check('TC11 owner cannot like own post (403)', own11.statusCode === 403, `got ${own11.statusCode}`)

    // TC12 — Nick & Olga round-robin comments, 2 each
    console.log("\nTC12 — Nick & Olga comment on Mary's post (round-robin, 2 each)")
    await authed(request(app).post(`/api/posts/${maryPostId}/comment`), tok.Nick).send({ text: 'Nick comment 1' })
    await authed(request(app).post(`/api/posts/${maryPostId}/comment`), tok.Olga).send({ text: 'Olga comment 1' })
    await authed(request(app).post(`/api/posts/${maryPostId}/comment`), tok.Nick).send({ text: 'Nick comment 2' })
    const c12 = await authed(request(app).post(`/api/posts/${maryPostId}/comment`), tok.Olga).send({ text: 'Olga comment 2' })
    check('TC12 Mary post has 4 comments', c12.body.comments.length === 4, `count=${c12.body.comments.length}`)

    // TC13 — Nick browses Tech: counts AND comments
    console.log('\nTC13 — Nick browses Tech: likes/dislikes AND comments visible')
    const browse13 = await authed(request(app).get('/api/posts/topic/Tech'), tok.Nick)
    const mary13 = browse13.body.find(p => p._id === maryPostId)
    check('TC13 Mary post shows 4 comments', mary13.comments.length === 4, `count=${mary13.comments.length}`)

    // TC14 — Nestor posts in Health, short expiry (3s)
    console.log('\nTC14 — Nestor posts in Health with a short expiry')
    const nestorHealth = await authed(request(app).post('/api/posts'), tok.Nestor)
        .send({ title: 'Nestor on Health', body: 'Sleep matters', topics: ['Health'], expiresInMinutes: 3 / 60 })
    check('TC14 Nestor Health post created (201)', nestorHealth.statusCode === 201)
    const nestorHealthId = nestorHealth.body._id

    // TC15 — Mary browses Health: only Nestor's post
    console.log("\nTC15 — Mary browses Health: only Nestor's post visible")
    const browse15 = await authed(request(app).get('/api/posts/topic/Health'), tok.Mary)
    check('TC15 exactly 1 Health post (Nestor\'s)',
        browse15.body.length === 1 && browse15.body[0]._id === nestorHealthId, `count=${browse15.body.length}`)

    // TC16 — Mary comments on Nestor's Health post
    console.log("\nTC16 — Mary comments on Nestor's Health post")
    const c16 = await authed(request(app).post(`/api/posts/${nestorHealthId}/comment`), tok.Mary).send({ text: 'Great point!' })
    check('TC16 comment added (201)', c16.statusCode === 201 && c16.body.comments.length === 1)

    // TC17 — after expiry, Mary dislikes → fail
    console.log("\nTC17 — wait for Health post to expire, then Mary dislikes it (must fail)")
    await sleep(3200)
    const dis17 = await authed(request(app).post(`/api/posts/${nestorHealthId}/dislike`), tok.Mary)
    check('TC17 interaction after expiry rejected (403)', dis17.statusCode === 403, `got ${dis17.statusCode}`)

    // TC18 — Nestor browses Health: 1 post, 1 comment
    console.log("\nTC18 — Nestor browses Health: 1 post, 1 comment")
    const browse18 = await authed(request(app).get('/api/posts/topic/Health'), tok.Nestor)
    check('TC18 one Health post with one comment',
        browse18.body.length === 1 && browse18.body[0].comments.length === 1,
        `posts=${browse18.body.length} comments=${browse18.body[0]?.comments.length}`)

    // TC19 — expired Sport posts → empty
    console.log('\nTC19 — Nick browses expired Sport posts: should be empty')
    const browse19 = await authed(request(app).get('/api/posts/topic/Sport?status=Expired'), tok.Nick)
    check('TC19 no expired Sport posts', Array.isArray(browse19.body) && browse19.body.length === 0,
        `count=${browse19.body.length}`)

    // TC20 — most active live Tech post → Mary's
    console.log("\nTC20 — Nestor queries most active live Tech post: should be Mary's")
    const active20 = await authed(request(app).get('/api/posts/topic/Tech/active'), tok.Nestor)
    check("TC20 most active Tech post is Mary's", active20.body._id === maryPostId,
        `interest=${active20.body.interest}`)

    console.log('\n==================================================================================')
    console.log(`RESULT: ${passed} passed, ${failed} failed, ${passed + failed} total`)
    console.log('==================================================================================\n')
    process.exit(failed === 0 ? 0 : 1)
}

main().catch(err => { console.error('Runner crashed:', err); process.exit(1) })
