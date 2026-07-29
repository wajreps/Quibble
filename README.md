# Quibble

A Twitter-like RESTful SaaS built for the Cloud Computing coursework. Users register, log in
(receiving a JWT), post short messages under one or more topics (Politics, Health, Sport, Tech),
and interact with each other's posts through likes, dislikes, and comments. Posts expire after a
set time, after which they can still be read but accept no further interactions.

Built with **Node.js + Express + MongoDB (Mongoose)**, following the warestack/cc lab tutorials
(Class-2 routing, Class-3 Mongoose CRUD, Class-4 JWT auth, Class-5/6 Docker + GCP deployment).

## Folder structure

```
quibble/
├── app.js                     # Entry point: wires routes + connects to MongoDB
├── check-setup.js             # `npm run check` — validates .env and the DB connection
├── package.json               # Dependencies and npm scripts
├── Dockerfile                 # Container image (Alpine + Node), for VM deployment
├── .env.example               # Template for the .env you create locally / on the VM
├── models/
│   ├── User.js                # User collection (username, email, hashed password)
│   └── Post.js                # Post collection (topics, expiry, likes/dislikes, comments)
├── routes/
│   ├── auth.js                # POST /api/user/register, POST /api/user/login
│   └── posts.js               # All Quibble actions (create, browse, like, dislike, comment...)
├── validations/
│   └── validation.js          # Joi input validation for register/login/post/comment
├── verifyToken.js             # JWT middleware protecting every Quibble action
├── postman/
│   └── Quibble.postman_collection.json   # Importable Postman collection (Phase D)
├── tests/
│   ├── testRunnerOffline.js   # Runs all 20 test cases (no DB binary needed) — `npm test`
│   └── inMemoryModels.js      # In-memory model stand-ins used only by the offline runner
├── labs/                      # Class tutorials rewritten to build Quibble directly
├── DEVLOG.md                  # Step-by-step development log
└── REPORT.md                  # Technical report (design, endpoints, testing, deployment)
```

## Building it yourself from the labs

If you want to build this project step by step (rather than just running the finished code),
follow `labs/README.md`. Those are the class lab tutorials with every step retargeted at Quibble,
so you build the coursework directly instead of the MiniFilm practice app.

## Run it locally

1. Install Node.js (v18+) and have a MongoDB available (local `mongod` or a free MongoDB Atlas
   cluster).
2. Create a `.env` file from the template and fill it in:
   ```
   DB_CONNECTOR=mongodb://127.0.0.1:27017/DBQuibble
   TOKEN_SECRET=some_long_random_secret
   PORT=3000
   ```
3. Install dependencies, verify your setup, then start:
   ```
   npm install
   npm run check     # verifies .env and tests the database connection
   npm start
   ```
   `npm run check` explains in plain language what is wrong if the database will not
   connect (wrong password, missing database name, IP not whitelisted).
4. The API is now at `http://localhost:3000`. Import the Postman collection from `postman/`
   and set the `baseUrl` variable to `http://localhost:3000`.

## Run the tests (Phase D)

```
npm test
```

This runs the Node.js testing application, which drives all 20 coursework test cases
(Olga, Nick, Mary, Nestor) and prints PASS/FAIL for each. It needs no database binary.

## API endpoints (quick reference)

| Method | Endpoint                                   | Purpose                              | Auth |
|--------|--------------------------------------------|--------------------------------------|------|
| POST   | `/api/user/register`                       | Register a new user                  | No   |
| POST   | `/api/user/login`                          | Log in, receive a JWT                | No   |
| POST   | `/api/posts`                               | Create a post                        | Yes  |
| GET    | `/api/posts/topic/:topic`                  | Browse posts in a topic              | Yes  |
| GET    | `/api/posts/topic/:topic?status=Expired`   | Browse expired posts (history)       | Yes  |
| GET    | `/api/posts/topic/:topic/active`           | Most active live post in a topic     | Yes  |
| POST   | `/api/posts/:id/like`                      | Like a post                          | Yes  |
| POST   | `/api/posts/:id/dislike`                   | Dislike a post                       | Yes  |
| POST   | `/api/posts/:id/comment`                   | Comment on a post                    | Yes  |
| GET    | `/api/posts/:id`                           | Get one post by id                   | Yes  |

Protected endpoints require the JWT in an `auth-token` header.
