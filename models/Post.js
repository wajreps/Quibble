const mongoose = require('mongoose')

// The four topics allowed by the coursework. A post can belong to one OR more of these.
const TOPICS = ['Politics', 'Health', 'Sport', 'Tech']

// A comment lives INSIDE a post (it has no meaning on its own), so we model it as an
// embedded sub-document rather than a separate collection.
const commentSchema = mongoose.Schema({
    ownerId:   { type: mongoose.Schema.Types.ObjectId, ref: 'users', required: true },
    ownerName: { type: String, required: true },   // e.g. "Nick" — who commented
    text:      { type: String, required: true },    // the comment body
    // Snapshot of how long the post had left when the comment was made (coursework asks for
    // "The time left for a post to expire" on each interaction). Stored in milliseconds.
    timeLeftMs: { type: Number, required: true },
    createdAt: { type: Date, default: Date.now }
})

const postSchema = mongoose.Schema({
    // --- Content ---
    title:  { type: String, required: true },                 // title of the post
    body:   { type: String, required: true },                 // message body of the post
    topics: { type: [String], enum: TOPICS, required: true }, // one or more of the 4 topics

    // --- Ownership ---
    ownerId:   { type: mongoose.Schema.Types.ObjectId, ref: 'users', required: true },
    ownerName: { type: String, required: true },   // human-readable owner name

    // --- Lifecycle / expiry ---
    createdAt: { type: Date, default: Date.now },  // timestamp of registration in the API
    expiresAt: { type: Date, required: true },     // after this, no more likes/dislikes/comments

    // --- Interactions ---
    // We store userIds (not just counts) so we can enforce: one vote per user, and an owner
    // cannot vote on their own post. A user cannot be in both arrays at once.
    likes:    { type: [mongoose.Schema.Types.ObjectId], ref: 'users', default: [] },
    dislikes: { type: [mongoose.Schema.Types.ObjectId], ref: 'users', default: [] },
    comments: { type: [commentSchema], default: [] }
})

// A "virtual" is a computed field that is not stored but is calculated on read.
// status: "Live" while now < expiresAt, otherwise "Expired".
postSchema.virtual('status').get(function () {
    return Date.now() < this.expiresAt.getTime() ? 'Live' : 'Expired'
})

// interest: total engagement = likes + dislikes. Used to find the "most active" post.
postSchema.virtual('interest').get(function () {
    return this.likes.length + this.dislikes.length
})

// Make virtuals appear when a post is converted to JSON (i.e. sent back to the client).
postSchema.set('toJSON', { virtuals: true })
postSchema.set('toObject', { virtuals: true })

module.exports = mongoose.model('posts', postSchema)
module.exports.TOPICS = TOPICS
