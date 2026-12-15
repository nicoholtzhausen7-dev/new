# Object Lens

An AI camera for your phone that runs in the browser.

- **Tap any object to select it.** It is **outlined** (precise cut-out, not just a box) and a **popup points at it**
  showing everything you saved: name, description and characteristics. The popup follows the object as you move
  and closes when it leaves the screen. Tap the round button to pause the picture if you'd rather hold it still.
- **Scans the whole view** for your saved objects, not just the middle. Each one it finds gets a floating label
  with a line pointing at it. Tap a label for the full details.
- **Only your objects are labelled.** The camera names only the things you added. Anything else you tap shows as
  "Not one of your objects", with a button to save it. To also label everyday things (80 kinds: person, cup,
  chair, dog…), turn on **Library → Settings → Also label everyday things**.
- **Add your own objects** with a name, a description, and a **list of characteristics** you can add to, edit, and remove.
  Write a characteristic as `Label: value` (e.g. `Colour: blue`) and it shows as a neat two-column row.
- **Teach it to recognise your objects:** tap “Take photos with camera”, then tap your object on screen 5–10 times
  from different angles. If the camera isn't sure, the popup asks “Could it be …?” and one tap teaches it.
- **Equipment fields:** each object can have a **tag number** (e.g. `M-301`), a **type** (Motor, Proximity sensor,
  Photo eye, Solenoid valve…) and a **part / model**. They show on the labels, the popup and in the library search.
- **Remembers where each object is (GPS):** see below.
- Search your library, optionally read names aloud, and adjust recognition strictness.

## Locations (GPS)
- When you save an object or add photos of it, the phone's GPS position is stored with it. The object's location is
  the average of those, weighted by how accurate each reading was.
- For the best accuracy, stand right next to the object, open it in the library and tap **Pin to where I am now**.
  This averages GPS readings for about 10 seconds. **Open in Maps** shows the spot.
- The chip at the top left shows your GPS accuracy and how many saved objects are nearby. Tap it for the
  **Nearby** list, with distances and arrows. Tap an object to be **guided** to it: an arrow points the way and the
  distance counts down until it says "You're there — look around" and then "In view ✓".
- **Only recognise objects saved near where I am** (Settings): the camera only looks for objects saved close to where you are.
  This keeps two similar parts in different places from being mixed up.
- **Library → sort by Nearest** lists what's around you first.
- **Accuracy:** phone GPS is typically ±3–10 m outdoors and ±10–30 m indoors (worse deep inside buildings, better
  near windows). It tells you which area or room you're in, not which of two sensors a metre apart. The camera
  recognition does that part. Arrows need the phone's compass. On iPhone, allow "Motion & orientation" when asked.
- Nothing is uploaded. Locations are stored on the phone with the objects and are included in the backup file.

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
- **Smooth camera:** all the AI runs in a background worker (`worker.js` + `engine.js`), so the camera view and
  labels never wait for it. Every frame, the app measures how the picture moved and slides the labels with it.
  Labels are re-checked several times a second and removed as soon as their object is gone.
- **Built-in detection:** TensorFlow.js + COCO-SSD.
- **Outlines:** MediaPipe Interactive Segmenter (“Magic Touch”) cuts out the object under your finger.
- **Your objects:** MobileNet turns each photo into a "fingerprint". The selected object, plus detector boxes and a
  grid of areas covering the whole view, are compared with your photos (nearest neighbour).
  More varied photos give better recognition. Very similar things (e.g. two dogs of the same breed) need photos of both.
- **Downloads:** the AI models (about 31 MB) are stored in `models/` and download on first launch. The outline engine
  (about 21 MB) loads in the background after that. The browser caches both.
