# Product image sources

The try-on store uses twelve transparent PNGs in `public/assets/products/`. They are the floating rail thumbnails and the images drawn on the face. None of them show a brand logo or a named commercial product.

AI-generated with ChatGPT (OpenAI) image generation for this study, 2026-12-05; fictional unbranded products.

The white studio background was removed, the subject was cropped to the frame bounds, and each file was resized and compressed for the web. Sunglasses use anchor 0.5, 0.5, so the center of a trimmed front-only PNG sits on the midpoint of the eyes, and the image width is the temple span. Hats are anchored on the crown or the band, per item in `config/catalog.json`. The first color swatch is the photographed color, so that choice draws the photo unchanged. Each other sunglass color is a frame color plus a lens tint. Both are applied across the whole cutout, including dark plastic, so the frame and the lenses change together on the rail and on the face. Hat swatches recolor the fabric and keep the shading. Hat photos in this set were generated on 2026-12-04.

## Event log item ids

Try-on, remove, and color events store `itemId` and `itemName`. `itemId` is the stable key. `itemName` is the shelf name at the time of the event.

| `itemId` | Shelf name | Earlier logs |
| --- | --- | --- |
| `sunglass-aviator` | Aviator | same id |
| `sunglass-wayfarer` | Wayfarer | new on 2026-12-05. `sunglass-sport` (Sport shield) is retired |
| `sunglass-rectangle` | Rectangle | same id |
| `sunglass-round` | Round | same id |
| `sunglass-cateye` | Cat-eye | same id |
| `sunglass-square` | Square | replaces `sunglass-oversized` (Oversized square) |

| File | Photo | Base color |
| --- | --- | --- |
| `sunglass-aviator.png` | `popular-1-aviator.png` | Gold |
| `sunglass-wayfarer.png` | `popular-2-wayfarer.png` | Black |
| `sunglass-rectangle.png` | `popular-3-rectangle.png` | Black |
| `sunglass-round.png` | `popular-4-round.png` | Black |
| `sunglass-cateye.png` | `popular-5-cat-eye.png` | Black |
| `sunglass-square.png` | `popular-6-square.png` | Black |
| `hat-western.png` | `hat-western.png` | Brown |
| `hat-newsboy.png` | `hat-newsboy.png` | Brown |
| `hat-cap.png` | `hat-cap.png` | Black |
| `hat-bucket.png` | `hat-bucket.png` | Cream |
| `hat-beanie.png` | `hat-beanie.png` | Charcoal |
| `hat-beret.png` | `hat-beret.png` | Brown |
