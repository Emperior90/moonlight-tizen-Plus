# Slipstream

A game stream client written from scratch for one setup: a Samsung S90C (2023, Tizen 9) and a PC with
[Sunshine](https://github.com/LizardByte/Sunshine). It is a normal web app for the TV, installs next to Moonlight Plus (the app
in the rest of this repository) and shares nothing with it on the TV. Its texts are German, and so is the guide for the owner of
the TV: [ANLEITUNG.md](ANLEITUNG.md).

Goals, in this order: little load on the PC, the best picture, low delay. And little work for the TV, because the TV has only a
slow processor for all of it.

| | |
|---|---|
| Picture | AV1 or HEVC with 10 bit and HDR10, H.264 with 8 bit; 480p to 4K, 30/60/90/120 pictures per second, 5 to 200 Mbit/s; limited or full range |
| Sound | stereo, 5.1, 7.1, and 5.1 with the channels behind hidden in stereo; test of the loudspeakers |
| Input | controllers at the TV with rumble, other meanings for their buttons, sticks set to what they really reach; mouse, keyboard, text, controller as a mouse |
| PC | search in the home network, by address or by name, pairing with a PIN, start, resume, quit, wake, switch off; a game that somebody only leaves is minimized |
| Games | with pictures, favourites, hidden ones, three orders |

**Nothing here was tested on a TV yet.** Everything ran in a browser of the same age as the one of the TV, against the real
Sunshine and against a stand-in PC, with the TV's functions played by stand-ins. That is why every use of a function of the TV has
a second way or a plain message, and why the app writes down what happens (Settings → Diagnose).

## The parts

```
web/       the app: the page, five workers, the built modules (*.wasm)
core/      what has to be fast or needs a library, in C: one file per module, no Emscripten, no C library
lib/       Mbed TLS (only the files that the modules use, unchanged)
test/      tests without a TV
config.xml what the TV has to know        build.sh  C -> web/*.wasm        pack.sh  everything -> one .wgt
icon.png   drawn from icon.svg
```

| Thread | Script | Module | Task |
|---|---|---|---|
| page | `app.js` `play.js` `pads.js` `stream.js` … | – | menus, the video element and its player, controllers, watching over the stream |
| picture | `video.js` | `video.wasm` | packets → repair → even pace → player |
| sound | `audio.js` | `audio.wasm` | packets → repair → Opus → even lead → player |
| connection | `control.js` | `control.wasm` | arranges the stream (RTSP), then carries input and messages (ENet, encrypted) |
| PC | `host.js` | `host.wasm` | HTTP and HTTPS with the PC, pairing, waking. Sleeps while there is nothing to ask |
| tests of the TV | `speakers.js` | – | noise for the test of the loudspeakers, black pictures for „Fernseher prüfen“ |

`video-plain.wasm` is the picture module without vector instructions, for a TV that has none.

The three threads of a stream block while they work or wait, so a message would reach them late. What they need meanwhile lies in shared
memory: `link.js` describes the one between page, picture and connection; each module's own memory is shared as well, and the page
reads the figures there once per second and writes commands (`command` in `core/video.c` and `core/audio.c`).

Many times a second each of them goes back to its event loop for a moment (`breathe()` in `tv.js`). Only there the browser clears away
what the hand-overs to the player leave behind. Without that five hours of play cost about 350 MB, and clearing them away stopped the
picture for up to 0.7 s (Chrome 120 on a PC). The first time can take longer (40 ms on the test stand), so it comes before the
stream.

A module never lets its memory grow: the TV may keep pointers into it. The page gives it to the module, and the next stream uses that of
the last one again. The browser would take back the old one much later, which is some hundred megabytes after a few interruptions.

### The way of the picture (`core/video.c`, `core/pace.h`)

Every packet is received directly at its final place in the frame, without a copy. Losses are repaired with Reed-Solomon in vector
instructions. A complete frame waits for its moment, and the player gets it straight from the same memory. While a frame comes in, the
thread wakes about once per millisecond instead of once per packet. It hands over what is due once no packet is left. If that doesn't
happen in time, because the TV takes the packets too slowly, a frame that is 2 ms late goes out in the middle of the row, but only
after 4 ms of taking packets: what piled up while the thread stood still has to come first, or the buffer of the TV runs over, and a
fast TV is through with a whole picture before that. For the same reason the thread looks for packets before it sleeps, if a hand-over
took longer than half a millisecond. During a hand-over in the middle nobody takes the packets, so the thread keeps an account of what
that costs. After about five lost frames in a short time it waits for the end of the row again. That has its price as well on
a TV that shows only the newest picture, for it leaves out more of them then. After about ten beyond the usual, or a quarter of an
hour without any, the thread has another try. How fast the packets come in is measured from the moment on at which none was left.
Those before say how fast the TV takes them, and not how fast the network is.

After a loss that can't be repaired, frames that build on the lost one are left out and a new complete picture is asked for at
once. The PC sends that one besides the next frame. If it gets lost as well (its number and its first packet tell), the module asks
again at once, with the other kind of request: that makes the next frame a complete picture, so nothing has to fit into the router
twice. Otherwise it asks again only after a time that fits to how long the PC took for the last one.

The moment of a frame is its place on an even grid, made from the capture times of the PC, plus a wait that covers how late
frames come. The last minute tells how long that has to be, not the last second: while the camera turns, frames are bigger and
need milliseconds longer through the Wi-Fi. A longer wait has to save one jerk per minute for every two milliseconds that it
costs, and is never longer than 25 ms: that hides the usual pauses of a Wi-Fi. Whoever chooses „Schnelle Reaktion“ gets the same
rule with another price: one jerk per minute for every 0.3 ms (`PACE_QUICK`). In made-up evenings that is about 3 ms less, on a
restless Wi-Fi up to 7, for up to two and a half times as many jerks. Until 1.1.4 this setting made the pictures not wait at
all. On a TV that shows only the newest one that jerked four times per second, so a stored „Aus“ now means the quick reaction.
This wish can be changed in the middle of the game. The module looks at it once per second and forgets nothing of what it knows about
the way. A new stream would have to learn that again, and in its first quarter of a minute it jerks far more often (simulated): nobody
could compare anything then.
Pauses that no wait can hide don't count. When a frame comes late, the wait is weighed at once, and only with such a frame it
ever gets longer: at any other moment that would bring a jerk of its own. The clocks of PC and TV drift apart by up to some
milliseconds per minute. After five minutes without a jump of the way the line through all arrivals shows how much, and the grid
runs at the speed of the TV. Three things must not be learned. The clock of the PC can stand anywhere when a stream begins,
because Sunshine counts from the start of the oldest session that it still keeps: so the first 16 frames only tell what is
usual. One that comes late then says nothing about the network. And a capture time that jumps is no other rate of the PC's
screen: Sunshine takes the pictures by a timer of its own and starts it anew after every hole, so from then on all of them are
off by the same time until the next one. The grid stays where it is, and only goes along when that distance creeps on and on,
like with a screen of 59.94 Hz.

The TV counts the pictures that it leaves out. When they show that the hand-over falls on the moment at which the TV changes
its picture, it keeps to the beat of the TV from then on, away from that moment; the page tells the module once per second when
the last refresh was (some milliseconds of error do no harm). If the TV has told nothing yet, or tells nonsense, for twelve
seconds, our own clock counts the beat, at the rate that the page has measured in the menu, until the reports make sense again.
That rate has to fit the stream or be a multiple of it, for looked at once per second, 50 refreshes seem to be 60. With this clock
only the distance has to be right, the place in it is found by trying. If the TV falls silent later on, the beat that it has
told goes on. Nonsense are times that scatter. If they all miss the beat by the same, the TV has only changed its rate, and then
nobody knows better than its reports. The page lays a line through the refreshes of five seconds (`pictureRate()`), which is
right to about 20 millionths. With 60 there would be more than twice as many jerks (simulated). All that costs up to one
refresh more. Pictures that the TV had to leave out because frames came too late and close together don't count for that. Those
left out under the menu, behind another app or right after new figures were written over the picture stay with the page: one
per second is enough to make every place look bad, for the rest of the game. All this rests on the idea that the TV shows the
newest frame at each refresh, which is not proven for a TV. A change of the pacer has to be judged over many evenings, with
clocks that drift in both directions: one evening alone can mislead.

The log of the app has the figures that can prove it, after every game: how many pictures are inside the TV on average, for each
millisecond since the last hand-over (their mean times the length of a frame is the time that a picture needs in there), and in which
eighth between two refreshes the hand-over fell when the TV left pictures out. With the idea above, all of them are in one eighth.
Once in a minute it also has the rate of the TV's refreshes, how far the clock of its player is behind, how many pictures it reported
since then of those that it was given, how long the picture thread works on a packet, and how many rows of 16 packets it took slowly.
„Fernseher prüfen“ needs no PC for a first answer: it plays 60 black pictures one after the other, then eight times three and eight
times eight at once. For each part it says how many of them the TV counted, left out and reported to the page (`presentedFrames`), and
in how many calls. So one photo tells whether its player works at all, and how many pictures it lets wait for their turn. The browser
calls at most once per refresh: with the 24 that come in threes, one that shows only the newest calls 8 to 14 times, one that lets one
wait about 16 times, one that lets two wait 24 times. If the eights say something else, the decoder is slow, and neither counts. The
number of reported pictures alone proves nothing: Chrome on a PC also reports those that nobody could see. If it is missing, stands or
goes back, a „?“ is there, and only the calls count. Green means that at least half of the 60 were shown or had a call of their own. The
film is H.264 in 720p: it proves nothing about AV1 in 4K with HDR.

Not every jerk comes from the stream. The capture times also tell how many pictures the game made per second, and how often the PC had
no new one when its screen changed (`hops`: a game without V-Sync has a clock of its own). The words after a game name the cause, and the
menu over the game tells for half a minute where the last jerk came from. If the game misses its rate for a tenth of the time, the card is
more often at its limit than beside the screen, and the figures can't tell the two apart: the words name both, less load first.

Sunshine doesn't tell the TV how bright an HDR picture gets, and nobody knows what this TV makes of that. For a comparison in the running
game the module can write such data into the complete pictures itself (`add_light()`; brightest 1,000 or 4,000 nits, black at 0).

### The way of the sound (`core/audio.c`)

The player always has a short lead of sound (25 ms by default) and never runs dry, because without sound it would also hold up the
picture. The clocks of PC and TV differ, so the sound runs 1/640 faster or slower for a moment when the lead has moved. A Wi-Fi
with short pauses gets more lead. It is only cut out at once when the way got shorter, or when it is more than pauses ever ask for
(left from a busy time in the Wi-Fi), not after a second without a pause. What is missing is replaced when only 7 ms of sound are left.
More lead than usual raises this mark, because it is meant for the moments in which this thread or the player is slow. But if the whole
network is late, the extra lead is used up before anything is replaced, and it never makes a gap longer. After a gap the sound goes on
in time with the picture. While no program at the PC plays anything, Sunshine sends one packet every 100 ms: that is silence and no
loss. Since 27 December 2026 it sends one every 5 ms instead, more evenly than any sound comes. The lead is not shortened to fit those,
or the beginning of the next sound would come too late.

### What watches over the stream (`web/stream.js`)

Once per second the page compares the figures of the modules with those of the player, because a TV doesn't always say what became
of a stream. A player that takes pictures and counts none for four seconds is replaced, but only on a TV that has counted them for
six seconds in a row before: one that never counts, or only now and then, would be blamed for nothing. A second in which it counts
all of them as left out is one without a picture as well, but only counts half: a TV may do that when it changes its mode. Under
the menu over the game such a second says nothing at all, and from a TV that has hardly ever counted otherwise it only says that
the pictures go on: that one calls all of them left out, also those that it shows. After a visit to another app the count begins
at 0. A track that closes gets four seconds to open again; if it takes pictures by then, the TV only forgot to say so, but then a
few that nobody counts are enough for a new player. After every refusal the numbers of the tracks are read again, because a track
refuses everything that has an old one. A smaller number than the one in use only counts after two seconds without a picture, or
without sound for that of the sound: a track may show its old one a little longer. The page knows two numbers, that of the event
and that of the track: if one is refused, the other gets its turn. If the TV takes no more sound for five seconds although it had
taken some, a new player gets one try per game, and then words on the screen say what may help. While a stream runs, its format is
only given up after five seconds in which the TV refused every picture: a full or a closed track says nothing about the format,
and pictures that it "ignores" because of the number of the track get a new player with the same format once. Fifteen seconds
without a picture, or in which the TV refuses one for every five that it takes, end every stream. The game never ends with it: the
page starts the next stream by itself, but not more than five times in a row.

### The way of the buttons (`web/input.js`, `web/pads.js`)

The page reads the controllers every 8 ms and sends only what has changed. More often would cost: while a button is held, each look
wakes three more threads of the browser. What somebody changed at a controller lies in
the settings under the name that the browser gives it. `adjusted()` applies it at the last moment, on the way to the game. The menus,
the combinations and the controller as a mouse always see the buttons as they are, so nobody can lock themselves out. The buttons of a
combination that leaves the stream or shows the figures belong to the app from the moment it is complete until they are let go. The game
doesn't hear of them then. Pressed one after the other, it still gets for a moment what came before the last one.

Some TVs also make arrow keys of a controller's D-pad or left stick. They don't count as long as the controller itself says the same
(`isTwin()`).

Sunshine plugs in a controller of its own for every paired app and keeps it until the game ends. Whoever goes on with a running game in
another app has two of them at the PC, and some games hear only the first. No app can unplug the one of another app, so the guide says to
end the game first.

The connection also notes how much of it the PC has confirmed (`THERE` in `link.js`). The command to switch off waits for that at every
step, for up to 20 seconds: otherwise it could get lost with the network, and the PC would stay on all night. Without the confirmation the
app doesn't claim that it worked (`unsure` at the PC, until the next start), doesn't end the game and doesn't send the keys again while the
connection stands. With it, the keys are at the PC. Whether Windows goes off after that, only the PC can tell: it doesn't answer any more.

### A game that rests, and the way off (`web/play.js`)

Most games draw little or nothing while they are minimized. So whoever only leaves the stream gives the PC a rest: the app presses
Win + D there like a person, and once more when the first picture of the return is there. These keys are a switch, and nobody tells
the app how it stands. So it only presses them at the return if the PC has confirmed them at the end (`rests` at the PC has the number
of the game), and it forgets that when the game has ended. It waits for that for one second at most; if the connection breaks in this
second or nothing comes, the game counts as one that is still in front. After ten seconds behind another app the stream ends the same
way. Nothing is pressed if the game is to end, if the PC is to go off, for the entry of the desktop, without a picture or after a
broken connection. If somebody opens a window at the PC meanwhile, the desktop may stay after the return; the menu has the keys for
that. And one switch in the settings turns all of it off, for a game that doesn't like it.

After a game that is really over, the start screen has „PC ausschalten“ chosen, also if somebody ends it there. After a first try of
less than a minute it is the game, and so it is as soon as the PC sleeps or the TV was off for a while. The game may have crashed under
somebody who still hammers on that button: on this screen and in the question behind it OK only counts after half a second of rest,
and a stick that moves meanwhile doesn't shorten that (`calm` in `ui.js`).

### The search for the PC, and its name (`web/pc.js`)

The page asks all addresses of the home network itself. Sunshine doesn't say that a page may read what it answers. If a TV insists on
that, the same question in the mode `no-cors` still tells where something answers, and there the PC worker asks through the sockets.
It gets its own time, because a PC that has just woken is slow at each of them.

The browser asks the router for a name, which only works with a router that knows its devices by name. If it doesn't, the search in
the home network looks for a PC that calls itself so in Sunshine. The PC then says its own IPv4 address, and everything else uses
that one. When the PC doesn't answer there any more, or something else refuses there, the name is asked again, and then the network
is searched: a PC that was off for long is the one that gets a new address. A PC that is only reachable over IPv6 can't be used.

A PC on which Sunshine was set up anew has another number than before, so it is another PC to the app. When it tells its network card
after the pairing, and one that the app knows has the same, its favourites and times of play come along. The old one stays in the
list: there may be two systems on this PC.

### The sockets

The TV offers sockets twice: as functions that a module can call directly, and as objects for scripts. `tv.js` tries both with a
packet to itself and gives the module the one that works. A worker that isn't ready after four seconds hangs in one of these
functions: another one takes its place and tries the other way first (`Helper` in `pc.js`). Connecting has two ways as well: with a
socket that doesn't wait and is asked when it is ready, or with one that waits. Nobody knows whether this TV ever says "ready", and
if it didn't, no PC would ever answer. So each gets half of the time until the first one has worked, or the second one twice, for
once can be chance (`net_tcp()` in `core/net.h`). The names of these functions are the ones that Samsung's open compiler library
uses. Samsung documents only the C++ headers above it, so a firmware could change them.

### The look (`web/style.css`)

A slipstream is what a car leaves behind it, and whoever drives there hardly needs any power. That is what this app does: the PC
does the work, the TV follows. So the start screen is the grid before a race. Everything is a slice, cut at 12 degrees, the angle at
which the letters of the headlines lean.

- Orange means only one thing: here. That is the chosen thing, what OK does with it, and the lights of a start that have come on. (The
  times in the log are orange too, to find the beginning of a line.)
- The chosen game shows nearly its whole cover. All others are strips in the colours of theirs, with their names. The slices lie under
  each other, so a step moves them by one strip only, and hardly anything has to be painted.
- Only place and opacity ever move, for at most a quarter of a second. During a stream nothing moves, except the long lists of the menu
  while somebody goes through them. No blur, no shadows.
- The smallest letters have 24 px on a screen of 1920 x 1080 (the log 18 px), and every text a contrast of at least 5 to 1.
- The colours stand at the top of the file. Saira is for headlines and everything one can press, Titillium Web for the rest. Both
  hold only the letters of western Europe: a game with others in its name gets those from the fonts of the TV.

### Other TVs

The app was made for one TV, but nothing in it is only for that one, and nobody would notice a difference that way. Counted in
instructions of a 32 bit ARM processor, newer vector instructions change nothing for the picture. For the sound they save 5 to 8 %
while it plays, less than a hundredth of one core by estimate, and need more once at the start; every TV from 2023 on could run them.
What differs from TV to TV is found out while the app runs: the formats, the rate at which it changes its picture, the best moment to
hand one over, the sockets that work.

`config.xml` asks for Tizen 6.5, the TVs of 2022. The page passes its tests in browsers of the ages of the TVs since then: Chromium 85
(2022), 94 (2023), 108 (2024) and 120 (Tizen 9). In the older ones a few decorations are missing, and the oldest has no vector
instructions. What nobody here could check: users of other clients report that on TVs of 2025 the line `use.game.mode` in `config.xml`
breaks the lower part of the picture above 1080p, and that one of 2026 shows no picture without it. The app can't switch it while it
runs, so TVs of 2025 would need a file without it.

## Rules that must not be broken

Each of these cost somebody a long search, here or in another client.

1. **The picture knocks first.** Sunshine for Windows can mix up the first packets of picture and sound if they arrive at the same
   moment. The sound thread waits until the first picture packet came (or three seconds).
2. **Every PC has its own certificate of ours**, made when it is paired. Sunshine locks out a certificate that it has seen twice.
3. **An unfinished start blocks the PC for ten seconds.** After an answer to `/launch` or `/resume` without a connection, the next
   start waits (`heldUntil`). That also counts for a start that somebody has left: its worker stays until the answer comes, and
   another one does the rest (`leaveStart()` in `pc.js`). Until then the PC is busy and not asleep.
4. **`ANNOUNCE` is never sent twice.** Everything before it may be repeated.
5. **An interruption never ends the game, and coming back never switches the PC on.** `/cancel` only when somebody wants to quit, and a
   signal to wake up only after a press, but not after one that is to switch the PC off (`reach()` in `play.js`).
6. After every opening of the player, a new session number or a refused picture, **the next picture must be a complete one**.
7. **Nothing lies over the picture** during a stream, or the TV has to mix it in for every frame. Menus are taken out completely, and
   the figures go by themselves after ten seconds.
8. The TV only shows a new picture when the page has nothing else to do: nothing on the page may take longer than about 2 ms
   during a stream.
9. **`Gamepad.timestamp` means nothing on the TV**, and it can list controllers that don't exist. Only one that moved counts.
10. The TV writes `localStorage` whenever it likes and kills an app that is left. So every value has a second copy
    (`Store` in `store.js`). What the last run left is read after `Store.repair()`, and its log isn't written over before.
11. "No sound comes" never ends a stream. "No answer to our packets" does, but not before the PC was asked over HTTPS. A TV that takes
    no more sound gets a new player, but only one.
12. **Every HTTPS request says at once that nothing more follows.** Sunshine answers them one after the other and waits for this
    word without a limit. A TV that puts the app to sleep in the middle would make the PC deaf for every other device. A PC that
    hangs up because of it is asked again without the word (`http()` in `host.js`).
13. **A dead connection has to show by itself.** The PC may take two minutes to answer a start, so no limit can tell that from a
    network that was gone. The systems of TV and PC ask each other every few seconds (`net_tcp()` in `core/net.h`).

## Building and packing

Needs clang and wasm-ld with the WebAssembly target. The modules in `web/` were made with clang 24.0.0git (57e4f60633e8, the one of
Emscripten 7.0.5); the same version makes the same files again.

```
CLANG=/path/to/clang ./build.sh     # C -> web/*.wasm
./pack.sh [folder]                  # -> Slipstream-<version>.wgt
```

ENet and Opus come from this repository (`../moonlight-common-c/enet`, `../opus`), Mbed TLS 3.6.8 (82e69999f911) lies in
`lib/mbedtls`. The version stands in `config.xml` and at the top of `web/app.js`; `pack.sh` compares them.

The `.wgt` isn't signed. The program that installs it on a TV signs it for that TV.

## Tests

Without a TV and without a PC:

```
gcc -O2 -DNATIVE -w -I../moonlight-common-c/reedsolomon -o /tmp/video_test test/video_test.c ../moonlight-common-c/reedsolomon/rs.c -lm
/tmp/video_test 1 600 500 2 100 20       # seed, frames, loss, burst, swapped packets, mode (16 = slow TV, 4 = full player); -1 = single cases
gcc -O2 -DNATIVE -w -I../opus/include -o /tmp/audio_test test/audio_test.c <libopus.a> -lm
/tmp/audio_test 7 1 30                   # world (0 to 27), seed, seconds; -1 = the channels behind, hidden in stereo
gcc -O2 -DNATIVE -w -I../opus/include -o /tmp/silence_test test/silence_test.c -lm
/tmp/silence_test 1
gcc -O2 -o /tmp/pace_test test/pace_test.c -lm && /tmp/pace_test   # how even the motion is
gcc -O2 -DNATIVE -w -o /tmp/evening_test test/evening_test.c -lm && /tmp/evening_test   # the same through the whole picture module
gcc -O2 -DNATIVE -w -ffunction-sections -Wl,--gc-sections -o /tmp/net_test test/net_test.c && /tmp/net_test   # how a connection begins
E=../moonlight-common-c/enet; gcc -O2 -DNATIVE -w -ffunction-sections -Wl,--gc-sections -DMBEDTLS_CONFIG_FILE='"control.h"' -Icore/config \
  -I$E/include -Ilib/mbedtls/include -Ilib/mbedtls/library -o /tmp/control_test test/control_test.c \
  $E/{callbacks,host,list,packet,peer,protocol}.c -lm && /tmp/control_test   # when the page hears that the PC has got a command
node test/input_test.js
export NODE_PATH=../tests/node_modules CHROME=/path/to/chrome   # from Chromium 85 on, best one of the age of the TV's
node test/page/cases.js                  # the page with a made-up TV and PC
node test/page/random/fuzz.js 1 200      # somebody who presses anything at any moment, while anything goes wrong
node test/page/random/later.js 1 100     # what the app says in the minutes after it has switched the PC off
```

`test/stand` runs the real worker scripts and modules on threads of Node with real sockets, against a PC with Sunshine:
`pair.js` pairs and reads the games, `stream.js` plays and shows the figures, `input.js` compares what Sunshine says it got.
`ways.js`, `tcp.js` and `half.js` need no PC, `half.js` only the file that `pair.js` has kept: they show what the app does on a
TV that refuses some of its network functions or never says that a connection is ready, and what it says while Sunshine is
still starting. `workers.js` needs no PC either: it shows what the page tests can't, because they put made-up workers in the
place of the real ones. The first lines say how to start each of them; `tcp.js` needs Python 3 as well.

## Licences and rights

GPL 3.0 like the rest of the repository. The licences of what it uses are in `LICENSES.txt`, which the app carries with it: ENet
(MIT), Opus (BSD), Mbed TLS (Apache 2.0), and the fonts Saira and Titillium Web (SIL Open Font License 1.1). The protocol is the one
of Moonlight and Sunshine, which are projects of their own; no code of Samsung is in here, and the app has nothing to do with Samsung
or NVIDIA.

## Left out on purpose

- Asking for lost packets again, following the clock of the PC, a controller at the PC: more parts, no gain for this setup.
- Dolby formats: Sunshine sends finished channels, and an encoder on the TV would only add delay.
- Native programs for the TV: what an app like this one may use there is not better than the player of the web app.
- Overlays, tiles, listeners in the network, statistics that are sent anywhere: nothing leaves the TV except to the PC.
