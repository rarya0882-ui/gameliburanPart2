# Alpine Glide: Endless December

A free 3D ski game for phone and computer browsers. No install and no build step.

Three tracks:

1. **December Mountain**: slalom, jump park, pine alley, blizzard, northern lights.
2. **Cherry Blossom Valley**: torii gates, bamboo grove, petal storm, lantern night. Opens with a bronze medal on track 1.
3. **Blue Glacier**: ice caves, crevasses, penguins, polar lights. Opens with a bronze medal on track 2.

Three ways to ski each one:

- **Day Run**: 1,800 m through one whole day. Bronze, silver and gold medals.
- **Avalanche**: endless. Stay ahead of the snow.
- **Free Ride**: change time, snow, wind, fog, forest, trail width, curves and hills while you ski, then share a link to your mountain.

## Easy and Real

**Easy** has light wind, gentle curves, fewer obstacles and a small pull into gates and ramps. **Real** has full wind, wide curves and slippery ice. Best scores are kept separately, and a medal in either one opens the next track.

To open every track without medals, for example for a demo, add `?unlock` to the address.

## Controls

| | Phone | Computer |
|---|---|---|
| Steer | Drag on the left side | Left / Right or A / D |
| Jump | Jump button, or tap the right side | Space, Up or W |
| Trick in the air | Jump again. Steering = 360 spin, tuck = backflip, neither = grab | Same |
| Tuck (faster, turns less) | Hold Tuck | Down, S or Shift |
| Pause | Pause button | Esc or P |

Computer only: R restarts, M mutes, H hides everything on screen.

## Put it online

1. Upload everything in this folder to a GitHub repository, with `index.html` at the top level.
2. In Netlify choose **Add new site > Import an existing project** and pick the repository. Leave the build command empty and set the publish directory to `.`

It also works from a subfolder of a bigger site, because every path is relative.

For the link preview picture on social media, change `share.jpg` in the `og:image` line of `index.html` to its full address, for example `https://your-site.netlify.app/share.jpg`.

## Promo clip mode

Open the game with `?film` at the end of the address. The game skis the whole Day Run by itself in about a minute, with nothing on screen. Add `&track=2` or `&track=3` for the other tracks. `?film=free` does the same without an end.

## Credits

three.js (MIT licence) and the Barlow typefaces (SIL Open Font License). Licences are in `lib` and `fonts`. Music and sounds are made by the game's own code.
