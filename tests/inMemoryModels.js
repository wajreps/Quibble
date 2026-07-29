/*
 * A tiny in-memory stand-in for the two Mongoose models, used ONLY by the offline test
 * harness (tests/testRunnerOffline.js). It reproduces exactly the Mongoose methods the
 * route handlers call — findOne, findById, find(...).sort(...), and doc.save() — plus the
 * ObjectId .equals() semantics and the Post virtuals (status, interest) and toJSON.
 *
 * The REAL app still uses real MongoDB/Mongoose (models/User.js, models/Post.js). This file
 * exists purely so the 20 test cases can run in an environment without a MongoDB binary.
 */

let counter = 1
function newId() {
    // Mongoose ObjectIds expose .equals(); we mimic that with a wrapper around a string.
    const hex = (Date.now().toString(16) + (counter++).toString(16).padStart(6, '0')).padStart(24, '0').slice(-24)
    return makeId(hex)
}
function makeId(value) {
    return {
        _isId: true,
        toString() { return value },
        toHexString() { return value },
        // toJSON makes JSON.stringify emit the plain hex string (like a real ObjectId),
        // so _id fields in HTTP responses are usable strings, not {_isId:true}.
        toJSON() { return value },
        equals(other) { return other != null && other.toString() === value }
    }
}

// ---------------- User model ----------------
const userStore = []
class User {
    constructor(data) {
        this._id = newId()
        this.username = data.username
        this.email = data.email
        this.password = data.password
        this.date = new Date()
    }
    async save() { userStore.push(this); return this }
    static async findOne(query) {
        return userStore.find(u => Object.entries(query).every(([k, v]) => u[k] === v)) || null
    }
    static async findById(id) {
        const s = id.toString()
        return userStore.find(u => u._id.toString() === s) || null
    }
    static _reset() { userStore.length = 0 }
}

// ---------------- Post model ----------------
const TOPICS = ['Politics', 'Health', 'Sport', 'Tech']
const postStore = []

// A plain post object that carries computed virtuals when serialized.
function decorate(post) {
    Object.defineProperty(post, 'status', {
        get() { return Date.now() < this.expiresAt.getTime() ? 'Live' : 'Expired' },
        enumerable: true, configurable: true
    })
    Object.defineProperty(post, 'interest', {
        get() { return this.likes.length + this.dislikes.length },
        enumerable: true, configurable: true
    })
    return post
}

// A special array whose push() casts plain string ids into id objects (with .equals),
// exactly like a Mongoose array typed as [ObjectId] does. filter() returns the same kind.
function idArray(initial = []) {
    const arr = initial.map(v => (v && v._isId ? v : makeId(v.toString())))
    const origPush = arr.push.bind(arr)
    arr.push = (...vals) => origPush(...vals.map(v => (v && v._isId ? v : makeId(v.toString()))))
    return arr
}

class Post {
    constructor(data) {
        this._id = newId()
        this.title = data.title
        this.body = data.body
        this.topics = data.topics
        // ownerId may arrive as a string (from the JWT) — cast it so .equals() works.
        this.ownerId = (data.ownerId && data.ownerId._isId) ? data.ownerId : makeId(data.ownerId.toString())
        this.ownerName = data.ownerName
        this.createdAt = new Date()
        this.expiresAt = data.expiresAt
        // Store the backing arrays privately; the public likes/dislikes use getters/setters
        // so that ANY assignment (e.g. post.likes = post.likes.filter(...)) re-casts to an
        // id-array, mirroring how Mongoose re-casts values assigned to an [ObjectId] path.
        this._likes = idArray()
        this._dislikes = idArray()
        Object.defineProperty(this, 'likes', {
            get() { return this._likes },
            set(v) { this._likes = idArray(v) },
            enumerable: true, configurable: true
        })
        Object.defineProperty(this, 'dislikes', {
            get() { return this._dislikes },
            set(v) { this._dislikes = idArray(v) },
            enumerable: true, configurable: true
        })
        this.comments = []
        decorate(this)
    }
    async save() {
        if (!postStore.includes(this)) postStore.push(this)
        return this
    }
    static async findById(id) {
        const s = id.toString()
        return postStore.find(p => p._id.toString() === s) || null
    }
    // Supports the { topics: <topic> } query used by the browse route, and returns a
    // chainable object with .sort() to match Mongoose's fluent API.
    static find(query = {}) {
        let results = postStore.slice()
        if (query.topics) results = results.filter(p => p.topics.includes(query.topics))
        const chain = {
            sort() { results.sort((a, b) => a.createdAt - b.createdAt); return results },
            then(resolve) { resolve(results) } // allow `await Post.find(...)` without .sort()
        }
        return chain
    }
    static _reset() { postStore.length = 0 }
}
Post.TOPICS = TOPICS

// Comments are pushed as plain objects; give each an ownerId with .equals for symmetry.
module.exports = { User, Post, makeId }
