const express = require("express");
const { open } = require("sqlite");
const sqlite3 = require("sqlite3");
const path = require("path");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");

const app = express();
app.use(express.json());

const dbPath = path.join(__dirname, "twitterClone.db");
let db = null;
const JWT_SECRET = "MY_SECRET_KEY";

/* -------------------- DB INIT -------------------- */
const initializeDbAndServer = async () => {
  try {
    db = await open({
      filename: dbPath,
      driver: sqlite3.Database,
    });

    const PORT = process.env.PORT || 3000

app.listen(PORT, () => {
  console.log(`Server Running on port ${PORT}`)
})

  } catch (error) {
    console.log(`DB Error: ${error.message}`);
    process.exit(1);
  }
};

initializeDbAndServer();

/* -------------------- AUTH MIDDLEWARE -------------------- */
const authenticateToken = (request, response, next) => {
  const authHeader = request.headers["authorization"];

  if (!authHeader) {
    response.status(401).send("Invalid JWT Token");
    return;
  }

  const jwtToken = authHeader.split(" ")[1];

  jwt.verify(jwtToken, JWT_SECRET, (error, payload) => {
    if (error) {
      response.status(401).send("Invalid JWT Token");
    } else {
      request.username = payload.username;
      next();
    }
  });
};

/* -------------------- REGISTER -------------------- */
app.post("/register/", async (request, response) => {
  const { username, password, name, gender } = request.body;

  if (password.length < 6) {
    response.status(400).send("Password is too short");
    return;
  }

  const user = await db.get(
    `SELECT * FROM user WHERE username = ?`,
    [username]
  );

  if (user) {
    response.status(400).send("User already exists");
    return;
  }

  const hashedPassword = await bcrypt.hash(password, 10);

  await db.run(
    `INSERT INTO user (username, password, name, gender)
     VALUES (?, ?, ?, ?)`,
    [username, hashedPassword, name, gender]
  );

  response.send("User created successfully");
});

/* -------------------- LOGIN -------------------- */
app.post("/login/", async (request, response) => {
  const { username, password } = request.body;

  const user = await db.get(
    `SELECT * FROM user WHERE username = ?`,
    [username]
  );

  if (!user) {
    response.status(400).send("Invalid user");
    return;
  }

  const isValidPassword = await bcrypt.compare(password, user.password);

  if (!isValidPassword) {
    response.status(400).send("Invalid password");
    return;
  }

  const payload = { username };
  const jwtToken = jwt.sign(payload, JWT_SECRET);

  response.send({ jwtToken });
});

/* -------------------- FOLLOW CHECK -------------------- */
const isUserFollowing = async (request, response, next) => {
  const { tweetId } = request.params;
  const { username } = request;

  const user = await db.get(
    `SELECT user_id FROM user WHERE username = ?`,
    [username]
  );

  const tweet = await db.get(
    `SELECT user_id FROM tweet WHERE tweet_id = ?`,
    [tweetId]
  );

  if (!tweet) {
    response.status(401).send("Invalid Request");
    return;
  }

  const followingUsers = await db.all(
    `SELECT following_user_id
     FROM follower
     WHERE follower_user_id = ?`,
    [user.user_id]
  );

  const isAllowed = followingUsers.some(
    each => each.following_user_id === tweet.user_id
  );

  if (!isAllowed) {
    response.status(401).send("Invalid Request");
    return;
  }

  next();
};

/* -------------------- FEED -------------------- */
app.get("/user/tweets/feed/", authenticateToken, async (request, response) => {
  const { username } = request;

  const user = await db.get(
    `SELECT user_id FROM user WHERE username = ?`,
    [username]
  );

  const tweets = await db.all(`
    SELECT user.username, tweet.tweet, tweet.date_time AS dateTime
    FROM follower
    INNER JOIN tweet ON follower.following_user_id = tweet.user_id
    INNER JOIN user ON tweet.user_id = user.user_id
    WHERE follower.follower_user_id = ${user.user_id}
    ORDER BY dateTime DESC
    LIMIT 4;
  `);

  response.send(tweets);
});

/* -------------------- FOLLOWING -------------------- */
app.get("/user/following/", authenticateToken, async (request, response) => {
  const { username } = request;

  const user = await db.get(
    `SELECT user_id FROM user WHERE username = ?`,
    [username]
  );

  const data = await db.all(`
    SELECT user.name
    FROM follower
    INNER JOIN user ON follower.following_user_id = user.user_id
    WHERE follower.follower_user_id = ${user.user_id};
  `);

  response.send(data);
});

/* -------------------- FOLLOWERS -------------------- */
app.get("/user/followers/", authenticateToken, async (request, response) => {
  const { username } = request;

  const user = await db.get(
    `SELECT user_id FROM user WHERE username = ?`,
    [username]
  );

  const data = await db.all(`
    SELECT user.name
    FROM follower
    INNER JOIN user ON follower.follower_user_id = user.user_id
    WHERE follower.following_user_id = ${user.user_id};
  `);

  response.send(data);
});

/* -------------------- USER TWEETS -------------------- */
app.get("/user/tweets/", authenticateToken, async (request, response) => {
  const { username } = request;

  const user = await db.get(
    `SELECT user_id FROM user WHERE username = ?`,
    [username]
  );

  const tweets = await db.all(
    `SELECT tweet_id, tweet, date_time AS dateTime
     FROM tweet WHERE user_id = ?`,
    [user.user_id]
  );

  const result = [];

  for (let tweet of tweets) {
    const likes = await db.get(
      `SELECT COUNT(*) AS likes FROM like WHERE tweet_id = ?`,
      [tweet.tweet_id]
    );

    const replies = await db.get(
      `SELECT COUNT(*) AS replies FROM reply WHERE tweet_id = ?`,
      [tweet.tweet_id]
    );

    result.push({
      tweet: tweet.tweet,
      likes: likes.likes,
      replies: replies.replies,
      dateTime: tweet.dateTime,
    });
  }

  response.send(result);
});

/* -------------------- TWEET DETAILS -------------------- */
app.get(
  "/tweets/:tweetId/",
  authenticateToken,
  isUserFollowing,
  async (request, response) => {
    const { tweetId } = request.params;

    const tweet = await db.get(
      `SELECT tweet, date_time AS dateTime FROM tweet WHERE tweet_id = ?`,
      [tweetId]
    );

    const likes = await db.get(
      `SELECT COUNT(*) AS likes FROM like WHERE tweet_id = ?`,
      [tweetId]
    );

    const replies = await db.get(
      `SELECT COUNT(*) AS replies FROM reply WHERE tweet_id = ?`,
      [tweetId]
    );

    response.send({
      tweet: tweet.tweet,
      likes: likes.likes,
      replies: replies.replies,
      dateTime: tweet.dateTime,
    });
  }
);

/* -------------------- LIKES -------------------- */
app.get(
  "/tweets/:tweetId/likes/",
  authenticateToken,
  isUserFollowing,
  async (request, response) => {
    const { tweetId } = request.params;

    const users = await db.all(
      `SELECT user.username
       FROM like
       INNER JOIN user ON like.user_id = user.user_id
       WHERE tweet_id = ?`,
      [tweetId]
    );

    response.send({ likes: users.map(each => each.username) });
  }
);

/* -------------------- REPLIES -------------------- */
app.get(
  "/tweets/:tweetId/replies/",
  authenticateToken,
  isUserFollowing,
  async (request, response) => {
    const { tweetId } = request.params;

    const replies = await db.all(
      `SELECT user.name, reply.reply
       FROM reply
       INNER JOIN user ON reply.user_id = user.user_id
       WHERE tweet_id = ?`,
      [tweetId]
    );

    response.send({ replies });
  }
);

/* -------------------- POST TWEET -------------------- */
app.post("/user/tweets/", authenticateToken, async (request, response) => {
  const { tweet } = request.body;
  const { username } = request;

  const user = await db.get(
    `SELECT user_id FROM user WHERE username = ?`,
    [username]
  );

  await db.run(
    `INSERT INTO tweet (tweet, user_id) VALUES (?, ?)`,
    [tweet, user.user_id]
  );

  response.send("Created a Tweet");
});

/* -------------------- DELETE TWEET -------------------- */
app.delete(
  "/tweets/:tweetId/",
  authenticateToken,
  async (request, response) => {
    const { tweetId } = request.params;
    const { username } = request;

    const user = await db.get(
      `SELECT user_id FROM user WHERE username = ?`,
      [username]
    );

    const tweet = await db.get(
      `SELECT * FROM tweet WHERE tweet_id = ? AND user_id = ?`,
      [tweetId, user.user_id]
    );

    if (!tweet) {
      response.status(401).send("Invalid Request");
      return;
    }

    await db.run(`DELETE FROM tweet WHERE tweet_id = ?`, [tweetId]);
    response.send("Tweet Removed");
  }
);

module.exports = app;
