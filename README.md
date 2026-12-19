# Couch Chaos

A party game app for Android TV that kids and grown-ups play together. The TV shows the game; everyone
plays on their own phone, iPad or tablet by scanning a QR code. Nothing to install on the phones.

**Games**

- **Telephone Doodle**: a silly prompt gets drawn, passed on, guessed, drawn again and guessed again. The TV
  then replays each chain and everyone votes for their favourite. No scores.
- **Act It Out**: the actor's phone shows a secret word, everybody else shouts guesses. Words match each
  player's level (little ones, big kids, grown-ups). No points.

2 to 8 players. Younger children can team up with a grown-up on one phone, or pick the "little one" level,
which has picture guesses and a read-aloud button.

## Installing on the TV

1. Push to `main`. GitHub Actions builds the APK and publishes it as a release (Actions tab, then Releases).
2. On the TV, open **Downloader** and enter
   `https://github.com/<your-user>/<this-repo>/releases/latest/download/CouchChaos.apk`
3. Install, open **Couch Chaos**. A QR code and a web address appear on the TV menu. Phones scan the QR code
   (or type the address) and tap **Join**.

The TV and the phones must be on the same Wi-Fi/network.

### Updating without uninstalling

Android only installs an update over an app if both are signed with the same key. Without a key of your own
the build uses a temporary debug key that changes between builds, so you would have to uninstall first.
To fix that once and for all:

```
tools/make-keystore.sh --set     # needs the GitHub CLI (gh) logged in; or run it without --set
```

It creates `couchchaos-release.jks` (keep that file safe, never commit it) and stores the four signing
secrets in the repository. Every later build is then signed with the same key.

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
- `app/src/main/assets/web/tv.js` is the whole game engine: menu, settings, Telephone Doodle, Act It Out.
  Phones (`play.js`) are thin controllers that draw whatever view the host sends them, so the game rules
  live in one place.
- `MainActivity.java` starts the server, shows the TV page in a WebView, keeps the screen on, and passes the
  remote's BACK button to the game first (`window.cc.onBack()`).
- If the TV page restarts, phones reconnect by themselves. If a phone refreshes, it rejoins as the same player
  and picks up the current step.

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
