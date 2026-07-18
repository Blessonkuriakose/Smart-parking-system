const express = require('express');
const app = express();
const http = require('http').createServer(app);
const io = require('socket.io')(http);
const path = require('path');
const cors = require('cors');
const fs = require('fs');

app.use(cors());
app.use(express.json());
// SERVE FRONTEND FROM NEW LOCATION
app.use(express.static(path.join(__dirname, '../frontend')));

// --- DATA STORE (SPS Brain) ---

let parkingSlots = Array.from({ length: 12 }, (_, i) => ({
    id: i + 1,
    type: i > 9 ? 'ev' : 'standard',
    status: 'available',
    user: null,
    expiry: null
}));

const vehicleRegistry = {
    'KA01AB1234': { owner: 'John Doe', model: 'Honda City', phone: '9876543210' },
    'KA05XY9876': { owner: 'Alice Smith', model: 'Tesla Model 3', phone: '9123456780' },
    'TN22BQ5555': { owner: 'Robert Brown', model: 'Hyundai Creta', phone: '9988776655' }
};

const evStations = [
    { id: 1, name: 'EcoCharge Hub', distance: '0.5 km', status: 'Available', lat: 12.97, lng: 77.59 },
    { id: 2, name: 'City Power Point', distance: '1.2 km', status: 'Busy', lat: 12.98, lng: 77.60 }
];

const nearbyLots = [
    { id: 101, name: 'MG Road', distance: '0.5 km', available: 15, price: '₹40/hr' },
    { id: 102, name: 'Marine Drive', distance: '1.2 km', available: 8, price: '₹60/hr' },
    { id: 103, name: 'Willington Island Parking Yard', distance: '3.5 km', available: 50, price: '₹20/hr' },
    { id: 104, name: 'Public Parking Area', distance: '0.9 km', available: 25, price: '₹10/hr' }
];

// Logs & Violations
let activityLogs = [];
let violations = [
    { id: 1, type: 'Overstay', slotId: 4, plate: 'KA01AB1234', time: '10:30 AM', status: 'Active' },
    { id: 2, type: 'Wrong Slot', slotId: 11, plate: 'TN22BQ5555', time: '11:15 AM', status: 'Resolved' }
];

// AI Prediction Data (Mock Hourly Occupancy %)
const predictionData = {
    hours: ['08:00', '10:00', '12:00', '14:00', '16:00', '18:00', '20:00'],
    occupancy: [30, 65, 90, 85, 50, 95, 70]
};

// --- USERS STORE (File Based Persistence) ---
const DATA_FILE = path.join(__dirname, 'data', 'users.json');

// Ensure data directory exists
if (!fs.existsSync(path.dirname(DATA_FILE))) {
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
}

function loadUsers() {
    try {
        if (fs.existsSync(DATA_FILE)) {
            const data = fs.readFileSync(DATA_FILE, 'utf8');
            return JSON.parse(data);
        }
    } catch (err) {
        console.error("Error loading users:", err);
    }
    return [
        { id: 1, name: 'Admin User', email: 'admin@sps.com', plate: 'ADMIN01', password: 'admin', role: 'admin' },
        { id: 2, name: 'Demo User', email: 'user@example.com', plate: 'KA01AB1234', phone: '9876543210', model: 'Honda City', password: 'password', role: 'user' }
    ];
}

function saveUsers(users) {
    try {
        fs.writeFileSync(DATA_FILE, JSON.stringify(users, null, 2));
    } catch (err) {
        console.error("Error saving users:", err);
    }
}

let users = loadUsers();
// Save immediately if file didn't exist to persist default users
if (!fs.existsSync(DATA_FILE)) {
    saveUsers(users);
}

// --- ROUTES ---

// 0. Auth & Users
app.post('/api/auth/register', (req, res) => {
    const { name, email, plate, phone, model, password } = req.body;
    if (users.find(u => u.email === email)) {
        return res.status(400).json({ success: false, message: 'Email already exists' });
    }
    const newUser = {
        id: users.length + 1,
        name,
        email,
        plate,
        phone,
        model,
        password, // In production, hash this!
        role: 'user'
    };
    users.push(newUser);
    saveUsers(users); // PERSIST
    res.json({ success: true, user: newUser });
});

app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body;
    const user = users.find(u => u.email === email && u.password === password);
    if (user) {
        res.json({ success: true, user });
    } else {
        res.json({ success: false, message: 'Invalid credentials' });
    }
});

app.get('/api/admin/users', (req, res) => res.json(users));

// 1. Core Parking
app.get('/api/slots', (req, res) => res.json(parkingSlots));

app.post('/api/book', (req, res) => {
    // Intro-reserve handled in confirm for simplicity in V3
    res.json({ success: true, message: 'Proceed to payment' });
});

app.post('/api/confirm-payment', (req, res) => {
    // Standardize to array
    let { slotIds, userId, plate } = req.body;

    if (!slotIds) return res.json({ success: false, message: "No slots selected" });

    // tailored for the string "A1,A2" or array
    const idsToBook = Array.isArray(slotIds) ? slotIds : slotIds.split(',');
    const booked = [];

    idsToBook.forEach(idStr => {
        // Mock logic: Our mock slots are 1-12. 
        // The new UI sends "A1", "A2". 
        // We need to map these to our mock backend IDs or just update the Mock backend to accept string IDs.
        // Looking at server.js, parkingSlots are objects with numeric IDs 1-12.
        // The new UI generates "A1", "B1" etc. 
        // OPTION: We should dynamically create/expand the backend slots to match the requested ID if it doesn't exist, OR strictly map.
        // Given this is a prototype, let's Find OR Create the slot in the backend memory.

        let slot = parkingSlots.find(s => s.id == idStr);
        if (!slot) {
            // Create dynamic slot for the demo if it doesn't exist (Handling A1, B2 etc.)
            slot = { id: idStr, type: 'standard', status: 'available', user: null, expiry: null };
            parkingSlots.push(slot);
        }

        if (slot.status === 'available') {
            slot.status = 'reserved';
            slot.user = userId;
            slot.expiry = Date.now() + 60000;
            booked.push(idStr);
        }
    });

    if (booked.length > 0) {
        // Log Entry (Grouped)
        activityLogs.unshift({
            id: Date.now(),
            action: 'ENTRY',
            slotId: booked.join(', '),
            user: userId,
            time: new Date().toLocaleTimeString()
        });

        io.emit('slot_update', parkingSlots);
        io.emit('log_update', activityLogs[0]);
        res.json({ success: true, booked });
    } else {
        res.json({ success: false, message: "Slots not available" });
    }
});

// 2. Advanced Features
app.get('/api/ev-stations', (req, res) => res.json(evStations));
app.get('/api/nearby-lots', (req, res) => res.json(nearbyLots));

app.post('/api/scan-plate', (req, res) => {
    const rawPlate = req.body.plate;
    if (!rawPlate) return res.json({ success: false });

    // Normalize: Remove non-alphanumeric, Uppercase
    const search = rawPlate.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    console.log(`[SCAN] Search: ${search}`);

    // Filter matches (PARTIAL MATCH)
    const matches = users.filter(u => {
        if (!u.plate) return false;
        const p = u.plate.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
        return p.includes(search);
    });

    if (matches.length > 0) {
        // Return array of found vehicles
        const results = matches.map(u => ({
            owner: u.name,
            plate: u.plate,
            model: u.model || 'Unknown Model',
            phone: u.phone || 'Unknown Phone'
        }));
        res.json({ success: true, data: results }); // NOTE: data is now an array
    } else {
        res.json({ success: false });
    }
});

// 3. Admin & AI
app.get('/api/admin/stats', (req, res) => {
    res.json({
        total: parkingSlots.length,
        occupied: parkingSlots.filter(s => s.status !== 'available').length,
        revenue: activityLogs.length * 50, // Mock revenue (₹50 avg)
        violations: violations.length
    });
});

app.get('/api/admin/logs', (req, res) => res.json(activityLogs));
app.get('/api/admin/violations', (req, res) => res.json(violations));
app.get('/api/ai/predictions', (req, res) => res.json(predictionData));

app.post('/api/admin/reset', (req, res) => {
    const slot = parkingSlots.find(s => s.id === req.body.slotId);
    if (slot) {
        slot.status = 'available';
        slot.user = null;

        // Log Exit
        const log = {
            id: Date.now(),
            action: 'EXIT',
            slotId: slot.id,
            time: new Date().toLocaleTimeString()
        };
        activityLogs.unshift(log);

        io.emit('slot_update', parkingSlots);
        io.emit('log_update', log);
        res.json({ success: true });
    }
});

// Socket
io.on('connection', (socket) => {
    socket.emit('slot_update', parkingSlots);
});

http.listen(3000, () => console.log('SPS V3 Brain Active on Port 3000'));
