# Personal Website

My personal site: about me, my projects, and how to contact me.

Plain HTML, CSS, and JavaScript. No build step.

- `index.html` holds all the content (edit text and projects here)
- `styles.css` holds the design (colors are at the top in `:root`)
- `script.js` handles the theme toggle, mobile menu, project filters, and copy-email button

## View it locally

Open `index.html` in a browser, or run `npx serve` and visit the URL it prints.

## Add a project

Copy one `<article class="card">` block in the Projects section and change the
text. `data-tags` controls which filter button shows it (`app`, `game`, or `tool`).

## Deploy

Import the repo on Vercel, Netlify, or turn on GitHub Pages. There's no build command.
