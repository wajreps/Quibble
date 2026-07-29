const joi = require('joi')

const TOPICS = ['Politics', 'Health', 'Sport', 'Tech']

// --- Auth validations (based on Class-4 mini-film-auth) ---

const registerValidation = (data) => {
    const schema = joi.object({
        username: joi.string().required().min(3).max(256),
        email:    joi.string().required().min(6).max(256).email(),
        password: joi.string().required().min(6).max(1024)
    })
    return schema.validate(data)
}

const loginValidation = (data) => {
    const schema = joi.object({
        email:    joi.string().required().min(6).max(256).email(),
        password: joi.string().required().min(6).max(1024)
    })
    return schema.validate(data)
}

// --- Quibble post validation ---
// A post needs a title, a body, at least one valid topic, and an expiry in minutes.
const postValidation = (data) => {
    const schema = joi.object({
        title: joi.string().required().min(1).max(256),
        body:  joi.string().required().min(1).max(2048),
        // topics: array of 1+ values, each must be one of the four allowed topics.
        topics: joi.array().items(joi.string().valid(...TOPICS)).min(1).required(),
        // How many minutes until the post expires (must be a positive number).
        expiresInMinutes: joi.number().positive().required()
    })
    return schema.validate(data)
}

// --- Comment validation ---
const commentValidation = (data) => {
    const schema = joi.object({
        text: joi.string().required().min(1).max(1024)
    })
    return schema.validate(data)
}

module.exports = {
    registerValidation,
    loginValidation,
    postValidation,
    commentValidation
}
