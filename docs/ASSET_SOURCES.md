# Product image sources

The try-on store uses twelve transparent PNGs in `public/assets/products/`. None of them show a brand logo or a named commercial product. Sunglasses sit on the eye line (`anchor` y around 0.5). Hats sit on the crown (`anchor` recorded per file in `config/catalog.json`). The store scales and rotates those anchors with the face.

Color changes reuse the same PNG. The photographed color (`assetColor`) is drawn as-is. The other colorways keep the shading and recolor the frame or the hat.

## Mint.gg CC0 renders

These nine files start from front-view renders published by [Mint](https://mint.gg/) under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Commercial use does not require attribution. The pages describe the models as generic.

| File | Source page | Source image | Edits |
| --- | --- | --- | --- |
| `sunglass-aviator.png` | https://mint.gg/free-3d-models/aviator-sunglasses | https://mint.gg/free-3d-models/aviator-sunglasses-front.webp | Gray backdrop removed, cropped, resized to at most 520 px |
| `sunglass-round.png` | https://mint.gg/free-3d-models/round-tortoiseshell-eyeglasses | https://mint.gg/free-3d-models/round-tortoiseshell-eyeglasses-front.webp | Gray backdrop removed, cropped, resized to at most 520 px |
| `sunglass-sport.png` | https://mint.gg/free-3d-models/lab-safety-goggles | https://mint.gg/free-3d-models/lab-safety-goggles-front.webp | Gray backdrop removed, cropped, resized. Pale lenses darkened and the frame pulled toward charcoal so it reads as a sport shield |
| `hat-cap.png` | https://mint.gg/free-3d-models/black-baseball-cap | https://mint.gg/free-3d-models/black-baseball-cap-front.webp | Gray backdrop removed, cropped, resized to at most 520 px |
| `hat-fedora.png` | https://mint.gg/free-3d-models/gray-felt-fedora-hat | https://mint.gg/free-3d-models/gray-felt-fedora-hat-front.webp | Gray backdrop removed, cropped, resized to at most 520 px |
| `hat-beanie.png` | https://mint.gg/free-3d-models/knitted-winter-beanie | https://mint.gg/free-3d-models/knitted-winter-beanie-front.webp | Gray backdrop removed, cropped, resized to at most 520 px |
| `hat-bucket.png` | https://mint.gg/free-3d-models/blue-bucket-hat | https://mint.gg/free-3d-models/blue-bucket-hat-front.webp | Gray backdrop removed, cropped, resized to at most 520 px |
| `hat-western.png` | https://mint.gg/free-3d-models/brown-cowboy-hat | https://mint.gg/free-3d-models/brown-cowboy-hat-front.webp | Gray backdrop removed, white display stand removed, cropped, resized to at most 520 px |
| `hat-beret.png` | https://mint.gg/free-3d-models/wool-beret | https://mint.gg/free-3d-models/wool-beret-front.webp | Gray backdrop removed, cropped, resized to at most 520 px |

`scripts/prepare-products.py` repeats the download and those edits.

The sample face used only for the documentation composite is the same library: https://mint.gg/free-3d-models/realistic-human-head and https://mint.gg/free-3d-models/realistic-human-head-front.webp (CC0). It is not shipped in the app.

## Original renders

Mint does not publish an unbranded wayfarer, cat-eye, or oversized-square model. These three PNGs were drawn for this repository as front-facing product renders with transparent backgrounds. They are original, not copied from a brand, and are dedicated to the public domain under CC0 1.0. No attribution is required.

| File | Source URL | License | Edits |
| --- | --- | --- | --- |
| `sunglass-wayfarer.png` | None. Created in `scripts/prepare-products.py` | CC0 1.0 (original) | None after export |
| `sunglass-cateye.png` | None. Created in `scripts/prepare-products.py` | CC0 1.0 (original) | None after export |
| `sunglass-oversized.png` | None. Created in `scripts/prepare-products.py` | CC0 1.0 (original) | None after export |
