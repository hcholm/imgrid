# Imgrid

A private image grid studio made with HTML, CSS and vanilla JavaScript.

**App:** https://hch.no/imgrid/ · **Author:** [Hans-Christian Holm](https://hch.no/)

## Features

- Drag/drop, file picker and clipboard image import.
- Up to 100 images; multi-selection, range selection, drag reordering, keyboard reordering, sorting, shuffling, duplication and removal.
- Regular grids, a featured-image layout, horizontal rows and vertical columns.
- Custom canvas dimensions and landscape, square, portrait, story and print presets.
- Spacing, outer margins, backgrounds, transparency, image borders and rounded corners.
- Fill, fit and stretch; crop zoom and positioning, rotation, flipping and colour treatments. Double-click an image to drag its crop.
- Contact-sheet numbers, filenames or custom captions with adjustable text colours and size.
- Undo/redo, keyboard shortcuts and portable `.imgrid` project files containing original images and edits.
- PNG, JPEG, WebP and single-page raster PDF exports. Resolution multipliers and quality controls, with no watermark.
- Responsive interface and a local sample collection. Image processing runs in the browser; there is no image upload endpoint, account or runtime dependency for the editor.

The page includes Google Analytics with measurement ID `G-FERPT02DWQ`, shared with hch.no, for site usage statistics. Image files are processed locally; the editor does not send images or filenames to Analytics.

## Run locally

Use Node.js 22 or later:

```sh
npm start
```

Open http://127.0.0.1:4173. Alternatively serve the app directory with any static web server. ES modules require HTTP; opening `index.html` as a `file:` URL is not supported.

## Checks

```sh
npm ci
npm run check
npm test
```

The development dependencies are used only for tests. Tests exercise layout bounds and overlap, selection moves, input normalization, crop geometry, actual canvas pixels, encoded exports, PDF structure and editor interactions. There is no build step.

## Deployment

Imgrid and the homepage are independent repositories. This repository deploys **only** `/eget/hch.no/www/imgrid`; the homepage repository contains its own project listing and deployment.

For manual FTP upload, prepare a folder containing only the public app files:

```sh
npm run package
```

Upload the **contents of `dist/imgrid/`** to `/eget/hch.no/www/imgrid/`. No ZIP, build tooling or dependencies need uploading. The homepage has its own source repository and public output folder.

The GitHub Actions workflow tests pushes and pull requests. SSH deployment runs only when triggered manually with **Run workflow** on `main`. To use it later, configure a `DEPLOY_SSH_PRIVATE_KEY` repository secret with a deploy key authorized for `hcholm@hch.no`. The app never needs the key or any server-side service.

To deploy from a machine with existing SSH access:

```powershell
.\scripts\deploy.ps1 -WhatIf
.\scripts\deploy.ps1
```

The script packages an explicit list of app files and extracts them only inside the Imgrid directory. Homepage files, source files, tests, development dependencies and local credentials are excluded. Other files on the host are preserved.

## Limits and formats

The app accepts formats the browser can decode, typically JPEG, PNG, WebP, GIF, AVIF, BMP and SVG. HEIC may need conversion. Animated images export as a still image. Projects are saved explicitly; they are not automatically persisted.

Limits: 100 images, 40 MB / 40 megapixels per image, 160 MB total source files and 180 megapixels of retained decoded images, including undo history. Export is limited to 16,000 pixels on either side and 64 megapixels overall. Large projects can still exceed a device's available memory; reduce source dimensions or output size when needed.

PNG and WebP can preserve transparency. JPEG and PDF flatten onto the chosen background colour. PDF is a single raster page with physical dimensions set at 300 ppi; PNG/JPEG/WebP dimensions are in pixels and do not promise print-resolution metadata. Exports do not copy source EXIF metadata. Project files preserve original source bytes and any metadata they contain.

## Research

The feature scope was informed by [BeFunky's collage controls](https://support.befunky.com/hc/en-us/articles/360025107732-Customizing-Your-Collage), [Photo To Collage's grid editor](https://phototocollage.com/photo-grid-maker) and [The Grid Maker](https://www.thegridmaker.org/image-merger/). Imgrid combines these core layout and image-fitting features with editable project files, contact-sheet labels and multi-image controls.

## License

[MIT](LICENSE) · Copyright (c) 2026 Hans-Christian Holm.
