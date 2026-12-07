# Greetings from Israel: living postcards

Scan the QR code on any of the 11 printed cards, tap **Start camera**, and point the phone at the card. The photo plays as a video in place. One page serves every card: it recognizes which card it sees and plays that card's clip.

It runs in the phone's browser with no app. Image tracking uses [MindAR](https://github.com/hiukim/mind-ar-js) (MIT) and [three.js](https://threejs.org) (MIT), both included in `lib/`.

- `assets/cards.mind`: the tracking data for all 11 cards. Target `i` is `CARDS[i]` in `app.js`, so keep the two in the same order.
- `assets/cards/<slug>/overlay.png`: the card's title and QR panel, drawn on top of the video so they stay still.
- `assets/cards/<slug>/clip.mp4`: a 14.5 s sunset-to-night time-lapse built from three keyframes of the same photo (day, dusk, night). Its first frame matches the print. It plays once, then its last 4 s loop.
- `assets/cards/<slug>/still.jpg`: the poster frame on `clips.html`, which lists every video for phones without a camera.
- `assets/blank.mp4`: a one-frame clip played on the Start tap, so the browser allows playback before a card is in view.

Cards: jerusalem, tel-aviv, dead-sea, eilat, masada, haifa, galilee, jaffa, shuk, negev, hermon.

## Tuning on a phone

Add these to the page URL to try other settings without a new deploy:

- `?debug` shows camera, tracking and clip state.
- `?dead=2` sets the dead zone in screen pixels. Inside it the overlay holds still.
- `?full=7` sets the gap in pixels at which the overlay follows at full speed.
- `?rate=80` sets that full follow speed, per second.
- `?stab=0` turns the stabilizer off and shows MindAR's own pose.
- `?minCF=0.001&beta=1000` sets MindAR's own pose filter.
- `?fov=66` sets the camera's field of view along the long side of the frame, in degrees.
- `?search=16` sets how far, in tracking pixels, MindAR looks for each point between frames.

Example: `?debug&dead=3&rate=60`.

## Changes to MindAR

`lib/mindar/controller-mGt1s8dJ.js` has two small edits, both read from `window.MINDAR_TUNING` (set in `index.html`):

- MindAR assumes a 45 degree vertical field of view. Phone main cameras see about 60 to 72 degrees along the long side, so a tilted card drew up to 18 px off at the corners. The focal length now comes from a 66 degree field of view on the long side, which suits portrait and landscape alike.
- The per-point search window is 16 px instead of 10, so the sharper tracking image below does not slip when the phone moves.

`assets/cards.mind` is compiled with tracking images of 512 and 256 px on the short side instead of 256 and 128. MindAR tracks with the second one, so it now follows the card on a 455 by 256 px image instead of 228 by 128. The file is 12.8 MB, about 8.3 MB as served with gzip.
