const socket = io();
const user = JSON.parse(localStorage.getItem('user')) || { name: 'Guest' };
document.getElementById('user-name').innerText = user.name;

// --- Tab Switching ---
function switchTab(tabId) {
    // Hide all
    document.querySelectorAll('.view-section').forEach(el => el.classList.add('hidden'));
    document.querySelectorAll('.menu-item').forEach(el => el.classList.remove('active'));

    // Show active
    const activeView = document.getElementById(`view-${tabId}`);
    if (activeView) activeView.classList.remove('hidden');

    // Highlight menu
    // Added 'nearby' to the map (assuming it is the 3rd item in HTML sidebar)
    const map = { 'parking': 0, 'ev': 1, 'nearby': 2, 'scan': 3, 'bookings': 4 };

    // Safety check as requested
    const menuItems = document.querySelectorAll('.menu-item');
    const index = map[tabId];

    if (menuItems[index]) {
        menuItems[index].classList.add('active');
    } else {
        console.warn(`Menu item not found for tab: ${tabId}`);
    }

    // Load data if needed
    if (tabId === 'ev') loadEVStations();
    if (tabId === 'nearby') loadNearby();
}

// --- Nearby Parking (Leaflet + OSM) ---
let nearbyMap;
let nearbyMarkers = [];

function initNearbyMap() {
    if (nearbyMap) return;
    nearbyMap = L.map('nearby-map').setView([9.9312, 76.2673], 13);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors'
    }).addTo(nearbyMap);

    fetchNearbyParking(9.9312, 76.2673);
}

async function searchNearbyCity() {
    const query = document.getElementById('nearby-city-search').value;
    if (!query) return alert('Please enter a city or area');

    try {
        const res = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json`);
        const data = await res.json();

        if (data.length > 0) {
            const { lat, lon } = data[0];
            nearbyMap.setView([lat, lon], 14); // Zoom in slightly more for areas
            fetchNearbyParking(lat, lon);
        } else {
            alert('Location not found!');
        }
    } catch (err) {
        console.error(err);
        alert('Error searching location');
    }
}

function getDirections(destLat, destLon) {
    if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(pos => {
            const { latitude, longitude } = pos.coords;
            window.open(`https://www.google.com/maps/dir/?api=1&origin=${latitude},${longitude}&destination=${destLat},${destLon}`, '_blank');
        }, () => {
            // Fallback if location denied: just open destination
            window.open(`https://www.google.com/maps/dir/?api=1&destination=${destLat},${destLon}`, '_blank');
        });
    } else {
        window.open(`https://www.google.com/maps/dir/?api=1&destination=${destLat},${destLon}`, '_blank');
    }
}

async function fetchNearbyParking(lat, lon) {
    const list = document.getElementById('nearby-list');
    list.innerHTML = 'Finding nearest slots...';

    // Clear markers
    nearbyMarkers.forEach(m => nearbyMap.removeLayer(m));
    nearbyMarkers = [];

    // Overpass Query: nodes and ways (buildings/areas) tagged as parking
    const query = `
        [out:json];
        (
          node["amenity"="parking"](around:3000, ${lat}, ${lon});
          way["amenity"="parking"](around:3000, ${lat}, ${lon});
        );
        out center;
    `;

    try {
        const res = await fetch(`https://overpass-api.de/api/interpreter?data=${encodeURIComponent(query)}`);
        const data = await res.json();
        const lots = data.elements;

        list.innerHTML = '';
        if (lots.length === 0) {
            list.innerHTML = '<p>No parking found nearby.</p>';
            return;
        }

        lots.forEach(lot => {
            // "center" is used for ways, "lat"/"lon" for nodes
            const lLat = lot.lat || lot.center.lat;
            const lLon = lot.lon || lot.center.lon;
            const name = lot.tags.name || 'Public Parking';
            const fee = lot.tags.fee === 'yes' ? 'Paid' : 'Free/Unknown';

            // Markers with Directions
            const marker = L.marker([lLat, lLon]).addTo(nearbyMap)
                .bindPopup(`
                    <b>${name}</b><br>${fee}<br>${lot.tags.access || 'Public'}
                    <br><button onclick="getDirections(${lLat}, ${lLon})" style="margin-top:5px; padding:2px 8px; cursor:pointer;">Get Directions ↗</button>
                `);
            nearbyMarkers.push(marker);

            // Add Card
            const card = document.createElement('div');
            card.className = 'card';
            card.innerHTML = `
                <div style="display:flex; justify-content:space-between;">
                    <h3>${name}</h3>
                    <span style="color:var(--primary); font-weight:bold;">${fee}</span>
                </div>
                <p style="color:var(--text-muted)">${lot.tags.access || 'Public Access'}</p>
                <div style="margin-top:1rem;">
                    <span class="btn btn-outline" style="font-size:0.8rem; padding: 0.4rem;">${lot.tags.capacity || '?'} Capacity</span>
                </div>
                <div style="display:flex; gap:0.5rem; margin-top:1rem;">
                    <button class="btn btn-primary" onclick="nearbyMap.setView([${lLat}, ${lLon}], 16)" style="flex:1;">View Map</button>
                    <button class="btn btn-outline" onclick="getDirections(${lLat}, ${lLon})" style="flex:1;">Navigate ↗</button>
                </div>
            `;
            list.appendChild(card);
        });

    } catch (err) {
        console.error(err);
        list.innerText = 'Error fetching parking data';
    }
}

// Init when tab switched
async function loadNearby() {
    setTimeout(initNearbyMap, 200);
}

// --- High Fidelity Booking Logic ---

const locationsData = [
    { name: "Kottayam Railway Parking", dist: "4.2 km", rate: 20, avail: 15, img: "https://placehold.co/600x400/10B981/ffffff?text=Railway+Station" },
    { name: "Lulu Mall Parking", dist: "8.5 km", rate: 40, avail: 120, img: "https://placehold.co/600x400/3B82F6/ffffff?text=Lulu+Mall" },
    { name: "Medical College Ground", dist: "6.1 km", rate: 10, avail: 45, img: "https://placehold.co/600x400/EF4444/ffffff?text=Medical+College" },
    { name: "KSRTC Bus Stand", dist: "2.8 km", rate: 15, avail: 8, img: "https://placehold.co/600x400/F59E0B/ffffff?text=Bus+Stand" },
    { name: "Private Stand", dist: "1.2 km", rate: 25, avail: 5, img: "https://placehold.co/600x400/6B7280/ffffff?text=Private+Stand" }
];

let selectedSlots = new Set();
let currentRate = 20;

function initDashboard() {
    renderLocations();
    renderMockGrid();
    populateSearchSuggestions();

    // Set default Filters
    if (document.getElementById('start-time')) document.getElementById('start-time').value = "10:00";
    if (document.getElementById('end-time')) document.getElementById('end-time').value = "12:00";
}

function populateSearchSuggestions() {
    const datalist = document.getElementById('location-suggestions');
    if (!datalist) return;

    datalist.innerHTML = locationsData.map(loc => `<option value="${loc.name}">`).join('');
}

function renderLocations(filterText = '') {
    const container = document.getElementById('location-scroll');
    if (!container) return;

    const filtered = locationsData.filter(loc =>
        loc.name.toLowerCase().includes(filterText.toLowerCase())
    );

    if (filtered.length === 0) {
        container.innerHTML = '<p style="padding:1rem; color:#666">No locations found.</p>';
        return;
    }

    container.innerHTML = filtered.map((loc, index) => `
        <div class="loc-card ${index === 0 ? 'active' : ''}" onclick="selectLocation(this, '${loc.name}', ${loc.rate})">
            <img src="${loc.img}" alt="${loc.name}">
            <h4>${loc.name}</h4>
            <div class="meta">
                <span>📍 ${loc.dist}</span>
                <span class="rate">₹${loc.rate}/hr</span>
            </div>
            <div style="display:flex; gap:0.5rem; margin-top:0.5rem;">
                <div class="status-badge" style="background: ${loc.avail > 10 ? '#10B981' : (loc.avail > 0 ? '#F59E0B' : '#EF4444')}; flex:1; margin:0;">
                    ${loc.avail > 0 ? `${loc.avail} Slots` : 'Full'}
                </div>
                <button class="status-badge" style="background:#3B82F6; color:white; border:none; cursor:pointer;" onclick="event.stopPropagation(); openDirections('${loc.name}')">
                    Navigate ↗
                </button>
            </div>
        </div>
    `).join('');

    // Select first by default if filtering
    if (filterText && filtered.length > 0) {
        currentRate = filtered[0].rate;
        updateFooter();
    }
}

let searchTimeout;

function filterLocations() {
    const query = document.getElementById('location-global-search').value;

    // Clear timeout for debouncing
    clearTimeout(searchTimeout);

    // 1. Local Filter (Predefined)
    renderLocations(query);

    // 2. Map-based suggestions (Real-world Kerala)
    if (query.length > 2) {
        searchTimeout = setTimeout(() => searchKeralaPlaces(query), 500);
    } else {
        hideSuggestions();
    }
}

async function searchKeralaPlaces(query) {
    const datalist = document.getElementById('location-suggestions');
    if (!datalist) return;

    try {
        // Query limited to Kerala, India
        const res = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}+Kerala+India&format=json&limit=5`);
        const data = await res.json();

        datalist.innerHTML = '';
        if (data.length > 0) {
            data.forEach(place => {
                const opt = document.createElement('option');
                opt.value = place.display_name;
                // Store coords in data attributes for the oninput/onchange handling
                opt.dataset.lat = place.lat;
                opt.dataset.lon = place.lon;
                datalist.appendChild(opt);
            });
        }
    } catch (err) {
        console.error("Geocoding error:", err);
    }
}

function handleSearchChange(e) {
    const val = e.target.value;
    const opts = document.getElementById('location-suggestions').childNodes;

    for (let i = 0; i < opts.length; i++) {
        if (opts[i].value === val) {
            // User selected an API suggestion
            const lat = opts[i].dataset.lat;
            const lon = opts[i].dataset.lon;
            const name = val.split(',')[0]; // Short name

            addDynamicLocation(name, lat, lon);
            break;
        }
    }
}

function addDynamicLocation(name, lat, lon) {
    // Check if already exists in locationsData
    const exists = locationsData.find(l => l.name === name);
    if (!exists) {
        const newLoc = {
            name: name,
            dist: "Nearby Area",
            rate: 20, // Default dynamic rate
            avail: Math.floor(Math.random() * 50) + 10,
            img: `https://placehold.co/600x400/3B82F6/ffffff?text=${encodeURIComponent(name)}+Parking`,
            lat: lat,
            lon: lon,
            isDynamic: true
        };
        locationsData.unshift(newLoc); // Add to top
    }
    renderLocations();
}

function selectLocation(card, name, rate) {
    document.querySelectorAll('.loc-card').forEach(c => c.classList.remove('active'));
    card.classList.add('active');

    currentRate = rate;
    selectedSlots.clear();
    renderMockGrid();
    updateFooter();
}

function openDirections(locationName) {
    const loc = locationsData.find(l => l.name === locationName);
    let url;
    if (loc && loc.lat && loc.lon) {
        url = `https://www.google.com/maps/dir/?api=1&destination=${loc.lat},${loc.lon}`;
    } else {
        url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(locationName)}+Kerala`;
    }
    window.open(url, '_blank');
}

function hideSuggestions() {
    const datalist = document.getElementById('location-suggestions');
    if (datalist) datalist.innerHTML = '';
}

function renderMockGrid() {
    const grid = document.getElementById('parking-grid');
    if (!grid) return;

    let container = document.querySelector('.parking-grid-container');
    if (!container) {
        container = document.createElement('div');
        container.className = 'parking-grid-container';
        grid.parentNode.replaceChild(container, grid);
        container.id = 'parking-grid';
    }

    container.innerHTML = '';
    const activeLoc = document.querySelector('.loc-card.active h4')?.innerText || "";
    const bookedLocal = JSON.parse(localStorage.getItem('bookedSlots') || '[]');

    // Extended Grid: A to J
    const rows = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
    const cols = 10;

    rows.forEach(rowLabel => {
        const row = document.createElement('div');
        row.className = 'parking-row';
        row.innerHTML = `<div class="row-label">${rowLabel}</div>`;
        const slotsDiv = document.createElement('div');
        slotsDiv.className = 'row-slots';

        for (let i = 1; i <= cols; i++) {
            const slotId = `${rowLabel}${i}`;
            const isBookedLocally = bookedLocal.includes(`${activeLoc}:${slotId}`);

            // Random Status for mock feel, but prioritize persistent "booked"
            const isReserved = Math.random() < 0.1;
            const isOccupied = Math.random() < 0.2;

            let status = 'available';
            if (isReserved) status = 'reserved';
            if (isOccupied || isBookedLocally) status = 'occupied';

            const div = document.createElement('div');
            let classes = `slot ${status}`;
            if (selectedSlots.has(slotId)) classes += ' selected';

            div.className = classes;
            div.innerText = i;

            // If it's the user's booked slot, maybe give it a special badge or color?
            // For now, "occupied" satisfies the requirement of "not available".
            if (isBookedLocally) {
                div.style.background = "#6B7280"; // Muted gray
                div.title = "Your Booked Slot";
            }

            if (status === 'available') {
                div.onclick = () => toggleSlot(slotId);
            }
            slotsDiv.appendChild(div);
        }
        row.appendChild(slotsDiv);
        container.appendChild(row);
    });
}

function toggleSlot(id) {
    if (selectedSlots.has(id)) {
        selectedSlots.delete(id);
    } else {
        selectedSlots.add(id);
    }
    renderMockGrid();
    updateFooter();
}

function getDuration() {
    const start = document.getElementById('start-time')?.value || "10:00";
    const end = document.getElementById('end-time')?.value || "12:00";

    const [sh, sm] = start.split(':').map(Number);
    const [eh, em] = end.split(':').map(Number);

    let duration = (eh + em / 60) - (sh + sm / 60);
    if (duration <= 0) duration += 24; // Handle Next Day crossing roughly

    return Math.max(1, Math.ceil(duration)); // Min 1 hour
}

function updateFooter() {
    const footer = document.getElementById('booking-footer');
    if (selectedSlots.size === 0) {
        footer.classList.add('hidden');
        return;
    }
    footer.classList.remove('hidden');

    const duration = getDuration();
    const price = selectedSlots.size * currentRate * duration;

    document.getElementById('selected-slot-display').innerText = Array.from(selectedSlots).join(', ');
    document.getElementById('price-display').innerHTML = `₹${price} <small style="font-size:0.8rem; font-weight:normal;">(${duration}h x ₹${currentRate})</small>`;

    // Updates button text
    const btn = footer.querySelector('button');
    btn.innerText = `Pay ₹${price} Now`;
}

function updateTimeDisplay() {
    const s = document.getElementById('start-time').value;
    const e = document.getElementById('end-time').value;

    const to12h = (time) => {
        let [h, m] = time.split(':');
        h = parseInt(h);
        const ampm = h >= 12 ? 'PM' : 'AM';
        h = h % 12 || 12;
        return `${h}:${m} ${ampm}`;
    };

    document.getElementById('display-start-time').innerText = to12h(s);
    document.getElementById('display-end-time').innerText = to12h(e);
    updateFooter();
}

function proceedToPayment() {
    const priceText = document.getElementById('price-display').innerText;
    // Extract number from "₹80 (2h x ₹20)"
    const priceMatch = priceText.match(/₹(\d+)/);
    const amount = priceMatch ? priceMatch[1] : 0;

    const slots = Array.from(selectedSlots).join(',');
    const location = document.querySelector('.loc-card.active h4')?.innerText || "Unknown";
    const start = document.getElementById('start-time').value;
    const end = document.getElementById('end-time').value;
    const duration = getDuration();

    window.location.href = `payment-gateway.html?slot=${slots}&location=${encodeURIComponent(location)}&start=${start}&end=${end}&amount=${amount}&hours=${duration}`;
}

// Init
setTimeout(initDashboard, 100);

// --- EV Stations (Leaflet + OSM) ---
let map;
let markers = [];

function initMap() {
    if (map) return;
    // Default to Kochi, India
    map = L.map('ev-map').setView([9.9312, 76.2673], 13);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);

    // Load initial stations near default
    fetchStations(9.9312, 76.2673);
}

async function searchCity() {
    const city = document.getElementById('ev-city-search').value;
    if (!city) return alert('Please enter a city name');

    try {
        const res = await fetch(`https://nominatim.openstreetmap.org/search?city=${city}&format=json`);
        const data = await res.json();

        if (data.length > 0) {
            const { lat, lon } = data[0];
            map.setView([lat, lon], 13);
            fetchStations(lat, lon);
        } else {
            alert('City not found!');
        }
    } catch (err) {
        console.error(err);
        alert('Error searching city');
    }
}

function findNearMe() {
    if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(pos => {
            const { latitude, longitude } = pos.coords;
            map.setView([latitude, longitude], 13);
            fetchStations(latitude, longitude);
        }, () => alert('Location access denied'));
    } else {
        alert('Geolocation not supported');
    }
}

async function fetchStations(lat, lon) {
    const list = document.getElementById('ev-list');
    list.innerHTML = 'Loading nearby stations...';

    // Clear existing markers
    markers.forEach(m => map.removeLayer(m));
    markers = [];

    // Overpass API Query for charging stations
    const query = `
        [out:json];
        node["amenity"="charging_station"](around:5000, ${lat}, ${lon});
        out;
    `;

    try {
        const res = await fetch(`https://overpass-api.de/api/interpreter?data=${encodeURIComponent(query)}`);
        const data = await res.json();
        const stations = data.elements;

        list.innerHTML = '';

        if (stations.length === 0) {
            list.innerHTML = '<p>No charging stations found nearby.</p>';
            return;
        }

        stations.forEach(st => {
            // Add Marker
            const marker = L.marker([st.lat, st.lon]).addTo(map)
                .bindPopup(`<b>${st.tags.name || 'EV Station'}</b><br>${st.tags.operator || 'Unknown Operator'}`);
            markers.push(marker);

            // Add Card
            const card = document.createElement('div');
            card.className = 'card';
            card.innerHTML = `
                <h3>${st.tags.name || 'Charging Point'}</h3>
                <p style="color:var(--text-muted)">${st.tags.operator || 'Public Station'}</p>
                <p style="font-size:0.8rem; margin-top:0.5rem">Lat: ${st.lat.toFixed(4)}, Lng: ${st.lon.toFixed(4)}</p>
                <button class="btn btn-primary" style="margin-top:0.5rem; width:100%" 
                    onclick="map.setView([${st.lat}, ${st.lon}], 16)">View on Map</button>
            `;
            list.appendChild(card);
        });

    } catch (err) {
        console.error(err);
        list.innerText = 'Failed to load stations from OpenStreetMap.';
    }
}

async function loadEVStations() {
    // Just ensure map is init
    setTimeout(initMap, 200); // Small delay to ensure container is visible
}

// --- Number Plate Scanner ---
async function scanPlate() {
    const plate = document.getElementById('plate-input').value;
    if (!plate) return alert('Enter a plate number (or part of it)');

    try {
        const res = await fetch('/api/scan-plate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ plate })
        });
        const result = await res.json();
        const container = document.getElementById('scan-result');
        const singleView = document.getElementById('scan-single-result');
        const multiView = document.getElementById('scan-multi-result');

        if (result.success && result.data.length > 0) {
            container.style.display = 'block';

            if (result.data.length === 1) {
                // Show Single
                const car = result.data[0];
                singleView.style.display = 'block';
                multiView.innerHTML = ''; // Clear multi

                document.getElementById('res-plate').innerText = car.plate;
                document.getElementById('res-owner').innerText = car.owner;
                document.getElementById('res-model').innerText = car.model;
                document.getElementById('res-phone').innerText = car.phone;
                document.getElementById('res-call-btn').href = `tel:${car.phone}`;
            } else {
                // Show Multiple
                singleView.style.display = 'none';
                multiView.innerHTML = '';

                result.data.forEach(car => {
                    const card = document.createElement('div');
                    card.className = 'card';
                    card.style.padding = '1rem';
                    card.innerHTML = `
                        <h3 style="margin-bottom:0.5rem">${car.plate}</h3>
                        <p><strong>Owner:</strong> ${car.owner}</p>
                        <p><strong>Model:</strong> ${car.model}</p>
                        <a href="tel:${car.phone}" class="btn btn-outline" style="display:block; margin-top:0.5rem; text-align:center;">📞 Call</a>
                    `;
                    multiView.appendChild(card);
                });
            }
        } else {
            alert('No matching vehicles found.');
            container.style.display = 'none';
        }
    } catch (err) {
        console.error(err);
        alert('Error scanning');
    }
}

// --- Notifications ---
const notifPanel = document.getElementById('notif-panel');
const notifList = document.getElementById('notif-list');
const notifBadge = document.getElementById('notif-badge');
let notifCount = 0;

function toggleNotif() {
    notifPanel.classList.toggle('hidden');
    // Reset count
    notifCount = 0;
    notifBadge.style.display = 'none';
}

socket.on('notification', (data) => {
    // 1. Toast Alert
    // alert(data.message); // Simple alert, or we could make a custom toast

    // 2. Add to list
    if (notifList.children[0]?.innerText === 'No new notifications') {
        notifList.innerHTML = '';
    }

    const item = document.createElement('div');
    item.style.padding = '1rem';
    item.style.borderBottom = '1px solid #f3f4f6';
    item.style.fontSize = '0.9rem';
    item.style.background = data.type === 'alert' ? '#FEF2F2' : 'white';
    item.innerHTML = `${data.message} <br><small style="color:#aaa">${new Date().toLocaleTimeString()}</small>`;

    notifList.prepend(item);

    // 3. Update Badge
    notifCount++;
    notifBadge.innerText = notifCount;
    notifBadge.style.display = 'block';
});

function logout() {
    localStorage.removeItem('user');
    window.location.href = 'index.html';
}
