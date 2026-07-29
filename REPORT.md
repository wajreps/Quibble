# Quibble — Technical Report

**Module:** Cloud Computing (BUCI028H6) — Resit Coursework
**System:** Quibble, a Twitter-like RESTful Software-as-a-Service
**Stack:** Node.js, Express, MongoDB (Mongoose), JWT, Docker, Google Cloud VM

---

## 1. Introduction

Quibble is a cloud SaaS where authenticated users post short messages under one or more topics
(Politics, Health, Sport, Tech) and interact with each other through likes, dislikes, and
comments. Each post has an expiry time; once expired it stays visible for reading but rejects
further interactions. The service is a REST API, secured with JSON Web Tokens (JWT), backed by
MongoDB, containerised with Docker, and deployed on a Google Cloud virtual machine.

The implementation reuses the patterns taught in the module labs (warestack/cc): Express routing
(Class-2), Mongoose models and CRUD (Class-3), JWT authentication with bcrypt and Joi validation
(Class-4), and Docker deployment to a GCP VM (Class-5 and Class-6). This report maps directly to
the coursework phases A–H.

---

## 2. System design

### 2.1 Architecture

Quibble is a single Node.js/Express service exposing a REST API, talking to a MongoDB database.
The request flow is:

```
Client (Postman / test app)
        │  HTTP + JSON, JWT in "auth-token" header
        ▼
Express app (app.js)
        │
        ├── /api/user  → routes/auth.js      (register, login — public)
        └── /api/posts → routes/posts.js      (protected by verifyToken.js)
                              │
                              ▼
                        Mongoose models (User, Post)
                              │
                              ▼
                           MongoDB
```

Separation of concerns keeps the code readable (Phase G): models define the data, routes hold the
logic, `validations/` holds input checks, and `verifyToken.js` is a single reusable auth gate.

### 2.2 Database design (Phase C)

The data has two natural entities plus one embedded structure, so I used **two collections** and
**one embedded sub-document**:

**`users` collection**

| Field    | Type   | Notes                                    |
|----------|--------|------------------------------------------|
| _id      | ObjectId | Auto-generated identifier              |
| username | String | 3–256 chars                              |
| email    | String | Unique login identity                    |
| password | String | Stored only as a bcrypt hash             |
| date     | Date   | Registration timestamp                   |

**`posts` collection**

| Field      | Type          | Notes                                                       |
|------------|---------------|-------------------------------------------------------------|
| _id        | ObjectId      | The post identifier                                         |
| title      | String        | Title of the post                                          |
| body       | String        | Message body                                               |
| topics     | [String]      | One or more of Politics / Health / Sport / Tech            |
| ownerId    | ObjectId      | Reference to the posting user                              |
| ownerName  | String        | Human-readable owner name (e.g. "Mary")                    |
| createdAt  | Date          | Timestamp of registration in the API                       |
| expiresAt  | Date          | After this, no further interactions                        |
| likes      | [ObjectId]    | User ids who liked (array, not a counter — see below)      |
| dislikes   | [ObjectId]    | User ids who disliked                                      |
| comments   | [Comment]     | Embedded sub-documents (below)                             |
| status     | virtual       | Computed: "Live" if now < expiresAt, else "Expired"        |
| interest   | virtual       | Computed: likes.length + dislikes.length                   |

**Embedded `comment` sub-document** (lives inside a post — a comment has no life of its own):

| Field      | Type     | Notes                                                     |
|------------|----------|-----------------------------------------------------------|
| ownerId    | ObjectId | Who commented                                             |
| ownerName  | String   | Their name                                               |
| text       | String   | The comment body                                         |
| timeLeftMs | Number   | Time the post had left when the comment was made (ms)    |
| createdAt  | Date     | When the comment was made                                |

**Design decisions and why they matter (computational thinking, Phase G):**

- **Likes/dislikes are arrays of user ids, not integer counters.** This lets the API enforce two
  rules cheaply: (a) a user can vote only once (membership check), and (b) an owner cannot vote on
  their own post. The count is simply the array length. Liking a post also removes any previous
  dislike by the same user (and vice-versa), so a user always holds exactly one stance.
- **`status` and `interest` are virtual (computed) fields**, not stored. Storing "Live/Expired"
  would require a background job to flip it; computing it on read from `expiresAt` is always
  correct and needs no scheduler.
- **Comments are embedded, not a third collection.** A comment is only ever read in the context of
  its post, so embedding avoids an extra query (a "join") on every browse — the whole post with its
  comments comes back in one read.

---

## 3. Phase A — Installation and deployment (environment setup)

**Packages installed** (via `npm install`): `express` (web server/routing), `mongoose` (MongoDB
object modelling), `jsonwebtoken` (JWT), `bcryptjs` (password hashing), `joi` (input validation),
`dotenv` (environment variables). Dev tooling: `nodemon`.

**Folder structure** is described in `README.md` §"Folder structure". In short: `models/` for the
schemas, `routes/` for the endpoints, `validations/` for Joi checks, `verifyToken.js` for the auth
middleware, `app.js` as the entry point, and `tests/` + `postman/` for testing.

**Deployment target.** The service runs on port 3000 and is reachable at the VM's external IP,
`http://<VM-IP>:3000`, following the class examples. The full deployment procedure (GitHub → GCP
VM → Docker) is in §7 (Phase E).

**Setup summary for the report.** On the VM: update packages, install Docker, clone the GitHub
repo, build the Docker image, and run the container with the environment variables (database
connection string and token secret) supplied at run time. A firewall rule opens TCP 3000.

---

## 4. Phase B — Authentication and verification

Authentication uses the OAuth2-style bearer-token pattern with JWT, exactly as taught in Class-4.

- **Registration** (`POST /api/user/register`): input is validated with Joi (username ≥ 3 chars,
  a valid email, password ≥ 6 chars). Duplicate emails are rejected. The password is hashed with
  bcrypt (a salt is generated, then the password is hashed) and only the hash is stored — the plain
  password is never persisted.
- **Login** (`POST /api/user/login`): the email must exist and the password must match the stored
  hash (bcrypt compare). On success, the server signs a JWT containing the user's id and name and
  returns it. That token is the user's OAuth2 access token for all further calls.
- **Protecting every action**: `verifyToken.js` is Express middleware placed in front of every
  Quibble route. It reads the JWT from the `auth-token` header, verifies the signature with the
  secret, and attaches the decoded user to the request. **Any request without a valid token is
  rejected with HTTP 401** — so unauthorised users cannot touch the database (test case TC3 proves
  this).
- **Input verification**: beyond auth, every write is validated with Joi — post creation checks the
  title, body, that every topic is one of the four allowed values, and that the expiry is a
  positive number; comments check that the text is non-empty. Invalid input returns HTTP 400 with a
  clear message.

---

## 5. Phase C — Quibble RESTful API

All six Actions from the brief are implemented. Every endpoint below requires a valid JWT in the
`auth-token` header (except register and login).

### 5.1 Endpoint list with examples

**Register** — `POST /api/user/register`
```json
Request body:
{ "username": "Mary", "email": "mary@q.com", "password": "pass123" }

Response 201:
{ "_id": "66a1...", "username": "Mary", "email": "mary@q.com" }
```

**Login** — `POST /api/user/login`
```json
Request body:
{ "email": "mary@q.com", "password": "pass123" }

Response 200:
{ "auth-token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..." }
```

**Action 2 — Create a post** — `POST /api/posts`
```json
Headers: auth-token: <JWT>
Request body:
{
  "title": "Quantum leaps",
  "body": "New quantum results are wild.",
  "topics": ["Tech"],
  "expiresInMinutes": 5
}

Response 201:  (note computed status = "Live")
{
  "_id": "66a2...", "title": "Quantum leaps", "body": "New quantum results are wild.",
  "topics": ["Tech"], "ownerName": "Mary", "createdAt": "...", "expiresAt": "...",
  "likes": [], "dislikes": [], "comments": [], "status": "Live", "interest": 0
}
```

**Action 3 — Browse posts by topic** — `GET /api/posts/topic/Tech`
Returns an array of all posts tagged `Tech`, oldest first, each with its like/dislike counts,
comments, and computed status.

**Action 4 — Like / Dislike / Comment**
- `POST /api/posts/:id/like` → `{ "message": "Liked", "likes": 2, "dislikes": 1, "timeLeftMs": 298000 }`
- `POST /api/posts/:id/dislike` → same shape with updated counts
- `POST /api/posts/:id/comment` with body `{ "text": "Great point!" }` → returns the updated
  comment list. Each comment stores who wrote it and the time the post had left when it was made.

**Action 5 — Most active live post per topic** — `GET /api/posts/topic/Tech/active`
Returns the single live post in that topic with the highest `interest` (likes + dislikes).

**Action 6 — History of expired posts** — `GET /api/posts/topic/Tech?status=Expired`
Returns only the expired posts in that topic (empty array if none).

### 5.2 Business rules enforced

- A post accepts likes/dislikes/comments only while **Live**; after `expiresAt` any interaction
  returns **403**.
- A user may like or dislike a post **once**; a repeat returns **400**. Switching stance is allowed
  (a like removes a prior dislike).
- A **post owner cannot like or dislike their own post** (returns 403). Commenting on your own post
  is allowed.
- Topics are constrained to the four allowed categories; anything else returns 400.

---

## 6. Phase D — Testing

Testing is done two ways, both included in the submission.

1. **Postman collection** (`postman/Quibble.postman_collection.json`) — importable, with every
   endpoint. The Login request auto-saves the JWT into a collection variable so all subsequent
   protected calls send it automatically. Set `baseUrl` to `http://localhost:3000` or the VM IP.

2. **A Node.js testing application** (`tests/testRunnerOffline.js`, run with `npm test`) — this is
   the automated test app the brief encourages. It boots the real Express routes and drives all 20
   test cases with the four users over real HTTP calls, printing PASS/FAIL for each.

### 6.1 The 20 test cases and results

The four users are Olga, Nick, Mary, Nestor. Every test case passed.

| TC   | Scenario                                                                 | Expected                              | Result |
|------|--------------------------------------------------------------------------|---------------------------------------|--------|
| TC1  | All four register                                                        | Four accounts created (201)           | PASS   |
| TC2  | All four log in (OAuth2 tokens)                                          | Four JWTs issued                      | PASS   |
| TC3  | Olga calls the API **without** a token                                  | Unauthorised (401)                    | PASS   |
| TC4  | Olga posts in Tech with an expiry                                       | Post created, status Live             | PASS   |
| TC5  | Nick posts in Tech                                                       | Post created                          | PASS   |
| TC6  | Mary posts in Tech                                                       | Post created                          | PASS   |
| TC7  | Nick & Olga browse Tech                                                  | 3 posts, all zero engagement          | PASS   |
| TC8  | Nick & Olga like Mary's post                                            | Mary has 2 likes                      | PASS   |
| TC9  | Nestor likes Nick's, dislikes Mary's                                    | Nick 1 like; Mary 2 likes / 1 dislike | PASS   |
| TC10 | Nick browses Tech                                                        | Counts visible; no comments           | PASS   |
| TC11 | Mary likes **her own** post                                             | Rejected (403)                        | PASS   |
| TC12 | Nick & Olga comment round-robin, 2 each, on Mary's post                 | 4 comments                            | PASS   |
| TC13 | Nick browses Tech                                                        | Counts **and** comments visible       | PASS   |
| TC14 | Nestor posts in Health                                                   | Post created                          | PASS   |
| TC15 | Mary browses Health                                                      | Only Nestor's post visible            | PASS   |
| TC16 | Mary comments on Nestor's Health post                                   | Comment added                         | PASS   |
| TC17 | Mary dislikes Nestor's Health post **after it expires**                 | Rejected (403)                        | PASS   |
| TC18 | Nestor browses Health                                                    | 1 post (his), 1 comment (Mary's)      | PASS   |
| TC19 | Nick browses **expired** Sport posts                                    | Empty                                 | PASS   |
| TC20 | Nestor queries most active live Tech post                               | Mary's post (interest = 3)            | PASS   |

**Automated run summary:** `24 passed, 0 failed, 24 total` (some test cases assert more than one
condition, e.g. TC9 checks both counts). The full console output is saved in
`tests/test-output.txt`.

### 6.2 Corner cases considered ("what could go wrong")

- Missing or malformed JWT → 401 (not a crash).
- Invalid topic in the URL → 400 with the list of valid topics.
- Registering an email that already exists → 400.
- Voting twice, or an owner voting on their own post, or any interaction on an expired post → the
  correct 400/403 with a clear message.
- Browsing a topic with no matching posts → an empty array with 200 (an empty result is not an
  error).

---

## 7. Phase E — Deployment to a Google Cloud VM with Docker

The application is containerised (`Dockerfile`, mirroring the Class-6 `mini-hi` pattern: Alpine
base, install Node/npm, copy the app, expose port 3000, start with `node app.js`).

**Deployment procedure (as demonstrated in class):**

1. Push the project to a GitHub repository.
2. Create a GCP VM (Ubuntu) and add a firewall rule allowing inbound TCP on port 3000.
3. On the VM, update the system and install Docker.
4. Clone the GitHub repository onto the VM.
5. Build the image from the Dockerfile, tagging it (e.g. `quibble:1`).
6. Run the container, mapping port 3000 to the host and passing the environment variables — the
   MongoDB connection string (a MongoDB Atlas cluster works well so the database survives VM
   restarts) and the token secret.
7. Verify from a browser or Postman at `http://<VM-external-IP>:3000`.

As an alternative to building on the VM, the image can be pushed to Docker Hub from a laptop and
then pulled and run on the VM — also shown in Class-6.

(Per the brief, the report describes the setup rather than listing Linux commands; the exact
command sequence is kept in the repository's development notes.)

---

## 8. Phase G — Code quality

- **REST correctness:** resources are nouns (`/api/posts`), actions use the right verbs (POST to
  create/interact, GET to read), and responses use meaningful status codes (201 created, 200 OK,
  400 bad input, 401 unauthorised, 403 forbidden, 404 not found).
- **Readability:** small single-purpose files, consistent indentation, and comments explaining the
  *why* (e.g. why likes are arrays). One reusable auth middleware instead of repeated checks.
- **Efficiency:** computed virtuals avoid background jobs; embedded comments avoid extra queries;
  membership checks on small arrays keep interaction endpoints cheap.
- **Security:** passwords are hashed, the token secret and DB string live in environment variables
  (never in code), and the owner id for a post is taken from the verified token, not from the
  request body, so a user cannot forge posts as someone else.

---

## 9. Phase H — Beyond the requirements

Implemented extras: switching a vote (a like clears a prior dislike), storing the "time left" on
each interaction, a computed `interest` score powering the most-active query, and an automated
Node.js test application that runs all 20 test cases end-to-end. Natural next steps: a CI/CD
pipeline (e.g. GitHub Actions building and pushing the image), Terraform to provision the VM, and a
small front-end.

---

## 10. References

- Warestack, *Cloud Computing labs (Class-2 to Class-6)*. Available at:
  https://github.com/warestack/cc (Accessed 2025).
- Express.js documentation. Available at: https://expressjs.com (Accessed 2025).
- Mongoose documentation. Available at: https://mongoosejs.com (Accessed 2025).
- Auth0, *JSON Web Tokens*. Available at: https://jwt.io (Accessed 2025).
- MongoDB Inc., *MongoDB Manual*. Available at: https://www.mongodb.com/docs (Accessed 2025).

The register/login/JWT/validation structure is adapted from the Class-4 `mini-film-auth` lab
sample; the post CRUD structure is adapted from the Class-3 `mini-post-app` lab sample; the
Dockerfile is adapted from the Class-6 `mini-hi` lab sample.
