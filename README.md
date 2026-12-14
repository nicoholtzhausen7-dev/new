# Object Lens

An AI camera for your phone that runs in the browser.

- **Identifies everyday objects** live (80 kinds: cup, phone, laptop, chair, dog…). Tap a box for details.
- **Add your own objects** with a name, a description, and a **list of characteristics** you can add to, edit, and remove.
- **Teach it to recognise your objects:** take 5–10 photos inside the square, and the camera then knows *that specific* object and shows its description.
- Links your object to a built-in type (e.g. "cup") so detected cups show your name and details.
- Search your library, optionally read names aloud, and adjust recognition strictness.

## Where your objects are saved
Everything (names, descriptions, characteristics, teaching photos) is stored **on your phone** in the
browser's database (IndexedDB). It stays after you close the app or restart the phone. Nothing is uploaded.
Clearing the browser's site data deletes it, so use **Library → Settings & backup → Export backup** now and
then. Import the file to restore it or move it to another phone.

## Running it on your phone
The camera only works over **HTTPS**. Host these files on any static HTTPS host, then open the link on your phone:

- **GitHub Pages:** repo Settings → Pages → Deploy from branch → pick the branch, folder `/ (root)`.
- **Netlify Drop:** drag this folder onto https://app.netlify.com/drop.

Then use the browser's "Add to Home Screen" to get it like an app.

To try it on a computer: `python3 -m http.server 8000` and open http://localhost:8000.

## How it works
- Built-in detection: TensorFlow.js + COCO-SSD.
- Your objects: MobileNet turns each photo into a "fingerprint"; the live view inside the square
  is compared with your photos (nearest neighbour). More varied photos give better recognition.
- Models (~25 MB) download on first launch, then the browser caches them.
