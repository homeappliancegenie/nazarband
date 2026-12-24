# Nazar Guard — Lower Your Gaze

A Chrome extension that blurs people of the opposite gender in images and videos on every website.
Everything runs on the user's own device — no picture or video frame is ever uploaded.

## How it works
- Every image and video is blurred the moment the page loads (`early.css`), before anything can be seen.
- An on-device AI (via [Human](https://github.com/vladmandic/human): BlazeFace for faces, FaceRes for gender, CenterNet for people) checks each picture.
- Pictures with nobody of the opposite gender are shown normally; otherwise only the person's area is blurred.
- Videos are checked about 12 times a second; a blur overlay follows the people as they move.
- When the AI is not sure (face hidden, back view, far away) it blurs by default ("Blur when not sure").

## Settings (toolbar icon)
Protection on/off · I am (man/woman) · Blur when not sure · Blur strength · Turn off on this site.

## Build
```
npm install
node build.mjs        # output in dist/
```
Load `dist/` in `chrome://extensions` → Developer mode → Load unpacked.

## Known limits
- CSS background images are not checked yet (only `<img>` and `<video>`).
- Videos from another site that block reading (no CORS) stay fully blurred.
- Gender detection can be wrong on small, dark or side-on faces; "Blur when not sure" covers most of these.
