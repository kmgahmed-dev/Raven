# RAVEN — AI Virtual Cinematography Studio

A personal virtual film set that runs in your phone's browser. You build a location once, lock it, block your actors, and place real-lens cameras. RAVEN then writes the photoreal-keyframe request from the 3D scene itself: a layout render of the exact shot, your location and character references, and a prompt describing what each camera actually sees.

No build step, no server, no account. It is a static web app (PWA): install it to your home screen and it works offline. All projects are stored on the device.

## Run it

**On your Samsung (recommended):** host the `raven/` folder on any static host, then open the URL in Chrome and choose **⋮ → Add to Home screen**.
- Easiest: go to https://app.netlify.com/drop and drag the `raven` folder onto the page. You get an https URL in seconds.
- Or push the folder to a GitHub repo and enable GitHub Pages.
- It must be served over **https** (or localhost). Opening `index.html` as a file will not work, because ES modules and the service worker need a server.

**On a computer:** `cd raven && python3 -m http.server 8080`, then open http://localhost:8080.

## Workflow

1. **Locations → New interior / exterior.** Upload reference photos and tag each one (master, reverse, left, right, corner, floor plan, detail…).
2. **Establish the set.** Use **✦ Auto-layout from references** (Gemini reads your photos and proposes room size, doors, windows, furniture and sun direction), or place things yourself. A floor plan can be shown on the floor so you can trace furniture positions.
3. **Verify.** Turn on the 4 corner coverage cameras, look through each one and compare with your photos. Mark any area the photos don't cover as uncertain.
4. **✓ Approve & lock.** It becomes a Master Location. Geometry, landmarks and light direction are frozen for every scene and production that uses it.
5. **Cast → New character.** Upload the master reference sheet (plus face and wardrobe close-ups if you have them), height, wardrobe and a description.
6. **Productions → New production → Scene.** Pick the location and add the cast.
7. **Blocking.** For each character: position, facing, pose (stand, walk, run, sit, kneel, lie), gesture, expression, eyeline (another actor, a prop, or into the lens) and "sit on" contact. Use **+ moment** to create beats; actors interpolate along paths between moments.
8. **Cameras.** Any number of cameras, each with position, height, pan/tilt/roll, focal length, sensor, aspect ratio (9:16 by default), aperture and focus. **Frame a subject** sets up wide, full, cowboy, medium, MCU, CU, ECU, over-the-shoulder, POV, low, high, overhead and Dutch shots like an operator would (it picks the over-the-shoulder lens for you). The 180° line is drawn, and cameras that cross it are flagged.
9. **Look through.** The frame shows rule-of-thirds guides and lens info. Drag to pan/tilt, shift-drag (or right-drag) to truck/boom, pinch or wheel to dolly, alt+wheel to zoom.
10. **Shots.** Create a shot from a camera and a moment, or use **Coverage** to make one shot per camera of the same moment. A moving shot gets an end moment and/or an end camera pose (dolly, track, crane, orbit, handheld…). Scrub the timeline to preview it.
11. **Preview passes** (free, offline) renders the layout, depth, line-art and segmentation of the exact frame. **Prompt** shows the auto-written prompt, and you can edit it. **✦ Generate** sends it to your image model. Approve the best take.
12. **Storyboard ▸** gives you a multi-panel sheet (PNG) and the **production package (ZIP)** for Kling or Google Flow (Veo): start/end/intermediate frames, control passes, references, `shot.json` (camera, lens, movement, blocking, lighting, continuity) and ready-to-paste video prompts.

## Image generation

Choose a provider under **Settings**:

| Provider | What you need | Default model |
|---|---|---|
| Google Gemini (Nano Banana) | API key from aistudio.google.com | `gemini-3-pro-image-preview` (editable) |
| fal.ai | fal API key | `fal-ai/nano-banana-pro/edit` (editable) |
| Manual | nothing | Exports the package. Generate in Higgsfield, Flow or anything else, then use **Import image** on the shot. |

Keys are stored only in this browser and sent only to that provider. Every generation asks for confirmation (it is one paid call).

What gets sent for each frame, in order:
1. The layout control render of this exact shot.
2. Optionally, its depth map.
3. The location master photo.
4. The location view closest to this camera's direction.
5. The character sheet of each character in frame.
6. Optionally, an already-approved frame of the same moment from another camera (continuity reference).

The prompt is built from the 3D scene: lens and its perspective character, camera height and angle, horizon placement, depth of field, each character's framing, screen position, distance, facing and eyeline, which set pieces are in frame near-to-far and what hides what, and the sun or window direction translated into this camera's left/right/front/back. It ends with hard rules against moving, adding or removing architecture.

## Files

```
index.html, style.css, sw.js, manifest.webmanifest, icons/
vendor/        three.js r170 and JSZip (bundled, so it works offline)
js/app.js      screens and workflow
js/world.js    set builder: rooms, openings, prop library, mannequins and poses, sun and lamps
js/camera.js   cine camera rig, operator framing presets, shot interpolation, move descriptions
js/lens.js     sensor/FOV/DOF math, shot sizes, Kelvin, sun path
js/viewport.js orbit / plan / look-through editor, gizmos, 180° line, paths
js/passes.js   offscreen control-pass renderer
js/analyze.js  what the camera sees → cinematographer-language prompt
js/gen.js      Gemini / fal providers, AI layout from photos
js/export.js   storyboard sheet, Kling / Flow package
js/store.js    IndexedDB storage, backup and restore
js/demo.js     demo production (2 locations × 4 cameras)
```

## Honest status

- Planning, blocking, cameras, lenses, lighting, control passes, prompts, storyboard and export all work and were tested in Chromium (desktop and phone viewport).
- **Photoreal proof of concept: done** (Nano Banana Pro via Higgsfield, using RAVEN's own layout renders and prompts). 2 locations × 4 cameras. Architecture, furniture placement, blocking, light direction and both identities held across all 4 frames at each location. The two extreme framings (75 mm close-up, 0.6 m low angle) first came back as a safer medium-wide shot, then worked on a retry with the framing stated first. The prompt builder now does that automatically. See `poc/`.
- The built-in Gemini and fal calls and AI auto-layout follow the providers' public REST formats, but they have not been run from the app with a real key yet. Do one test generation first, or use Manual mode with any image tool.
- How closely a generated image keeps the layout depends on the image model. The control render, location view, character sheet and prompt give it a strong spatial lock, but no current model guarantees pixel-exact geometry. Approve takes and use the continuity reference.
- Mannequins and props are proxies by design: they fix placement, scale, pose and facing, while the references provide the look.
