# Greetings from Jerusalem: living postcard

Scan the QR code on the printed card, tap **Start camera**, and point the phone at the card. The photo plays as a video in place.

It runs in the phone's browser with no app. Image tracking uses [MindAR](https://github.com/hiukim/mind-ar-js) (MIT) and [three.js](https://threejs.org) (MIT), both included in `lib/`.

- `assets/postcard.mind`: the tracking data compiled from the printed card
- `assets/overlay.png`: the title and QR panel, drawn on top of the video so they stay still
- `assets/jerusalem.mp4`: the clip that plays over the photo
