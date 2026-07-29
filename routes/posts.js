const express = require('express')
const router = express.Router()

const Post = require('../models/Post')
const verifyToken = require('../verifyToken')
const { postValidation, commentValidation } = require('../validations/validation')

// Every route below is protected by verifyToken — so ALL Quibble actions require a valid
// JWT (Phase B: authenticate the user on every action).

// Small helper: is a post still accepting interactions?
const isLive = (post) => Date.now() < post.expiresAt.getTime()

// Small helper: milliseconds left before a post expires (never negative).
const timeLeftMs = (post) => Math.max(0, post.expiresAt.getTime() - Date.now())


// ============================================================
// Action 2 — CREATE a post:  POST /api/posts
// ============================================================
router.post('/', verifyToken, async (req, res) => {
    // Validate the incoming data (title, body, topics[], expiresInMinutes).
    const { error } = postValidation(req.body)
    if (error) {
        return res.status(400).send({ message: error.details[0].message })
    }

    // Expiry time = now + the requested number of minutes.
    const expiresAt = new Date(Date.now() + req.body.expiresInMinutes * 60 * 1000)

    const post = new Post({
        title: req.body.title,
        body: req.body.body,
        topics: req.body.topics,
        ownerId: req.user._id,      // taken from the verified token, not the body (secure)
        ownerName: req.user.name,
        expiresAt: expiresAt
    })

    try {
        const saved = await post.save()
        res.status(201).send(saved)
    } catch (err) {
        res.status(400).send({ message: err.message })
    }
})


// ============================================================
// Action 3 — BROWSE posts by topic:  GET /api/posts/topic/:topic
// Optional filter ?status=Live | Expired  (Action 6 uses status=Expired)
// ============================================================
router.get('/topic/:topic', verifyToken, async (req, res) => {
    const topic = req.params.topic

    // Only the four known topics are valid.
    if (!Post.TOPICS.includes(topic)) {
        return res.status(400).send({ message: `Invalid topic. Choose one of: ${Post.TOPICS.join(', ')}` })
    }

    try {
        // A post "belongs to" a topic if the topic is in its topics array.
        let posts = await Post.find({ topics: topic }).sort({ createdAt: 1 })

        // Optional Live/Expired filter (computed, since status is a virtual field).
        const wanted = req.query.status
        if (wanted === 'Live') {
            posts = posts.filter(p => isLive(p))
        } else if (wanted === 'Expired') {
            posts = posts.filter(p => !isLive(p))
        }

        res.send(posts)
    } catch (err) {
        res.status(400).send({ message: err.message })
    }
})


// ============================================================
// Action 5 — MOST ACTIVE live post per topic:  GET /api/posts/topic/:topic/active
// "highest number of likes and dislikes" among posts that are still Live.
// ============================================================
router.get('/topic/:topic/active', verifyToken, async (req, res) => {
    const topic = req.params.topic
    if (!Post.TOPICS.includes(topic)) {
        return res.status(400).send({ message: `Invalid topic. Choose one of: ${Post.TOPICS.join(', ')}` })
    }

    try {
        const posts = await Post.find({ topics: topic })
        // Keep only Live posts, then pick the one with the largest interest (likes+dislikes).
        const live = posts.filter(p => isLive(p))
        if (live.length === 0) {
            return res.status(404).send({ message: 'No live posts in this topic' })
        }
        const mostActive = live.reduce((best, p) =>
            (p.likes.length + p.dislikes.length) > (best.likes.length + best.dislikes.length) ? p : best
        )
        res.send(mostActive)
    } catch (err) {
        res.status(400).send({ message: err.message })
    }
})


// ============================================================
// Action 4a — LIKE a post:  POST /api/posts/:id/like
// ============================================================
router.post('/:id/like', verifyToken, async (req, res) => {
    try {
        const post = await Post.findById(req.params.id)
        if (!post) return res.status(404).send({ message: 'Post not found' })

        // Expired posts accept no further interactions.
        if (!isLive(post)) {
            return res.status(403).send({ message: 'Post has expired. No further interactions allowed.' })
        }

        // Business rule: a post owner cannot like their own post (TC11).
        if (post.ownerId.equals(req.user._id)) {
            return res.status(403).send({ message: 'You cannot like your own post' })
        }

        // A user may like only once.
        if (post.likes.some(id => id.equals(req.user._id))) {
            return res.status(400).send({ message: 'You already liked this post' })
        }

        // Liking removes any previous dislike by the same user (a user holds one stance).
        post.dislikes = post.dislikes.filter(id => !id.equals(req.user._id))
        post.likes.push(req.user._id)

        await post.save()
        res.send({
            message: 'Liked',
            likes: post.likes.length,
            dislikes: post.dislikes.length,
            timeLeftMs: timeLeftMs(post)   // coursework: report time left on each interaction
        })
    } catch (err) {
        res.status(400).send({ message: err.message })
    }
})


// ============================================================
// Action 4b — DISLIKE a post:  POST /api/posts/:id/dislike
// ============================================================
router.post('/:id/dislike', verifyToken, async (req, res) => {
    try {
        const post = await Post.findById(req.params.id)
        if (!post) return res.status(404).send({ message: 'Post not found' })

        if (!isLive(post)) {
            return res.status(403).send({ message: 'Post has expired. No further interactions allowed.' })
        }

        // Symmetric rule: owner cannot dislike their own post either.
        if (post.ownerId.equals(req.user._id)) {
            return res.status(403).send({ message: 'You cannot dislike your own post' })
        }

        if (post.dislikes.some(id => id.equals(req.user._id))) {
            return res.status(400).send({ message: 'You already disliked this post' })
        }

        // Disliking removes any previous like by the same user.
        post.likes = post.likes.filter(id => !id.equals(req.user._id))
        post.dislikes.push(req.user._id)

        await post.save()
        res.send({
            message: 'Disliked',
            likes: post.likes.length,
            dislikes: post.dislikes.length,
            timeLeftMs: timeLeftMs(post)
        })
    } catch (err) {
        res.status(400).send({ message: err.message })
    }
})


// ============================================================
// Action 4c — COMMENT on a post:  POST /api/posts/:id/comment
// ============================================================
router.post('/:id/comment', verifyToken, async (req, res) => {
    // Validate the comment text.
    const { error } = commentValidation(req.body)
    if (error) {
        return res.status(400).send({ message: error.details[0].message })
    }

    try {
        const post = await Post.findById(req.params.id)
        if (!post) return res.status(404).send({ message: 'Post not found' })

        if (!isLive(post)) {
            return res.status(403).send({ message: 'Post has expired. No further interactions allowed.' })
        }

        // Note: unlike votes, commenting on your own post is allowed (only voting is restricted).
        post.comments.push({
            ownerId: req.user._id,
            ownerName: req.user.name,
            text: req.body.text,
            timeLeftMs: timeLeftMs(post)   // snapshot of time left when the comment was made
        })

        await post.save()
        res.status(201).send({
            message: 'Comment added',
            comments: post.comments,
            timeLeftMs: timeLeftMs(post)
        })
    } catch (err) {
        res.status(400).send({ message: err.message })
    }
})


// ============================================================
// Convenience — GET one post by id:  GET /api/posts/:id
// ============================================================
router.get('/:id', verifyToken, async (req, res) => {
    try {
        const post = await Post.findById(req.params.id)
        if (!post) return res.status(404).send({ message: 'Post not found' })
        res.send(post)
    } catch (err) {
        res.status(400).send({ message: err.message })
    }
})

module.exports = router
