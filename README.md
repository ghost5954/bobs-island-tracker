# Bob’s Island Field Map

This is a separate, offline-first installable web app (PWA) for iPhone and Android; the survival guide remains at the repository root. It is not a native App Store or Play Store package.

## Run it

From the repository root, start a local static server:

```sh
python -m http.server 8000
```

Open `http://localhost:8000/island-tracker/`. A service worker caches the app shell and icons while online; load the page once before relying on it offline. GPS and service-worker access require HTTPS or `localhost`.

To install on a phone, publish this directory on an HTTPS static host and open its URL on the device:

- **iPhone:** open the URL in Safari, tap Share, choose **Add to Home Screen**, then tap Add.
- **Android:** open the URL in Chrome, open the menu, then choose **Install app** or **Add to Home screen**.

The local Python server is for desktop development only. It does not publish or host the app to a phone. An actual native store build needs platform signing/build tools (Xcode on macOS for iPhone; Android SDK/JDK for Android).

The published tracker and presentation are at <https://ghost5954.github.io/bobs-island-tracker/> and <https://ghost5954.github.io/bobs-island-tracker/presentation.html>. The presentation can be navigated with the arrow keys or buttons and printed/saved to PDF.

### If GPS does not return a fix

Tap **Start GPS**, allow location when prompted, keep the page open in the foreground, and keep the device awake. A first fix can take up to 60 seconds. If permission was denied, enable it in phone and browser settings, then retry. On iPhone, check **Settings → Privacy & Security → Location Services → Safari Websites** and allow while using; enable Precise Location if offered. On Android, check **Settings → Apps → Chrome → Permissions → Location** and allow while using, then allow the site in Chrome’s **Site settings → Location**. Labels vary by OS/browser version. The device must also have Location Services/GPS enabled. Stay still if movement is unsafe; do not walk to get a fix. A helper can enter trusted coordinates instead.

The app and its permission flow can be checked in a browser, but actual GPS reception depends on the physical phone and could not be validated without Bob’s device. Some phones also use network assistance for location.

## What it can and cannot do

- If the device has a GPS receiver and can obtain a fix, the browser can show coordinates without internet. Device, browser, permissions, and sky visibility affect availability.
- Saved coordinates, observations, imported JSON catalog, and an optional user-entered reference are stored in this browser’s local storage. Download the JSON to keep a separate copy. Data is not encrypted or sent by this app.
- The map is a local sketch of saved points, not a navigational chart. Perimeter is estimated only from at least three ordered shoreline points whose last point closes within 50 m of the first. Gaps and unsurveyed coast make that estimate uncertain.
- No island database is bundled. Import a catalog only if you already have reliable reference data and source information. Candidate matches are not verified; perimeter similarity does not identify an island. Distance is a straight-line estimate only to coordinates the user supplies; it is not distance by a safe travel route.
- Catalog JSON has a top-level `records` array. Each record requires `islandName`, decimal `latitude` and `longitude` for a known reference point on the island, and a non-empty `source` citation. Optional fields: positive `perimeterMeters`; and the complete group `civilizationName`, `civilizationLatitude`, and `civilizationLongitude`. The import is limited to 500 records and 500 KB. If settlement coordinates are included, the app shows a straight-line estimate from Bob's position to that supplied settlement, not a safe travel route.
- Do not walk the perimeter with injured legs. Use stationary fixes, coordinates reported by a trusted helper, or notes. Pause or stop GPS at any time.
- This app cannot contact police, rescuers, or satellites. Use the phone’s built-in SOS flow or a compatible satellite messenger. Satellite SOS requires supported hardware, service, location, and setup. This app never claims to send a distress message.
