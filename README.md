# Couch Chaos

A party game app for Android TV that kids and grown-ups play together. The TV shows the game; everyone
plays on their own phone, iPad or tablet by scanning a QR code. Nothing to install on the phones.

**The game: Telephone Doodle**

- **Telephone Doodle**: everybody secretly gets a silly prompt and draws it. Then each player sees only the
  drawing of the person before them and guesses what it is. The TV reveals the drawing, the guess, and the
  secret idea, one by one, and everyone votes for the funniest. No scores. Who guesses whose drawing is
  shuffled every game (never your own, and never the same person two games running when there is a choice),
  and each player can **Skip** their idea once if it is too hard. There are over 2,300 family-friendly
  ideas, dealt from a shuffled deck the TV remembers, so nothing repeats until every one has been used.

**Music.** The TV plays original background music, a different tune for each part of the game (a bouncy menu,
a ticking tune while drawing, a sneaky one for guessing and the reveal, a tense one for voting, and a party tune with a fanfare for the winner). The last 10 seconds of a round speed the
music up. Press UP on the menu to reach the **Music** button: OK cycles Off, Quiet, Medium, Loud, and the
choice is remembered. It is all made live by the TV (no audio files, nothing copyrighted); phones stay silent.

2 to 8 players. Younger children can team up with a grown-up on one phone, or pick the "little one" level,
which has picture guesses and a read-aloud button.

## Installing on the TV

The very first time (and only then), install by hand:

1. Push to `main`. GitHub Actions builds the APK and, once the signing key is set up (below), publishes it as
   a release (Actions tab, then Releases).
2. On the TV, open **Downloader** and enter
   `https://github.com/<your-user>/<this-repo>/releases/latest/download/CouchChaos.apk`
3. Install, open **Couch Chaos**. A QR code and a web address appear on the TV menu. Phones scan the QR code
   (or type the address) and tap **Join**.

The TV and the phones must be on the same Wi-Fi/network.

### Updating from inside the app

After that, the app updates itself. When a newer release exists, the menu shows **Update available** in
green (the version label at the top right). Press UP on the remote, then OK, then **Update now**. The app
downloads it, hands it to Android's installer (choose **Install**), and opens again. Phones rejoin by
themselves. The first time, Android asks you to allow installs from Couch Chaos; switch that on, press BACK,
then choose Install. The version label is also a **Check for updates** button.

### The signing key (one time)

Android only installs an update over an app that was signed with the same key, so every build has to use one
permanent key. Builds without it are never published as releases, so the app can never offer an update that
would fail.

1. Run `tools/make-keystore.sh` once (needs Java's `keytool`). It makes `couchchaos.keystore` and two small
   text files. Keep all three safe and never commit them (they are git-ignored). If the key is ever lost,
   everybody has to uninstall and reinstall the app once.
2. On GitHub, open the repository, Settings, Secrets and variables, Actions, and add two repository secrets:
   `COUCHCHAOS_KEYSTORE_B64` (the contents of `COUCHCHAOS_KEYSTORE_B64.txt`) and
   `COUCHCHAOS_KEYSTORE_PASSWORD` (the contents of `COUCHCHAOS_KEYSTORE_PASSWORD.txt`).
   With the GitHub CLI logged in, `tools/make-keystore.sh --set` does this for you.
3. Push to `main` (or run the workflow by hand). The build is signed and published as the next release.

Release numbers come from the workflow run: release `v1.0.N` has Android version code `N`, which is how the
app knows a newer one exists.

## Online play (a TV and phones in different houses)

On the TV menu, press UP then LEFT to reach **🌐 Play online** and press OK. The TV opens a room with a 5 letter
code and shows it next to the usual QR code. Phones anywhere open the relay address, type the code (or scan the
second QR code) and join like any other phone. Phones on the home Wi-Fi keep working exactly as before, and both
kinds can play in the same game.

How: the TV keeps running the game. It also opens one outgoing connection to a small **relay** on Cloudflare, and
phones that are not on the home Wi-Fi connect to that relay instead of to the TV. The relay only passes messages
along (`relay/src/hub.mjs`, the same message format as `GameServer.java`). It has no accounts and stores nothing,
and a room disappears when everybody leaves. Room codes are random, and only the TV that opened a room (it holds a
secret key) can host it.

**A friend's TV can join too.** On the friend's TV press UP, then LEFT twice to reach **🤝 Join a game**, press OK and
type your 5 letter code with the remote. Their TV then shows the same screen as yours (the lobby, the drawings, the
votes) and **their remote works as well**: OK, arrows and BACK do the same as yours, so either of you can start a game,
step through the reveal, press Play again or stop. Their own phones join with the same code. Only your TV runs the
game, so if it is switched off the game ends. How: your TV sends a picture of its screen to the relay (the page's
HTML, plus the strokes of the drawing being shown) and the other TV sends its key presses back. The buttons along
the top of your menu stay yours, and the friend's BACK at the menu leaves the game.

### Setting the relay up (one time)

1. Make a free account at dash.cloudflare.com and, under **Workers & Pages**, choose a **workers.dev subdomain**.
2. Create an **API token** from the **Edit Cloudflare Workers** template and copy your **Account ID**.
3. In this repo on GitHub (Settings, Secrets and variables, Actions) add two secrets, named exactly
   `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
4. Push to `main`. `.github/workflows/relay.yml` tests the relay, deploys it as `couch-chaos-relay` and checks the live
   copy. Its address is `https://couch-chaos-relay.<your-subdomain>.workers.dev`.
5. Put that address (without `https://`) in `app/src/main/assets/web/relay-config.js` and release the app. The
   **Play online** button only appears once an address is set.

The free Cloudflare plan is plenty for family games. To run the relay by hand: `cd relay && ../relay/build-public.sh && npx wrangler deploy`.

## How it works

```
 Android TV                                           Phones / iPads / tablets
 ┌───────────────────────────────┐                    ┌──────────────────────┐
 │ MainActivity (WebView)        │                    │ browser: play.html   │
 │   shows http://127.0.0.1/tv   │                    │  join, draw, guess,  │
 │ GameServer (pure Java)        │◄── WebSocket ─────►│  vote, act           │
 │   serves the pages            │                    └──────────────────────┘
 │   relays messages             │
 └───────────────────────────────┘
```

- `app/src/main/java/.../GameServer.java` is a small HTTP + WebSocket server with no dependencies. It serves
  the pages and relays messages between the TV page (the "host") and the phones. It never looks inside the
  game messages. Only a connection from the TV itself (loopback) can become the host.
- `app/src/main/assets/web/tv.js` is the whole game engine: menu, settings, Telephone Doodle.
  Phones (`play.js`) are thin controllers that draw whatever view the host sends them, so the game rules
  live in one place.
- `music.js` is a small synthesiser plus the six tunes (chords, melody, bass and drum patterns written as
  plain data at the top of the file). To change a tune, edit its entry; `node tests/music.test.js` checks it
  still follows the rules (notes in key, sensible range, 16 steps a bar).
- `prompts.js` holds the Telephone Doodle ideas. It is **generated** by `tools/make-prompts.py` from the text
  files in `tools/prompts/` (hand-written scenes, plus silly combinations of characters, activities and
  places). Edit those and run `python3 tools/make-prompts.py`; it removes duplicates, rejects unfriendly words
  and emoji that older TVs cannot draw. `deck.js` deals them without repeats and stores only a seed and a
  position.
- `MainActivity.java` starts the server, shows the TV page in a WebView, keeps the screen on, and passes the
  remote's BACK button to the game first (`window.cc.onBack()`).
- `Updater.java` (with `UpdateCheck.java` and `MiniJson.java`) checks the GitHub releases for a newer build,
  downloads `CouchChaos.apk` and hands it to Android's installer. The TV page shows it through a small
  `window.CCApp` bridge; in a plain browser there is no bridge and no update wording.
- If the TV page restarts, phones reconnect by themselves. If a phone refreshes, it rejoins as the same player
  and picks up the current step.

- The look is "doodle and stickers": cream paper cards with marker outlines and tape, floating doodles
  behind everything (the `#bg` layer, only CSS transforms so cheap TVs cope), a draining ring for the timer,
  and screens that pop in. It is all in the "DOODLE THEME" section at the end of `tv.css` and `play.css`
  (the shape pictures are inline SVGs). The two fonts live in `fonts/`: Archivo Black for titles and Comic
  Relief for everything else, both trimmed to Latin letters, both under the SIL Open Font License (the
  licences sit next to them). Anything outside those letters falls back to the system font.

Adding a game means adding a scene to `tv.js`, a view to `play.js`, and an entry to the menu.

## Working on it without a TV

You only need Java and Node 22 or newer (the tests use its built-in WebSocket).

```
javac -d /tmp/ccdev app/src/main/java/com/couchchaos/tv/GameServer.java dev/DevMain.java
java -cp /tmp/ccdev DevMain app/src/main/assets/web 8080
```

Open `http://localhost:8080/tv` for the TV screen and `http://localhost:8080/` in other tabs or on a phone
for players. Add `?ts=0.3` to the TV address to make all timers about three times faster.

Tests (server running as above):

```
node tests/hub.test.js 8080     # the message hub: joins, reconnects, big messages, host up/down
node tests/e2e.js all           # full games in a real browser: both games, timeouts
node tests/e2e2.js all          # 7 players, late joiner, 9th player turned away, refresh, TV restart,
                                # BACK button, drawing with a finger
node tests/e2e3.js              # the update screens, against a stand-in for the app's update bridge
node tests/e2e4.js              # Telephone Doodle: guesser mixing, Skip button, no repeated prompts
node tests/deck.test.js         # the prompt list (family friendly, no duplicates) and the deck (no repeats)
node tests/music.test.js        # the tunes: notes in key, range, bar lengths (no audio needed)
node tests/music.render.js      # plays every tune offline in Chrome: level, clipping, gaps; writes WAVs to /tmp/music
node tests/e2e5.js              # the music on the TV: button, saved setting, right tune on every screen
node tests/e2e7.js              # the Play again screen shows who is here; the same person never shows up twice
node tests/shots.js 4 new        # not a test: pictures of every screen of a whole game, TV and phone, in /tmp/shots
node tests/shots-menu.js seats     # not a test: pictures of the TV menu with 0, 1, 3 and 8 players (the seat board)
node tests/phonefit.js            # real finger taps on small phone sizes (SE, small Android, sideways, tablet): every button reachable and not covered
node tests/phonedrop.js           # a phone's connection dies while pressing Done or voting: the tap still reaches the TV (re-sent until confirmed)
node tests/e2e8.js              # a second TV joins a room, shows the game and its remote works (starts a relay and a second TV server)
node tests/relay.hub.test.mjs   # the online relay's room logic (no network needed)
node tests/e2e6.js              # online play: TV + relay + phones, a whole game, the relay restarting (starts its own relay)
node tests/relay.live.mjs URL   # checks a deployed relay (the deploy workflow runs this)

javac -d /tmp/ut app/src/main/java/com/couchchaos/tv/MiniJson.java \
  app/src/main/java/com/couchchaos/tv/UpdateCheck.java dev/UpdateTest.java
java -cp /tmp/ut com.couchchaos.tv.UpdateTest   # update checking and downloading, against a fake GitHub
```

The end-to-end tests use Playwright with Chrome (`PORT=8080` by default).

## Building the APK yourself

Needs JDK 17 and the Android SDK (platform 35): `./gradlew assembleRelease`. The APK lands in
`app/build/outputs/apk/release/`.

## If phones can't connect

- Both devices must be on the same network. "Guest" Wi-Fi, and some routers' "AP/client isolation" option, stop
  phones from reaching the TV.
- If the TV is on a VPN, or has several network connections, the address shown might be the wrong one. The
  TV chooses Wi-Fi, then Ethernet.
- The TV needs a reasonably current **Android System WebView** (update it in the Play Store if the screen
  looks broken).
