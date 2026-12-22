# I-794

My personal site. It is one long drive down an interstate at dusk toward a supercell, and every project is an exit.

Plain HTML, CSS and JavaScript. There is no framework, no build step and nothing to install. The storm is hand-written WebGL2.

## Run it

```
npx serve
```

Open the address it prints. Opening `index.html` straight from the folder won't work, because browsers block JavaScript modules from `file://`.

## Where things are

| File | What it does |
| --- | --- |
| `index.html` | All of the words, links and signs. Everything here works with JavaScript turned off. |
| `css/site.css` | The design. Colors are at the top in `:root`. |
| `js/drive.js` | Turns scrolling into driving, moves the camera, and decides when to draw. |
| `js/scene/` | The storm, sky and road. `scene.js` runs it and `shaders.js` draws it. |
| `js/widgets.js` | Milwaukee weather and what I'm playing. |
| `js/glass.js` | The bent-glass edge on the dashboard (Chromium only, everyone else gets a blur). |
| `js/main.js` | Menus, copy button, storm labels, and starting everything up. |
| `api/now-playing.mjs` | A small Vercel function that looks up the current song or game. |
| `assets/scene/` | Still pictures of the scene, used before it loads and whenever it can't run. |

## Add a project

- **A big exit:** copy one `<article class="exit">` block in `index.html`, change the text and `id`, and set `data-sign` and `data-exit`. Then add a stop for it in `STOPS` in `js/drive.js`, and its `id` in `stops` in `js/main.js`.
- **A small exit:** copy one `<li>` in the `ramps` list. Nothing else to change.

Screenshots go in `assets/shots`: 1440 by 900 for big exits, 960 by 600 for small ones.

## Turn on "now playing"

It stays hidden until it has something real to show.

1. Join the [Lanyard](https://github.com/Phineas/lanyard) Discord server. It is free and there is no password or token.
2. In Vercel, add an environment variable called `LANYARD_USER_ID` with your Discord user ID.
3. Redeploy.

It shows whatever Discord shows, so songs need Spotify connected to Discord, and games need activity sharing turned on.

## Weather

The temperature comes from the National Weather Service station at Milwaukee's airport (KMKE). Cloud cover there tints the sky in the scene. If the request fails, the widget doesn't appear and the sky keeps its normal colors.

## Testing

- `?scene=still` shows the still pictures, which is also what you get with reduced motion, Save-Data or no WebGL.
- `?scene=force` keeps the live scene on even if the computer is slow.

## Credits

[Overpass](https://github.com/RedHatOfficial/Overpass) and [Atkinson Hyperlegible Next](https://github.com/googlefonts/atkinson-hyperlegible-next), both under the SIL Open Font License.
