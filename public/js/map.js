// public/js/map.js
// Interactive Map Module for SIREN Kabupaten Demak
// Integrates Google Maps API (AIzaSyCyhRYSklF6pnYBmtg2BJp4oCi_Ux3_Esg)
// Features:
// 1. Full KML Road Network Layer (ruas_jalan.geojson) with SDI condition colors (Baik, Sedang, Rusak Ringan, Rusak Berat)
// 2. Interactive road click with survey details, pavement type, and SIREN multi-year budget allocation
// 3. Smooth greedy scroll zoom without Ctrl key, multi-layer map types (Roadmap, Satellite, Hybrid, Terrain)
// 4. Floating Map Legend & Layer Controls (Toggle Lines, Toggle Pins, Condition Filter)
// 5. 14 Kecamatan boundary polygons with synchronized filtering
// 6. Department-colored markers (Bina Marga: Blue, SDA BK: Green, Cipta Karya: Purple, Tata Ruang: Amber)

let googleMap = null;
let internalMap = null;
let currentInfoWindow = null;
let kecamatanPolygons = [];
let internalKecamatanPolygons = [];
let projectMarkers = [];
let internalProjectMarkers = [];
let activePolygon = null;
let pendingProjectsList = [];

// Road Network state
let cachedRoadsGeoJson = null;
let activeKecamatanFilter = 'all';
let activeRoadConditionFilter = 'all'; // 'all', 'rusak', 'mantap'
let showRoadsLayer = true;
let showMarkersLayer = true;

// Kabupaten Demak geographic center
const DEMAK_CENTER = { lat: -6.8944, lng: 110.6385 };

// Bidang Colors & Metadata
const BIDANG_META = {
  "Bina Marga": {
    color: "#2563eb", // Royal Blue
    label: "BM",
    namaLengkap: "Bidang Bina Marga (Jalan & Jembatan)"
  },
  "SDA BK": {
    color: "#059669", // Emerald Green
    label: "SDA",
    namaLengkap: "Bidang Sumber Daya Air & Bina Konstruksi"
  },
  "Cipta Karya": {
    color: "#7c3aed", // Violet / Purple
    label: "CK",
    namaLengkap: "Bidang Cipta Karya (Gedung & Sanitasi)"
  },
  "Tata Ruang": {
    color: "#d97706", // Amber / Gold
    label: "TR",
    namaLengkap: "Bidang Tata Ruang & Pertanahan"
  }
};

// Road Condition Visual Theme (Based on official SDI standard)
const KONDISI_META = {
  "Baik": {
    label: "Baik (Mantap)",
    color: "#10b981", // Emerald Green
    zIndex: 2,
    badgeBg: "background:#d1fae5; color:#065f46; border:1px solid #a7f3d0;"
  },
  "Sedang": {
    label: "Sedang (Mantap)",
    color: "#f59e0b", // Amber / Yellow
    zIndex: 3,
    badgeBg: "background:#fef3c7; color:#92400e; border:1px solid #fde68a;"
  },
  "Rusak Ringan": {
    label: "Rusak Ringan (Tidak Mantap)",
    color: "#f97316", // Orange
    zIndex: 4,
    badgeBg: "background:#ffedd5; color:#9a3412; border:1px solid #fed7aa;"
  },
  "Rusak Berat": {
    label: "Rusak Berat (Tidak Mantap)",
    color: "#ef4444", // Red
    zIndex: 5,
    badgeBg: "background:#fee2e2; color:#991b1b; border:1px solid #fecaca;"
  }
};

// Cached Pin Icons to prevent repeated SVG rendering
const PIN_ICONS_CACHE = {};

function getMarkerIcon(bidang) {
  const b = BIDANG_META[bidang] ? bidang : "Bina Marga";
  if (PIN_ICONS_CACHE[b]) return PIN_ICONS_CACHE[b];

  const meta = BIDANG_META[b];
  const color = meta.color;
  const label = meta.label;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="38" viewBox="0 0 30 38">
    <ellipse cx="15" cy="36" rx="6" ry="2" fill="rgba(0,0,0,0.35)"/>
    <path d="M15 1C7.82 1 2 6.82 2 14c0 10.2 13 22 13 22s13-11.8 13-22C28 6.82 22.18 1 15 1z" fill="${color}" stroke="#ffffff" stroke-width="2"/>
    <circle cx="15" cy="13" r="8" fill="#ffffff"/>
    <text x="15" y="16.5" font-family="'Inter', system-ui, sans-serif" font-size="8" font-weight="900" fill="${color}" text-anchor="middle">${label}</text>
  </svg>`;

  const iconObj = {
    url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg),
    scaledSize: new google.maps.Size(30, 38),
    anchor: new google.maps.Point(15, 36)
  };

  PIN_ICONS_CACHE[b] = iconObj;
  return iconObj;
}

// ==========================================
// 1. GOOGLE MAPS INITIALIZATION
// ==========================================
function initGoogleMap(containerId = 'googleMap') {
  const mapElement = document.getElementById(containerId);
  if (!mapElement) return;

  if (typeof google === 'undefined' || !google.maps) {
    console.warn("Google Maps API belum termuat. Menjalankan visualisasi fallback...");
    initFallbackVectorMap(containerId);
    return;
  }

  try {
    const isInternal = containerId === 'internalMap';
    const targetMap = new google.maps.Map(mapElement, {
      center: DEMAK_CENTER,
      zoom: 11,
      minZoom: 9,
      maxZoom: 19,
      gestureHandling: 'greedy', // Direct scroll zoom without Ctrl!
      zoomControl: true,
      zoomControlOptions: {
        position: google.maps.ControlPosition.RIGHT_BOTTOM
      },
      mapTypeControl: true,
      mapTypeControlOptions: {
        position: google.maps.ControlPosition.TOP_LEFT,
        style: google.maps.MapTypeControlStyle.HORIZONTAL_BAR,
        mapTypeIds: [
          google.maps.MapTypeId.ROADMAP,
          google.maps.MapTypeId.SATELLITE,
          google.maps.MapTypeId.HYBRID,
          google.maps.MapTypeId.TERRAIN
        ]
      },
      mapTypeId: google.maps.MapTypeId.ROADMAP,
      scaleControl: true,
      streetViewControl: false,
      fullscreenControl: true
    });

    if (isInternal) {
      internalMap = targetMap;
    } else {
      googleMap = targetMap;
    }

    if (!currentInfoWindow) {
      currentInfoWindow = new google.maps.InfoWindow();
    }

    // Render Polygons for 14 Kecamatan
    renderKecamatanPolygons(targetMap, isInternal);

    // Load and Apply KML Road Network GeoJSON
    loadRoadNetworkLayer(targetMap);

    // Add Floating Road Legend & Layer Controller
    addRoadLegendControl(targetMap, containerId);

    // Close InfoWindow on empty map click
    targetMap.addListener('click', () => {
      if (currentInfoWindow) currentInfoWindow.close();
    });

    // Render markers immediately if data is already loaded
    const initialProjects = (pendingProjectsList && pendingProjectsList.length > 0)
      ? pendingProjectsList
      : (window.SIREN_DATA && window.SIREN_DATA.pekerjaan ? window.SIREN_DATA.pekerjaan : []);

    if (initialProjects && initialProjects.length > 0) {
      updateMapMarkers(initialProjects);
    }

    console.log(`[Google Maps] Inisialisasi peta (${containerId}) berhasil (Road Network KML, Greedy Zoom & Multi-Layer Aktif).`);
  } catch (err) {
    console.error(`Gagal menginisialisasi Google Maps (${containerId}):`, err);
    initFallbackVectorMap(containerId);
  }
}

// ==========================================
// 2. KML ROAD NETWORK LAYER (SDI CONDITIONS)
// ==========================================
async function loadRoadNetworkLayer(targetMap) {
  if (!targetMap) return;

  try {
    if (!cachedRoadsGeoJson) {
      const res = await fetch('/data/ruas_jalan.geojson');
      if (!res.ok) throw new Error(`HTTP error ${res.status}`);
      cachedRoadsGeoJson = await res.json();
      console.log(`[Road Network] GeoJSON loaded: ${cachedRoadsGeoJson.features.length} segments.`);
    }

    // Add GeoJSON to the map data layer
    targetMap.data.addGeoJson(cachedRoadsGeoJson);

    // Apply condition-based road styling
    applyRoadDataStyle(targetMap);

    // Setup interactive events on road lines
    targetMap.data.addListener('mouseover', (event) => {
      targetMap.data.overrideStyle(event.feature, {
        strokeWeight: 7,
        strokeOpacity: 1.0,
        zIndex: 10
      });
    });

    targetMap.data.addListener('mouseout', (event) => {
      targetMap.data.revertStyle();
    });

    targetMap.data.addListener('click', (event) => {
      openRoadSegmentPopup(targetMap, event.feature, event.latLng);
    });

  } catch (err) {
    console.warn("[Road Network] Gagal memuat layer ruas jalan:", err.message);
  }
}

function applyRoadDataStyle(targetMap) {
  if (!targetMap) return;

  targetMap.data.setStyle((feature) => {
    if (!showRoadsLayer) {
      return { visible: false };
    }

    const kondisi = feature.getProperty('kondisi') || 'Baik';
    const kec = (feature.getProperty('kecamatan') || '').toLowerCase();
    const meta = KONDISI_META[kondisi] || KONDISI_META["Baik"];

    // Condition filter (all, rusak, mantap)
    if (activeRoadConditionFilter === 'rusak') {
      if (kondisi !== 'Rusak Ringan' && kondisi !== 'Rusak Berat') {
        return { visible: false };
      }
    } else if (activeRoadConditionFilter === 'mantap') {
      if (kondisi !== 'Baik' && kondisi !== 'Sedang') {
        return { visible: false };
      }
    }

    // Kecamatan filter
    let isMatchKec = true;
    if (activeKecamatanFilter !== 'all') {
      isMatchKec = kec.includes(activeKecamatanFilter.toLowerCase());
    }

    return {
      visible: true,
      strokeColor: meta.color,
      strokeWeight: isMatchKec ? 4.5 : 2.0,
      strokeOpacity: isMatchKec ? 0.90 : 0.25,
      zIndex: isMatchKec ? meta.zIndex : 1
    };
  });
}

function refreshAllRoadLayers() {
  if (googleMap) applyRoadDataStyle(googleMap);
  if (internalMap) applyRoadDataStyle(internalMap);
}

// Open road segment InfoWindow
function openRoadSegmentPopup(targetMap, feature, position) {
  if (!currentInfoWindow) currentInfoWindow = new google.maps.InfoWindow();

  const namaSegmen = feature.getProperty('nama_segmen') || '';
  const namaRuas = feature.getProperty('nama_ruas') || '';
  const noRuas = feature.getProperty('no_ruas');
  const sta = feature.getProperty('sta') || '';
  const kondisi = feature.getProperty('kondisi') || 'Baik';
  const sdi = feature.getProperty('nilai_sdi') || '-';
  const perkerasan = feature.getProperty('perkerasan') || '-';
  const penanganan = feature.getProperty('penanganan') || '-';
  const kec = feature.getProperty('kecamatan') || '-';
  const foto = feature.getProperty('foto') || [];

  const meta = KONDISI_META[kondisi] || KONDISI_META["Baik"];

  // Find corresponding SIREN planning project
  const allProjects = (window.SIREN_DATA && window.SIREN_DATA.pekerjaan) ? window.SIREN_DATA.pekerjaan : [];
  const sirenProject = allProjects.find(p => p.no_ruas === noRuas || (p.ruas && p.ruas.toLowerCase() === namaRuas.toLowerCase()));

  let planningInfoHtml = '';
  if (sirenProject) {
    const formattedBudget = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(sirenProject.kebutuhan_anggaran || 0);
    const prioritasLabel = sirenProject.kelompok_prioritas || `Prioritas ${sirenProject.prioritas || '-'}`;
    const targetThn = sirenProject.tahun_pelaksanaan || '-';

    planningInfoHtml = `
      <div style="margin-top: 8px; background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 7px 9px;">
        <div style="font-size: 10px; font-weight: 800; color: #166534; text-transform: uppercase; margin-bottom: 3px;">
          Rencana Penanganan SIREN (ASB 2026):
        </div>
        <div style="display: flex; justify-content: space-between; font-size: 11px; margin-bottom: 2px;">
          <span style="color: #475569;">Kebutuhan Rekonstruksi:</span>
          <b style="color: #1e3a8a; font-family: monospace;">${formattedBudget}</b>
        </div>
        <div style="display: flex; justify-content: space-between; font-size: 11px;">
          <span style="color: #475569;">Prioritas & Target TA:</span>
          <b>${prioritasLabel} • ${targetThn}</b>
        </div>
        <button onclick="window.viewProjectDetail('${sirenProject.id}')" style="margin-top: 6px; width: 100%; background: #1e3a8a; color: #ffffff; border: none; padding: 5px 8px; font-size: 11px; font-weight: 700; border-radius: 6px; cursor: pointer;">
          Buka Rincian Perencanaan Ruas &rarr;
        </button>
      </div>
    `;
  }

  let photoHtml = '';
  if (foto && foto.length > 0) {
    photoHtml = `
      <div style="margin-top: 8px;">
        <span style="font-size: 10px; font-weight: 700; color: #64748b; text-transform: uppercase;">Foto Survei Lapangan:</span>
        <div style="display: flex; gap: 6px; margin-top: 4px; overflow-x: auto; padding-bottom: 4px;">
          ${foto.map(url => `
            <a href="${url}" target="_blank" title="Klik untuk perbesar">
              <img src="${url}" style="width: 90px; height: 60px; object-fit: cover; border-radius: 6px; border: 1px solid #cbd5e1;" onerror="this.style.display='none'"/>
            </a>
          `).join('')}
        </div>
      </div>
    `;
  }

  const content = `
    <div style="max-width: 330px; font-family: 'Inter', system-ui, sans-serif; padding: 4px; color: #0f172a;">
      <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; gap: 6px;">
        <span style="font-size: 11px; font-weight: 800; color: #1e3a8a;">
          ${noRuas ? `Ruas #${noRuas}` : 'Ruas Jalan'}
        </span>
        <span style="font-size: 10px; font-weight: 800; padding: 2px 7px; border-radius: 9999px; ${meta.badgeBg}">
          ● ${meta.label}
        </span>
      </div>

      <h4 style="margin: 0 0 4px 0; font-size: 13px; font-weight: 800; color: #0f172a; line-height: 1.3;">
        ${namaRuas || namaSegmen}
      </h4>
      <div style="font-size: 11px; color: #475569; margin-bottom: 6px; line-height: 1.4;">
        <b>STA:</b> <span style="font-family: monospace; font-weight: 600;">${sta}</span><br>
        <b>Kecamatan:</b> <span>${kec}</span><br>
        <b>SDI:</b> <span>${sdi}</span> • <b>Perkerasan:</b> <span>${perkerasan}</span>
      </div>

      ${planningInfoHtml}
      ${photoHtml}
    </div>
  `;

  currentInfoWindow.setContent(content);
  currentInfoWindow.setPosition(position);
  currentInfoWindow.open(targetMap);
}

// Focus on a specific road from the table/list
function focusRuasOnMap(noRuas) {
  const targetMap = googleMap || internalMap;
  if (!targetMap) return;

  const targetNo = parseInt(noRuas, 10);
  let foundFeature = null;
  const bounds = new google.maps.LatLngBounds();
  let pointCount = 0;

  targetMap.data.forEach((feature) => {
    if (feature.getProperty('no_ruas') === targetNo) {
      if (!foundFeature) foundFeature = feature;
      const geom = feature.getGeometry();
      if (geom.getType() === 'LineString') {
        geom.forEachLatLng((latLng) => {
          bounds.extend(latLng);
          pointCount++;
        });
      }
    }
  });

  if (pointCount > 0) {
    targetMap.fitBounds(bounds);
    // Smoothly zoom in slightly if single point
    if (targetMap.getZoom() > 16) targetMap.setZoom(16);

    // Open popup at center of bounds
    const center = bounds.getCenter();
    if (foundFeature) {
      openRoadSegmentPopup(targetMap, foundFeature, center);
    }

    // Scroll smoothly to map container if needed
    const mapEl = document.getElementById('mapSection') || document.getElementById('googleMap');
    if (mapEl) {
      mapEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  } else {
    // If not found in line string, focus marker
    focusProjectOnMap(`BM-RUAS-${String(noRuas).padStart(3, '0')}`);
  }
}

// ==========================================
// 3. FLOATING MAP CONTROLS & LEGENDA
// ==========================================
function addRoadLegendControl(targetMap, containerId) {
  const controlDiv = document.createElement('div');
  controlDiv.style.margin = '12px';
  controlDiv.style.zIndex = '5';

  controlDiv.innerHTML = `
    <div style="background: rgba(255, 255, 255, 0.96); backdrop-filter: blur(8px); border-radius: 14px; box-shadow: 0 10px 25px -5px rgba(0,0,0,0.18), 0 8px 10px -6px rgba(0,0,0,0.1); border: 1px solid #cbd5e1; padding: 10px 12px; font-family: 'Inter', system-ui, sans-serif; font-size: 11px; color: #0f172a; max-width: 260px;">
      
      <!-- Title & Toggle minimize -->
      <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; border-bottom: 1px solid #f1f5f9; padding-bottom: 6px;">
        <span style="font-weight: 800; font-size: 11px; color: #1e3a8a; text-transform: uppercase; letter-spacing: 0.04em;">
          Kondisi Jalan (SDI)
        </span>
        <span style="font-size: 10px; color: #64748b; font-weight: 600;">909,58 km</span>
      </div>

      <!-- Legend items -->
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 4px; margin-bottom: 8px;">
        <div style="display: flex; align-items: center; gap: 5px;">
          <span style="width: 14px; height: 4px; background: #10b981; border-radius: 2px;"></span>
          <span style="font-size: 10.5px;">Baik (403 km)</span>
        </div>
        <div style="display: flex; align-items: center; gap: 5px;">
          <span style="width: 14px; height: 4px; background: #f59e0b; border-radius: 2px;"></span>
          <span style="font-size: 10.5px;">Sedang (360 km)</span>
        </div>
        <div style="display: flex; align-items: center; gap: 5px;">
          <span style="width: 14px; height: 4px; background: #f97316; border-radius: 2px;"></span>
          <span style="font-size: 10.5px; font-weight: 600; color: #c2410c;">Rusak Rgn (87 km)</span>
        </div>
        <div style="display: flex; align-items: center; gap: 5px;">
          <span style="width: 14px; height: 4px; background: #ef4444; border-radius: 2px;"></span>
          <span style="font-size: 10.5px; font-weight: 700; color: #b91c1c;">Rusak Brt (59 km)</span>
        </div>
      </div>

      <!-- Filter Kondisi Buttons -->
      <div style="display: flex; gap: 4px; margin-bottom: 8px;">
        <button id="${containerId}_btnFilterAll" onclick="window.setRoadConditionFilter('all')" style="flex: 1; padding: 3px 6px; font-size: 10px; font-weight: 700; border-radius: 6px; border: 1px solid #2563eb; background: #2563eb; color: #ffffff; cursor: pointer;">
          Semua
        </button>
        <button id="${containerId}_btnFilterRusak" onclick="window.setRoadConditionFilter('rusak')" style="flex: 1; padding: 3px 6px; font-size: 10px; font-weight: 700; border-radius: 6px; border: 1px solid #cbd5e1; background: #ffffff; color: #b91c1c; cursor: pointer;">
          Rusak (TM)
        </button>
        <button id="${containerId}_btnFilterMantap" onclick="window.setRoadConditionFilter('mantap')" style="flex: 1; padding: 3px 6px; font-size: 10px; font-weight: 700; border-radius: 6px; border: 1px solid #cbd5e1; background: #ffffff; color: #047857; cursor: pointer;">
          Mantap
        </button>
      </div>

      <!-- Layer Checkboxes -->
      <div style="display: flex; flex-direction: column; gap: 4px; padding-top: 6px; border-top: 1px solid #f1f5f9; font-size: 10.5px;">
        <label style="display: flex; align-items: center; gap: 6px; cursor: pointer;">
          <input type="checkbox" id="${containerId}_chkRoads" checked onchange="window.toggleRoadsLayer(this.checked)" style="accent-color: #2563eb;"/>
          <span>Garis Jaringan Jalan (KML)</span>
        </label>
        <label style="display: flex; align-items: center; gap: 6px; cursor: pointer;">
          <input type="checkbox" id="${containerId}_chkPins" checked onchange="window.toggleMarkersLayer(this.checked)" style="accent-color: #2563eb;"/>
          <span>Titik Penanganan (Pin Bidang)</span>
        </label>
      </div>

    </div>
  `;

  targetMap.controls[google.maps.ControlPosition.RIGHT_TOP].push(controlDiv);
}

// Condition filter toggle
function setRoadConditionFilter(filter) {
  activeRoadConditionFilter = filter;
  refreshAllRoadLayers();

  // Update button active states
  ['googleMap', 'internalMap'].forEach(cid => {
    const btnAll = document.getElementById(`${cid}_btnFilterAll`);
    const btnRusak = document.getElementById(`${cid}_btnFilterRusak`);
    const btnMantap = document.getElementById(`${cid}_btnFilterMantap`);
    if (!btnAll || !btnRusak || !btnMantap) return;

    btnAll.style.background = filter === 'all' ? '#2563eb' : '#ffffff';
    btnAll.style.color = filter === 'all' ? '#ffffff' : '#475569';
    btnAll.style.borderColor = filter === 'all' ? '#2563eb' : '#cbd5e1';

    btnRusak.style.background = filter === 'rusak' ? '#ef4444' : '#ffffff';
    btnRusak.style.color = filter === 'rusak' ? '#ffffff' : '#b91c1c';
    btnRusak.style.borderColor = filter === 'rusak' ? '#ef4444' : '#cbd5e1';

    btnMantap.style.background = filter === 'mantap' ? '#10b981' : '#ffffff';
    btnMantap.style.color = filter === 'mantap' ? '#ffffff' : '#047857';
    btnMantap.style.borderColor = filter === 'mantap' ? '#10b981' : '#cbd5e1';
  });
}

function toggleRoadsLayer(show) {
  showRoadsLayer = show;
  refreshAllRoadLayers();
}

function toggleMarkersLayer(show) {
  showMarkersLayer = show;
  projectMarkers.forEach(m => m.setVisible(show));
  internalProjectMarkers.forEach(m => m.setVisible(show));
}

// ==========================================
// 4. KECAMATAN POLYGONS (14 KECAMATAN)
// ==========================================
function renderKecamatanPolygons(targetMap = null, isInternal = false) {
  const mapToUse = targetMap || googleMap;
  if (!mapToUse || !window.SIREN_DATA || !window.SIREN_DATA.kecamatan) return;

  const currentPolyList = isInternal ? internalKecamatanPolygons : kecamatanPolygons;
  currentPolyList.forEach(p => p.setMap(null));
  if (isInternal) internalKecamatanPolygons = [];
  else kecamatanPolygons = [];

  const kecamatanList = window.SIREN_DATA.kecamatan;

  kecamatanList.forEach(kec => {
    if (!kec.polygon || !kec.polygon.length) return;

    const path = kec.polygon.map(coord => ({ lat: Number(coord[0]), lng: Number(coord[1]) }));

    const polygon = new google.maps.Polygon({
      paths: path,
      strokeColor: kec.warna || "#1e40af",
      strokeOpacity: 0.75,
      strokeWeight: 1.5,
      fillColor: kec.warna || "#3b82f6",
      fillOpacity: 0.10,
      map: mapToUse,
      zIndex: 1
    });

    polygon.kecamatanData = kec;

    polygon.addListener('click', () => {
      focusKecamatan(kec.nama, polygon);
    });

    if (isInternal) {
      internalKecamatanPolygons.push(polygon);
    } else {
      kecamatanPolygons.push(polygon);
    }
  });
}

// Focus on a specific Kecamatan and highlight its boundary & roads
function focusKecamatan(namaKecamatan, polygonObj = null, triggerCallback = true) {
  if (!namaKecamatan) return;

  activeKecamatanFilter = namaKecamatan.toLowerCase();
  refreshAllRoadLayers();

  const kec = window.SIREN_DATA.kecamatan.find(k => k.nama.toLowerCase() === namaKecamatan.toLowerCase());
  if (!kec) return;

  // Reset previously active polygon
  if (activePolygon) {
    activePolygon.setOptions({
      fillOpacity: 0.10,
      strokeWeight: 1.5,
      strokeColor: activePolygon.kecamatanData.warna || "#1e40af"
    });
  }

  // Find active polygon
  if (polygonObj) {
    activePolygon = polygonObj;
  } else {
    activePolygon = kecamatanPolygons.find(p => p.kecamatanData && p.kecamatanData.nama.toLowerCase() === namaKecamatan.toLowerCase());
  }

  if (activePolygon) {
    activePolygon.setOptions({
      fillOpacity: 0.28,
      strokeWeight: 3.5,
      strokeColor: '#f59e0b'
    });
  }

  // Center and Zoom Map to this Kecamatan smoothly
  const targetMap = googleMap || internalMap;
  if (targetMap) {
    targetMap.panTo({ lat: Number(kec.lat), lng: Number(kec.lng) });
    targetMap.setZoom(12);
  }

  if (triggerCallback && typeof window.onKecamatanSelected === 'function') {
    window.onKecamatanSelected(kec.nama);
  }
}

// Reset Map view back to whole Demak
function resetMapToDemak(triggerCallback = true) {
  activeKecamatanFilter = 'all';
  refreshAllRoadLayers();

  if (activePolygon) {
    activePolygon.setOptions({
      fillOpacity: 0.10,
      strokeWeight: 1.5,
      strokeColor: activePolygon.kecamatanData.warna || "#1e40af"
    });
    activePolygon = null;
  }

  [googleMap, internalMap].forEach(m => {
    if (m) {
      m.panTo(DEMAK_CENTER);
      m.setZoom(11);
    }
  });

  if (triggerCallback && typeof window.onKecamatanReset === 'function') {
    window.onKecamatanReset();
  }
}

// ==========================================
// 5. PROJECT MARKER PINS (FAST & COLOR-CODED)
// ==========================================
function updateMapMarkers(projects) {
  pendingProjectsList = projects || [];

  if (!googleMap && !internalMap) {
    updateFallbackMarkers(projects);
    return;
  }

  // Clear existing markers
  projectMarkers.forEach(m => m.setMap(null));
  projectMarkers = [];
  internalProjectMarkers.forEach(m => m.setMap(null));
  internalProjectMarkers = [];

  if (!projects || !projects.length) return;

  const mapsToUpdate = [];
  if (googleMap) mapsToUpdate.push({ map: googleMap, list: projectMarkers });
  if (internalMap) mapsToUpdate.push({ map: internalMap, list: internalProjectMarkers });

  mapsToUpdate.forEach(({ map, list }) => {
    projects.forEach((proj, index) => {
      if (!proj.lat || !proj.lng) return;

      const latNum = Number(proj.lat);
      const lngNum = Number(proj.lng);
      if (isNaN(latNum) || isNaN(lngNum)) return;

      const icon = getMarkerIcon(proj.bidang);

      const marker = new google.maps.Marker({
        position: { lat: latNum, lng: lngNum },
        map: map,
        visible: showMarkersLayer,
        title: `${proj.nama_pekerjaan} (${proj.bidang})`,
        icon: icon,
        zIndex: 100 + index
      });

      marker.projectData = proj;

      marker.addListener('click', () => {
        openMarkerPopup(map, marker, proj);
      });

      list.push(marker);
    });
  });
}

// Open InfoWindow Popup on Marker Click
function openMarkerPopup(targetMap, marker, proj) {
  if (!currentInfoWindow) currentInfoWindow = new google.maps.InfoWindow();

  const meta = BIDANG_META[proj.bidang] || BIDANG_META["Bina Marga"];
  const formattedBudget = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(proj.kebutuhan_anggaran || 0);

  const activeYear = window.currentYearFilter || 'Semua';
  let yearBudgetInfo = '';
  if (activeYear !== 'Semua' && proj.anggaran_tahun && proj.anggaran_tahun[activeYear]) {
    const yVal = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(proj.anggaran_tahun[activeYear]);
    yearBudgetInfo = `
      <div style="margin-top: 6px; background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 6px; padding: 6px; font-size: 11px; color: #1e40af;">
        Alokasi TA ${activeYear}: <b>${yVal}</b>
      </div>
    `;
  }

  // Extra info for road projects
  let roadExtra = '';
  if (proj.bidang === 'Bina Marga') {
    const kmStr = proj.panjang_total_km ? `${proj.panjang_total_km.toFixed(2)} km` : '-';
    const mantapStr = proj.kemantapan !== undefined ? `${(proj.kemantapan * 100).toFixed(1)}%` : '-';
    const prioritasLabel = proj.kelompok_prioritas || `Prioritas ${proj.prioritas || 2}`;
    roadExtra = `
      <div style="margin-top: 4px; font-size: 11px; color: #475569;">
        <b>Panjang:</b> ${kmStr} • <b>Kemantapan:</b> ${mantapStr}<br>
        <b>Kelompok:</b> <span style="font-weight: 700; color: #1e40af;">${prioritasLabel}</span> • <b>Target TA:</b> ${proj.tahun_pelaksanaan || '-'}
      </div>
    `;
  }

  const content = `
    <div style="max-width: 320px; font-family: 'Inter', system-ui, sans-serif; padding: 4px; color: #0f172a;">
      <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px;">
        <span style="background: ${meta.color}; color: #ffffff; font-size: 10px; font-weight: 800; padding: 2px 8px; border-radius: 9999px; text-transform: uppercase;">
          ${proj.bidang}
        </span>
        <span style="font-size: 11px; color: #64748b; font-weight: 700;">
          Prioritas ${proj.prioritas || 2}
        </span>
      </div>
      <h4 style="margin: 0 0 6px 0; font-size: 13px; font-weight: 800; color: #0f172a; line-height: 1.35;">
        ${proj.nama_pekerjaan}
      </h4>
      <p style="margin: 0 0 4px 0; font-size: 11px; color: #475569; line-height: 1.4;">
        <b>Kecamatan:</b> <span style="color: #0f172a; font-weight: 600;">${proj.kecamatan || '-'}</span><br>
        <b>Ruas / Lokasi:</b> <span style="color: #0f172a; font-weight: 500;">${proj.ruas || '-'}</span>
      </p>
      ${roadExtra}
      <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 6px 8px; font-size: 11px; margin-top: 6px;">
        <span style="color: #64748b; font-size: 10px; font-weight: 600; text-transform: uppercase;">Total Kebutuhan Anggaran:</span><br>
        <b style="color: #1e40af; font-size: 13px; font-family: monospace;">${formattedBudget}</b>
      </div>
      ${yearBudgetInfo}
      <div style="display: flex; gap: 6px; margin-top: 8px;">
        <button onclick="window.viewProjectDetail('${proj.id}')" style="flex: 2; background: #2563eb; color: #ffffff; border: none; padding: 7px 10px; font-size: 11px; font-weight: 700; border-radius: 6px; cursor: pointer;">
          Detail Perencanaan &rarr;
        </button>
        ${proj.no_ruas ? `
          <button onclick="window.focusRuasOnMap(${proj.no_ruas})" style="flex: 1; background: #eff6ff; color: #1e40af; border: 1px solid #bfdbfe; padding: 7px 8px; font-size: 11px; font-weight: 700; border-radius: 6px; cursor: pointer;">
            Garis Ruas
          </button>
        ` : ''}
      </div>
    </div>
  `;

  currentInfoWindow.setContent(content);
  currentInfoWindow.open(targetMap, marker);
}

// Center map to a specific project
function focusProjectOnMap(projectId) {
  const targetMap = googleMap || internalMap;
  const markerList = targetMap === googleMap ? projectMarkers : internalProjectMarkers;
  const marker = markerList.find(m => m.projectData && m.projectData.id === projectId);
  if (marker && targetMap) {
    targetMap.panTo(marker.getPosition());
    targetMap.setZoom(15);
    openMarkerPopup(targetMap, marker, marker.projectData);
  }
}

// ==========================================
// 6. FALLBACK VECTOR MAP (IF OFFLINE)
// ==========================================
function initFallbackVectorMap(containerId) {
  const container = document.getElementById(containerId);
  if (!container) return;

  const kecList = window.SIREN_DATA ? window.SIREN_DATA.kecamatan : [];

  container.innerHTML = `
    <div style="width: 100%; height: 100%; background: #f8fafc; color: #0f172a; display: flex; flex-direction: column; border-radius: 1rem; overflow: hidden; position: relative; border: 1px solid #e2e8f0;">
      <div style="padding: 12px 16px; background: #ffffff; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid #e2e8f0;">
        <div style="display: flex; align-items: center; gap: 8px;">
          <span style="display: inline-block; width: 10px; height: 10px; border-radius: 50%; background: #2563eb;"></span>
          <span style="font-weight: 700; font-size: 13px; color: #0f172a;">Peta Perencanaan Wilayah Kabupaten Demak</span>
        </div>
        <div style="font-size: 11px; color: #64748b;">14 Kecamatan • 251 Ruas Jalan Kabupaten</div>
      </div>
      <div style="flex: 1; padding: 16px; overflow-y: auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 12px; align-content: start;">
        ${kecList.map(k => `
          <div onclick="window.onKecamatanSelected('${k.nama}')" style="background: #ffffff; border: 1px solid #cbd5e1; border-radius: 10px; padding: 12px; cursor: pointer; transition: all 0.2s;" onmouseover="this.style.borderColor='#2563eb'; this.style.backgroundColor='#eff6ff'" onmouseout="this.style.borderColor='#cbd5e1'; this.style.backgroundColor='#ffffff'">
            <div style="font-weight: 800; font-size: 13px; color: #1e3a8a; margin-bottom: 4px;">Kec. ${k.nama}</div>
            <div style="font-size: 11px; color: #64748b;">Ibukota: ${k.ibu_kota}</div>
            <div style="font-size: 11px; color: #2563eb; font-weight: 600; margin-top: 6px;">Luas: ${k.luas_km2} km²</div>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

function updateFallbackMarkers(projects) {
  // Handled by fallback cards
}

// Global Exports
window.initGoogleMap = initGoogleMap;
window.renderKecamatanPolygons = renderKecamatanPolygons;
window.focusKecamatan = focusKecamatan;
window.resetMapToDemak = resetMapToDemak;
window.updateMapMarkers = updateMapMarkers;
window.focusProjectOnMap = focusProjectOnMap;
window.focusRuasOnMap = focusRuasOnMap;
window.setRoadConditionFilter = setRoadConditionFilter;
window.toggleRoadsLayer = toggleRoadsLayer;
window.toggleMarkersLayer = toggleMarkersLayer;
