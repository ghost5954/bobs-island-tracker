const STORAGE_KEY = "bobs-island-tracker-v1";
const MAX_POINTS = 500;
const MAX_CATALOG_RECORDS = 500;
const MAX_CATALOG_BYTES = 500000;
const EARTH_RADIUS_METERS = 6371008.8;

const gpsStatus = document.querySelector("#gps-status");
const startButton = document.querySelector("#start-gps");
const pauseButton = document.querySelector("#pause-gps");
const stopButton = document.querySelector("#stop-gps");
const saveGpsButton = document.querySelector("#save-gps");
const mapStatus = document.querySelector("#entry-status");
const pointList = document.querySelector("#point-list");
const exportText = document.querySelector("#coordinate-export");
const copyButton = document.querySelector("#copy-coordinates");
const downloadPointButton = document.querySelector("#download-coordinates");
const referenceResult = document.querySelector("#reference-result");

let points = [];
let reference = null;
let catalog = null;
let currentFix = null;
let watchId = null;
let latestLocation = null;
let storageAvailable = true;
let deferredInstallPrompt = null;
const installButtons = [...document.querySelectorAll(".install-button")];

function isValidCoordinate(latitude, longitude) {
  return Number.isFinite(latitude) && Number.isFinite(longitude)
    && latitude >= -90 && latitude <= 90
    && longitude >= -180 && longitude <= 180;
}

function parseCatalog(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || !Array.isArray(value.records) || value.records.length > MAX_CATALOG_RECORDS) {
    throw new Error(`Catalog must be an object with a records array (up to ${MAX_CATALOG_RECORDS} entries).`);
  }
  const records = value.records.map((record, index) => {
    const position = `Record ${index + 1}`;
    if (!record || typeof record !== "object" || Array.isArray(record)
      || typeof record.islandName !== "string" || !record.islandName.trim()
      || typeof record.source !== "string" || !record.source.trim()
      || !isValidCoordinate(record.latitude, record.longitude)) {
      throw new Error(`${position} needs an islandName, valid latitude/longitude, and non-empty source.`);
    }
    const hasPerimeter = Object.prototype.hasOwnProperty.call(record, "perimeterMeters");
    if (hasPerimeter && (!Number.isFinite(record.perimeterMeters) || record.perimeterMeters <= 0)) {
      throw new Error(`${position} perimeterMeters must be a positive number when supplied.`);
    }
    const civilizationFields = ["civilizationName", "civilizationLatitude", "civilizationLongitude"];
    const civilizationPresent = civilizationFields.map((field) => Object.prototype.hasOwnProperty.call(record, field));
    if (civilizationPresent.some(Boolean) && (!civilizationPresent.every(Boolean)
      || typeof record.civilizationName !== "string" || !record.civilizationName.trim()
      || !isValidCoordinate(record.civilizationLatitude, record.civilizationLongitude))) {
      throw new Error(`${position} must supply a civilizationName and valid civilizationLatitude/civilizationLongitude together.`);
    }
    return {
      islandName: record.islandName.trim(),
      latitude: record.latitude,
      longitude: record.longitude,
      source: record.source.trim(),
      ...(hasPerimeter ? { perimeterMeters: record.perimeterMeters } : {}),
      ...(civilizationPresent.every(Boolean) ? {
        civilizationName: record.civilizationName.trim(),
        civilizationLatitude: record.civilizationLatitude,
        civilizationLongitude: record.civilizationLongitude,
      } : {}),
    };
  });
  return {
    catalogName: typeof value.catalogName === "string" && value.catalogName.trim()
      ? value.catalogName.trim()
      : "User-supplied catalog",
    records,
  };
}

function validPoint(point) {
  return point && typeof point === "object"
    && ((point.latitude === null && point.longitude === null)
      || isValidCoordinate(point.latitude, point.longitude))
    && typeof point.timestamp === "string"
    && typeof point.source === "string";
}

function hasCoordinates(point) {
  return validPoint(point) && isValidCoordinate(point.latitude, point.longitude);
}

function setGpsMessage(message, state) {
  gpsStatus.textContent = message;
  document.querySelector(".status-light").dataset.state = state || "idle";
}

function loadSavedData() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return;
    const data = JSON.parse(stored);
    if (!data || !Array.isArray(data.points) || data.points.length > MAX_POINTS
      || data.points.some((point) => !validPoint(point))) {
      throw new Error("Saved map data has an unexpected format.");
    }
    points = data.points;
    reference = data.reference && typeof data.reference.name === "string"
      && isValidCoordinate(data.reference.latitude, data.reference.longitude)
      ? data.reference
      : null;
    if (data.catalog) {
      try {
        catalog = parseCatalog(data.catalog);
        document.querySelector("#catalog-status").textContent = `Catalog loaded: ${catalog.catalogName}; ${catalog.records.length} user-supplied ${catalog.records.length === 1 ? "record" : "records"} saved on this device.`;
      } catch {
        document.querySelector("#catalog-status").textContent = "The saved catalog was invalid and has not been loaded.";
      }
    }
  } catch (error) {
    storageAvailable = false;
    mapStatus.textContent = `Could not read saved map data (${error.message}). New observations will remain only until this page closes.`;
  }
}

function persistData() {
  if (!storageAvailable) return false;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ points, reference, catalog }));
    return true;
  } catch (error) {
    storageAvailable = false;
    mapStatus.textContent = `Could not save this map to the device (${error.message}). Download the JSON before closing this page.`;
    return false;
  }
}

function formatCoordinate(value) {
  return Number(value).toFixed(6);
}

function formatDistance(meters) {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

function formatTimestamp(timestamp) {
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? "Time unknown" : date.toLocaleString();
}

function makePoint({ latitude, longitude, accuracy = null, note = "", source, shoreline = false, timestamp = new Date().toISOString() }) {
  return {
    latitude,
    longitude,
    accuracy: Number.isFinite(accuracy) ? accuracy : null,
    note: note.trim(),
    source,
    shoreline: Boolean(shoreline),
    timestamp,
  };
}

function haversineDistance(a, b) {
  const toRadians = (degrees) => degrees * Math.PI / 180;
  const lat1 = toRadians(a.latitude);
  const lat2 = toRadians(b.latitude);
  const deltaLat = lat2 - lat1;
  const deltaLon = toRadians(b.longitude - a.longitude);
  const haversine = Math.sin(deltaLat / 2) ** 2
    + Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLon / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(Math.min(1, haversine)));
}

function addPoint(point) {
  if (points.length >= MAX_POINTS) {
    mapStatus.textContent = `This local map is full (${MAX_POINTS} points). Download it before removing or replacing any saved data.`;
    return false;
  }
  points.push(point);
  const persisted = persistData();
  render();
  if (persisted) mapStatus.textContent = `${point.source} observation saved on this device.`;
  return true;
}

function createSvgElement(name, attributes) {
  const element = document.createElementNS("http://www.w3.org/2000/svg", name);
  Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, String(value)));
  return element;
}

function drawMap() {
  const trackGroup = document.querySelector("#map-track");
  const markerGroup = document.querySelector("#map-markers");
  const description = document.querySelector("#map-svg-desc");
  const caption = document.querySelector("#map-caption");
  const coordinates = points.filter(hasCoordinates);
  trackGroup.replaceChildren();
  markerGroup.replaceChildren();

  if (coordinates.length === 0) {
    description.textContent = "No coordinate points have been saved yet.";
    caption.textContent = "Save a GPS fix or add known coordinates to make a local sketch.";
    return;
  }

  const centerLatitude = coordinates.reduce((sum, point) => sum + point.latitude, 0) / coordinates.length;
  const centerLongitude = coordinates.reduce((sum, point) => sum + point.longitude, 0) / coordinates.length;
  const latitudeScale = Math.PI / 180 * EARTH_RADIUS_METERS;
  const longitudeScale = latitudeScale * Math.cos(centerLatitude * Math.PI / 180);
  const projected = coordinates.map((point) => ({
    ...point,
    x: (point.longitude - centerLongitude) * longitudeScale,
    y: -(point.latitude - centerLatitude) * latitudeScale,
  }));
  const minX = Math.min(...projected.map((point) => point.x));
  const maxX = Math.max(...projected.map((point) => point.x));
  const minY = Math.min(...projected.map((point) => point.y));
  const maxY = Math.max(...projected.map((point) => point.y));
  const width = Math.max(maxX - minX, 1);
  const height = Math.max(maxY - minY, 1);
  const padding = 44;
  const scale = Math.min((640 - padding * 2) / width, (360 - padding * 2) / height);
  const plotted = projected.map((point) => ({
    ...point,
    x: 320 + (point.x - (minX + maxX) / 2) * scale,
    y: 180 + (point.y - (minY + maxY) / 2) * scale,
  }));

  if (plotted.length > 1) {
    const path = createSvgElement("polyline", {
      class: "track-line",
      points: plotted.map((point) => `${point.x},${point.y}`).join(" "),
    });
    trackGroup.append(path);
  }

  plotted.forEach((point, index) => {
    const marker = point.shoreline
      ? createSvgElement("rect", {
        class: "shore-diamond",
        x: point.x - 7,
        y: point.y - 7,
        width: 14,
        height: 14,
        transform: `rotate(45 ${point.x} ${point.y})`,
      })
      : createSvgElement("circle", {
        class: "point-dot",
        cx: point.x,
        cy: point.y,
        r: 8,
      });
    markerGroup.append(marker);
    const label = createSvgElement("text", {
      class: "point-label",
      x: point.x,
      y: point.y,
    });
    label.textContent = String(index + 1);
    markerGroup.append(label);
  });

  description.textContent = `${plotted.length} saved coordinate points plotted in save order. Diamonds mark shoreline observations; circles mark other points. North is up.`;
  caption.textContent = "Straight segments join observations in save order; gaps are not surveyed coastline.";
}

function renderPointList() {
  pointList.replaceChildren();
  const indexed = points.map((point, index) => ({ point, index })).reverse();
  if (indexed.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty-list";
    empty.textContent = "No observations saved yet.";
    pointList.append(empty);
    return;
  }

  indexed.forEach(({ point, index }) => {
    const item = document.createElement("li");
    const details = document.createElement("div");
    const title = document.createElement("strong");
    const summary = document.createElement("small");
    title.textContent = `${point.source}${point.shoreline ? " · shoreline" : ""}`;
    const locationText = isValidCoordinate(point.latitude, point.longitude)
      ? `${formatCoordinate(point.latitude)}, ${formatCoordinate(point.longitude)}${point.accuracy ? ` · ±${Math.round(point.accuracy)} m` : ""}`
      : "Note only · no coordinates";
    summary.textContent = `${locationText} · ${formatTimestamp(point.timestamp)}${point.note ? ` · ${point.note}` : ""}`;
    details.append(title, summary);

    const removeButton = document.createElement("button");
    removeButton.className = "remove-point";
    removeButton.type = "button";
    removeButton.textContent = "Remove";
    removeButton.setAttribute("aria-label", `Remove ${point.source} observation`);
    removeButton.addEventListener("click", () => {
      points.splice(index, 1);
      persistData();
      render();
      mapStatus.textContent = "Observation removed from this device.";
    });
    item.append(details, removeButton);
    pointList.append(item);
  });
}

function calculatePerimeter() {
  const shoreline = points.filter((point) => point.shoreline && hasCoordinates(point));
  const value = document.querySelector("#metric-perimeter");
  const note = document.querySelector("#perimeter-note");
  if (shoreline.length < 3) {
    value.textContent = "Not available";
    note.textContent = `Add at least 3 trusted shoreline observations; ${shoreline.length} saved. Never walk to collect them.`;
    return;
  }
  const closingGap = haversineDistance(shoreline[shoreline.length - 1], shoreline[0]);
  if (closingGap > 50) {
    value.textContent = "Not a closed loop";
    note.textContent = `Last point is ${formatDistance(closingGap)} from the first. A perimeter estimate needs a closed set; do not walk to close it.`;
    return;
  }
  let perimeter = closingGap;
  for (let index = 1; index < shoreline.length; index += 1) {
    perimeter += haversineDistance(shoreline[index - 1], shoreline[index]);
  }
  value.textContent = `~${formatDistance(perimeter)}`;
  note.textContent = `Rough straight-segment estimate from ${shoreline.length} ordered shoreline points, closed within 50 m. Unsurveyed shore makes this uncertain.`;
}

function getClosedPerimeterMeters() {
  const shoreline = points.filter((point) => point.shoreline && hasCoordinates(point));
  if (shoreline.length < 3 || haversineDistance(shoreline[shoreline.length - 1], shoreline[0]) > 50) return null;
  let perimeter = haversineDistance(shoreline[shoreline.length - 1], shoreline[0]);
  for (let index = 1; index < shoreline.length; index += 1) {
    perimeter += haversineDistance(shoreline[index - 1], shoreline[index]);
  }
  return perimeter;
}

function updateCatalogView() {
  const candidateList = document.querySelector("#candidate-list");
  const identityNote = document.querySelector("#identity-note");
  const clearCatalogButton = document.querySelector("#clear-catalog");
  candidateList.replaceChildren();
  clearCatalogButton.disabled = !catalog;
  if (!catalog || catalog.records.length === 0) {
    identityNote.textContent = "No offline reference catalog has been added.";
    const empty = document.createElement("li");
    empty.textContent = catalog ? "The imported catalog has no records." : "No island candidates to compare.";
    candidateList.append(empty);
    return;
  }

  const origin = currentFix || [...points].reverse().find(hasCoordinates);
  if (!origin) {
    identityNote.textContent = `${catalog.records.length} user-supplied reference ${catalog.records.length === 1 ? "record" : "records"} loaded; save a coordinate or get a GPS fix to compare.`;
    const empty = document.createElement("li");
    empty.textContent = "Add a current or saved coordinate to compare catalog entries.";
    candidateList.append(empty);
    return;
  }

  const localPerimeter = getClosedPerimeterMeters();
  const candidates = catalog.records
    .map((record) => ({ record, distance: haversineDistance(origin, record) }))
    .sort((first, second) => first.distance - second.distance)
    .slice(0, 5);
  identityNote.textContent = `Nearest supplied reference: ${candidates[0].record.islandName}, about ${formatDistance(candidates[0].distance)} from this position. This is not a verified island identification.`;
  candidates.forEach(({ record, distance }) => {
    const item = document.createElement("li");
    const name = document.createElement("strong");
    const details = document.createElement("small");
    const evidence = [`~${formatDistance(distance)} straight-line from saved/current position`];
    if (Number.isFinite(record.perimeterMeters)) {
      evidence.push(localPerimeter === null
        ? `reference perimeter ${formatDistance(record.perimeterMeters)}; local perimeter unavailable`
        : `reference perimeter ${formatDistance(record.perimeterMeters)}; local estimate differs by ${formatDistance(Math.abs(localPerimeter - record.perimeterMeters))}`);
    } else if (localPerimeter !== null) {
      evidence.push(`local rough perimeter ${formatDistance(localPerimeter)}; no reference perimeter supplied`);
    }
    if (record.civilizationName) {
      evidence.push(`~${formatDistance(haversineDistance(origin, {
        latitude: record.civilizationLatitude,
        longitude: record.civilizationLongitude,
      }))} straight-line to ${record.civilizationName}`);
    }
    evidence.push(`Source: ${record.source}`);
    name.textContent = record.islandName;
    details.textContent = evidence.join(" · ");
    item.append(name, details);
    candidateList.append(item);
  });
}

function updateReferenceDistance() {
  const output = document.querySelector("#reference-result");
  if (!reference) {
    output.textContent = "No reference saved. A distance requires a GPS fix or saved coordinate point.";
    return;
  }
  const origin = currentFix || [...points].reverse().find(hasCoordinates);
  if (!origin) {
    output.textContent = `Reference “${reference.name}” saved. Add a GPS fix or coordinate point to estimate distance.`;
    return;
  }
  const source = currentFix ? "current GPS fix" : "most recently saved coordinate point";
  output.textContent = `About ${formatDistance(haversineDistance(origin, reference))} straight-line to “${reference.name}” from the ${source}. Not a safe route or travel distance.`;
}

function updateCoordinateExport() {
  const latestSavedGps = [...points].reverse().find((point) => point.source === "GPS" && hasCoordinates(point));
  latestLocation = currentFix || latestSavedGps || null;
  if (!latestLocation) {
    exportText.value = "";
    exportText.placeholder = "Start GPS or save a GPS point first";
    copyButton.disabled = true;
    downloadPointButton.disabled = true;
    return;
  }
  const timestamp = latestLocation.timestamp || new Date(latestLocation.time).toISOString();
  exportText.value = `Latitude ${formatCoordinate(latestLocation.latitude)}, longitude ${formatCoordinate(latestLocation.longitude)}. Accuracy ${Math.round(latestLocation.accuracy || 0)} m. Time ${formatTimestamp(timestamp)}.`;
  copyButton.disabled = false;
  downloadPointButton.disabled = false;
}

function render() {
  document.querySelector("#point-count").textContent = `${points.length} ${points.length === 1 ? "point" : "points"}`;
  document.querySelector("#metric-points").textContent = String(points.filter(hasCoordinates).length);
  drawMap();
  renderPointList();
  calculatePerimeter();
  updateCoordinateExport();
  updateReferenceDistance();
  updateCatalogView();
}

function updateGpsReadout(fix) {
  currentFix = {
    latitude: fix.coords.latitude,
    longitude: fix.coords.longitude,
    accuracy: fix.coords.accuracy,
    timestamp: new Date(fix.timestamp).toISOString(),
  };
  document.querySelector("#current-latitude").textContent = formatCoordinate(currentFix.latitude);
  document.querySelector("#current-longitude").textContent = formatCoordinate(currentFix.longitude);
  document.querySelector("#current-accuracy").textContent = `±${Math.round(currentFix.accuracy)} m`;
  document.querySelector("#current-time").textContent = formatTimestamp(currentFix.timestamp);
  saveGpsButton.disabled = false;
  setGpsMessage("GPS fix ready. It is not saved or shared until you choose Save this GPS point.", "active");
  render();
}

function onLocationError(error) {
  const messages = {
    1: "Location permission was denied or blocked. Use the location setup steps below to allow this site, then tap Start GPS again.",
    2: "The device could not determine a position. Check Location Services/GPS is on, keep this page open, and retry from a safe place with sky view. Do not move for GPS.",
    3: "No position arrived within 60 seconds. Keep the page open and device awake; retry when safe. You do not need to walk to get a fix.",
  };
  const message = messages[error.code] || `GPS error: ${error.message || "the device could not return a position"}. Check location permissions and retry.`;
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  watchId = null;
  startButton.disabled = false;
  pauseButton.disabled = true;
  stopButton.disabled = !currentFix;
  setGpsMessage(message, "error");
}

function startGps() {
  if (!window.isSecureContext || !navigator.geolocation) {
    setGpsMessage("GPS is unavailable here. Use HTTPS or localhost and a browser/device with location support, or enter trusted coordinates manually.", "error");
    return;
  }
  if (watchId !== null) return;
  setGpsMessage("Requesting location. Keep this page open and the device awake; allow access if prompted. A fix can take up to 60 seconds.", "active");
  try {
    watchId = navigator.geolocation.watchPosition(
      updateGpsReadout,
      onLocationError,
      { enableHighAccuracy: true, maximumAge: 15000, timeout: 60000 },
    );
    startButton.disabled = true;
    pauseButton.disabled = false;
    stopButton.disabled = false;
  } catch (error) {
    watchId = null;
    startButton.disabled = false;
    pauseButton.disabled = true;
    stopButton.disabled = !currentFix;
    setGpsMessage(`Could not start location (${error.message}). Check browser/device location settings, then retry.`, "error");
  }
}

function pauseGps() {
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  watchId = null;
  startButton.disabled = false;
  pauseButton.disabled = true;
  stopButton.disabled = false;
  setGpsMessage(currentFix
    ? "GPS paused. The last fix remains visible; it is still not saved until you choose."
    : "GPS paused. No position has been saved.", "paused");
}

function stopGps() {
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  watchId = null;
  currentFix = null;
  startButton.disabled = false;
  pauseButton.disabled = true;
  stopButton.disabled = true;
  document.querySelector("#current-latitude").textContent = "—";
  document.querySelector("#current-longitude").textContent = "—";
  document.querySelector("#current-accuracy").textContent = "—";
  document.querySelector("#current-time").textContent = "—";
  saveGpsButton.disabled = true;
  setGpsMessage("GPS stopped. Points already saved on this device are unchanged.", "idle");
  render();
}

function downloadFile(filename, content, type) {
  const file = new Blob([content], { type });
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

startButton.addEventListener("click", startGps);
pauseButton.addEventListener("click", pauseGps);
stopButton.addEventListener("click", stopGps);

saveGpsButton.addEventListener("click", () => {
  if (!currentFix) {
    setGpsMessage("There is no current GPS fix to save.", "error");
    return;
  }
  const saved = addPoint(makePoint({
    ...currentFix,
    source: "GPS",
    note: document.querySelector("#gps-note").value,
    shoreline: document.querySelector("#gps-shoreline").checked,
    timestamp: currentFix.timestamp,
  }));
  if (saved) {
    document.querySelector("#gps-note").value = "";
    document.querySelector("#gps-shoreline").checked = false;
  }
});

document.querySelector("#manual-point-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const latitudeInput = document.querySelector("#manual-latitude").value.trim();
  const longitudeInput = document.querySelector("#manual-longitude").value.trim();
  const note = document.querySelector("#manual-note").value.trim();
  const shoreline = document.querySelector("#manual-shoreline").checked;
  if (Boolean(latitudeInput) !== Boolean(longitudeInput)) {
    mapStatus.textContent = "Enter both latitude and longitude, or leave both blank for a note only.";
    return;
  }
  if (!latitudeInput && !note) {
    mapStatus.textContent = "Add coordinates or a note before saving.";
    return;
  }
  if (shoreline && !latitudeInput) {
    mapStatus.textContent = "A shoreline observation needs coordinates.";
    return;
  }

  const latitude = latitudeInput ? Number(latitudeInput) : null;
  const longitude = longitudeInput ? Number(longitudeInput) : null;
  if (latitudeInput && !isValidCoordinate(latitude, longitude)) {
    mapStatus.textContent = "Coordinates must be valid decimal degrees (latitude −90 to 90; longitude −180 to 180).";
    return;
  }
  const point = {
    ...makePoint({
      latitude: latitudeInput ? latitude : 0,
      longitude: longitudeInput ? longitude : 0,
      note,
      source: document.querySelector("#point-source").value,
      shoreline,
    }),
    latitude,
    longitude,
  };
  if (addPoint(point)) event.target.reset();
});

document.querySelector("#reference-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const name = document.querySelector("#reference-name").value.trim();
  const latitude = Number(document.querySelector("#reference-latitude").value);
  const longitude = Number(document.querySelector("#reference-longitude").value);
  if (!name || !isValidCoordinate(latitude, longitude)) {
    referenceResult.textContent = "Enter a place name and valid decimal-degree coordinates.";
    return;
  }
  reference = { name, latitude, longitude };
  persistData();
  updateReferenceDistance();
});

document.querySelector("#catalog-file").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  const status = document.querySelector("#catalog-status");
  if (file.size > MAX_CATALOG_BYTES) {
    status.textContent = `Catalog file is too large. Choose a JSON file smaller than ${MAX_CATALOG_BYTES / 1000} KB.`;
    event.target.value = "";
    return;
  }
  try {
    catalog = parseCatalog(JSON.parse(await file.text()));
    const persisted = persistData();
    status.textContent = `Loaded ${catalog.records.length} user-supplied ${catalog.records.length === 1 ? "record" : "records"} from ${catalog.catalogName}${persisted ? " and saved locally" : " for this page only"}.`;
    render();
  } catch (error) {
    status.textContent = `Catalog not imported: ${error.message}`;
  }
  event.target.value = "";
});

document.querySelector("#clear-catalog").addEventListener("click", () => {
  catalog = null;
  const persisted = persistData();
  document.querySelector("#catalog-status").textContent = persisted
    ? "Imported catalog removed from this device."
    : "Imported catalog removed for this page only; local storage could not be updated.";
  render();
});

copyButton.addEventListener("click", async () => {
  if (!latestLocation) return;
  try {
    await navigator.clipboard.writeText(exportText.value);
    document.querySelector("#copy-status").textContent = "Coordinates copied to the clipboard. This did not send them.";
  } catch (error) {
    exportText.focus();
    exportText.select();
    document.querySelector("#copy-status").textContent = `Clipboard access failed (${error.message}). The coordinates are selected for manual copying; nothing was sent.`;
  }
});

downloadPointButton.addEventListener("click", () => {
  if (!latestLocation) return;
  downloadFile("bob-location.txt", `${exportText.value}\n`, "text/plain;charset=utf-8");
});

document.querySelector("#download-data").addEventListener("click", () => {
  downloadFile("bob-island-field-map.json", JSON.stringify({
    exportedAt: new Date().toISOString(),
    points,
    reference,
    catalog,
    note: "Coordinates are locally recorded observations, not an island identification or a navigation chart.",
  }, null, 2), "application/json;charset=utf-8");
});

document.querySelector("#clear-data").addEventListener("click", () => {
  if (!window.confirm("Remove all locally saved map points, notes, and reference coordinates from this browser? This cannot be undone unless you downloaded a copy.")) return;
  if (storageAvailable) {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (error) {
      mapStatus.textContent = `Could not clear local browser storage (${error.message}).`;
      return;
    }
  }
  points = [];
  reference = null;
  catalog = null;
  document.querySelector("#reference-form").reset();
  document.querySelector("#catalog-status").textContent = "No catalog loaded. Nothing is looked up online.";
  render();
  mapStatus.textContent = storageAvailable
    ? "Saved map points, notes, and reference coordinates cleared from this browser."
    : "Current in-memory observations cleared. Earlier browser data could not be read or verified.";
});

installButtons.forEach((button) => {
  button.addEventListener("click", async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    installButtons.forEach((installButton) => { installButton.hidden = true; });
    document.querySelector("#install-status").textContent = choice.outcome === "accepted"
      ? "App installation started."
      : "Install was dismissed. You can still add this page to your Home Screen from the browser menu.";
  });
});

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
  installButtons.forEach((button) => { button.hidden = false; });
  document.querySelector("#install-status").textContent = "Your browser can install this app using the button.";
});

window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  installButtons.forEach((button) => { button.hidden = true; });
  document.querySelector("#install-status").textContent = "App installed on this device.";
});

window.addEventListener("pagehide", () => {
  if (watchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(watchId);
});

function registerOfflineCache() {
  if (!("serviceWorker" in navigator) || !window.isSecureContext) {
    document.querySelector("#offline-status").textContent = "Offline app caching needs HTTPS or localhost. Saved points still remain local in this browser.";
    return;
  }
  navigator.serviceWorker.register("./service-worker.js")
    .then(() => navigator.serviceWorker.ready)
    .then(() => {
      document.querySelector("#offline-status").textContent = "Offline app cache is installed. This page can reopen without a network connection.";
    })
    .catch((error) => {
      document.querySelector("#offline-status").textContent = `Offline app cache could not be installed (${error.message}). The current page and locally saved points still work.`;
    });
}

loadSavedData();
render();
registerOfflineCache();
