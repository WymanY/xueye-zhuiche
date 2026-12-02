# 雪夜追车

A portrait, top-down night chase. The yellow car never lifts off the throttle. Hold left or right and it yaws around its center on ice while the velocity keeps sliding, leaving thick black skid marks. Blue police cars drift after you through an endless grid of dark blocks, cones, and warm street lamps. Headlights, sirens, and snow are part of the picture, not a filter on top.

The look is original pixel art drawn in code (nearest-neighbor textures). There is no copyrighted music; the optional sound is a small synthesizer and can be muted.

## Play

Open the live build at https://xueye-zhuiche.pages.dev

## Run

```bash
npm install
npm run dev
```

Open the URL Vite prints (dev server is `http://127.0.0.1:47321`).

```bash
npm run build
npm run preview
```

`npm run build` typechecks and writes a static `dist/` folder. `base` is relative, so the folder can be uploaded to Cloudflare Pages or any static host. Build command: `npm run build`. Output directory: `dist`.

## Controls

- **Phone:** hold the left half of the screen to yaw one way, the right half to yaw the other. Let go and the car catches the slide.
- **Keyboard:** `A` / `←` and `D` / `→`. `Enter` or `Space` starts. `R` or `Enter` restarts after a wreck. `M` mutes.
- The car accelerates on its own. There is no brake.

Hard hits against walls or police cars cost health. The run ends at zero. The result screen shows survival time, how many police were in the chase, and how many heavy hits you took. Copy in the game is Simplified Chinese.

## Notes

- The city is an infinite procedural grid. It is not a traced map.
- Drift is arcade ice: the car rotates about its center, and the engine bends the slide. It is not a tire-contact model.
- Health, the start screen, and the result screen are game UI. The chase itself stays almost free of HUD.
- Audio starts after the first tap or key, because mobile browsers block sound until then.
