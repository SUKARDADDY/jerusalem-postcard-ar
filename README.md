# Greetings from Jerusalem: living postcard

Scan the QR code on the printed card, tap **Start camera**, and point the phone at the card. The photo plays as a video in place.

It runs in the phone's browser with no app. Image tracking uses [MindAR](https://github.com/hiukim/mind-ar-js) (MIT) and [three.js](https://threejs.org) (MIT), both included in `lib/`.

- `assets/postcard.mind`: the tracking data compiled from the printed card
- `assets/overlay.png`: the title and QR panel, drawn on top of the video so they stay still
- `assets/jerusalem.mp4`: a 14.5 s sunset-to-night time-lapse built from three keyframes of the same photo (day, dusk, night). Its first frame matches the print. It plays once, then its last 4 s loop.

## Tuning on a phone

Add these to the page URL to try other settings without a new deploy:

- `?debug` shows camera, tracking and clip state.
- `?dead=2` sets the dead zone in screen pixels. Inside it the overlay holds still.
- `?full=7` sets the gap in pixels at which the overlay follows at full speed.
- `?rate=80` sets that full follow speed, per second.
- `?stab=0` turns the stabilizer off and shows MindAR's own pose.
- `?minCF=0.001&beta=1000` sets MindAR's own pose filter.

Example: `?debug&dead=3&rate=60`.
