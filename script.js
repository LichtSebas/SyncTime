/**
 * SyncTime Pro - Core Logic (Advanced Version)
 */

// --- Constants ---
// --- Constants ---
const DAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const ATOMIC_MINUTES = 5; // Base precision
const BASE_SLOTS_PER_HOUR = 60 / ATOMIC_MINUTES; // 12 slots/h
const TOTAL_BASE_SLOTS = 24 * BASE_SLOTS_PER_HOUR; // 288 per day

// --- State ---
let users = [];
let isDragging = false;
let currentBrush = 'available'; 
let SQL = null;
let selectedUserIds = []; 
let currentGranularity = 20; // Default view in minutes

// --- Initialization ---
document.addEventListener('DOMContentLoaded', async () => {
    await initSQLite();
    initGrid();
    loadFromLocalStorage();
    setupEventListeners();
    setupDragAndDrop();
    
    if (users.length === 0) {
        addUserInternal("Mi Horario", "⭐");
    } else {
        selectUser(users[0].id);
    }
});

async function initSQLite() {
    try {
        const config = {
            locateFile: file => `https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.8.0/${file}`
        };
        SQL = await initSqlJs(config);
        console.log("SQLite ready");
    } catch (err) {
        console.error("SQLite failed to load:", err);
    }
}

function setupEventListeners() {
    const grid = document.getElementById('scheduleGrid');
    
    grid.addEventListener('mousedown', (e) => {
        if (selectedUserIds.length !== 1) return; // Solo una persona seleccionada para editar
        const slot = e.target.closest('.slot');
        if (slot) {
            isDragging = true;
            handleSlotAction(slot);
        }
    });

    window.addEventListener('mousemove', (e) => {
        if (!isDragging || selectedUserIds.length !== 1) return;
        const slot = e.target.closest('.slot');
        if (slot) handleSlotAction(slot);
    });

    window.addEventListener('mouseup', () => {
        if (isDragging) {
            isDragging = false;
            saveToLocalStorage();
        }
    });

    document.getElementById('sleepStart').addEventListener('change', updateGridUI);
    document.getElementById('sleepEnd').addEventListener('change', updateGridUI);
}

function changeGranularity(val) {
    currentGranularity = parseInt(val);
    initGrid();
    updateGridUI();
}

// --- Grid Operations ---

function initGrid() {
    const grid = document.getElementById('scheduleGrid');
    grid.innerHTML = '';

    const slotsPerRow = 60 / currentGranularity;
    const totalVisibleSlots = 24 * slotsPerRow;

    // Header Row
    grid.appendChild(createCell('Hora', 'header-cell'));
    DAYS.forEach(day => grid.appendChild(createCell(day, 'header-cell')));

    // Rows for each visible slot
    for (let s = 0; s < totalVisibleSlots; s++) {
        const totalMinutes = s * currentGranularity;
        const hour = Math.floor(totalMinutes / 60);
        const min = totalMinutes % 60;
        const timeStr = `${hour.toString().padStart(2, '0')}:${min.toString().padStart(2, '0')}`;
        
        // Show labels only at :00 or if granularity is 1h
        grid.appendChild(createCell(min === 0 ? timeStr : '', 'time-cell'));

        for (let d = 0; d < 7; d++) {
            const slot = document.createElement('div');
            slot.className = 'grid-cell slot';
            slot.dataset.day = d;
            slot.dataset.visibleIdx = s;
            grid.appendChild(slot);
        }
    }
}

function createCell(text, className) {
    const cell = document.createElement('div');
    cell.className = `grid-cell ${className}`;
    cell.innerText = text;
    return cell;
}

function handleSlotAction(slot) {
    if (selectedUserIds.length !== 1) return; 
    
    const day = parseInt(slot.dataset.day);
    const vIdx = parseInt(slot.dataset.visibleIdx);
    
    // Map visible slot to range of atomic slots
    const minsPerVisible = currentGranularity;
    const atomicSlotsPerVisible = minsPerVisible / ATOMIC_MINUTES;
    const startAtomic = vIdx * atomicSlotsPerVisible;
    const endAtomic = startAtomic + atomicSlotsPerVisible;

    const hour = Math.floor((vIdx * currentGranularity) / 60);
    if (isSleepTime(hour)) return;

    const user = users.find(u => u.id === selectedUserIds[0]);
    if (!user) return;

    let newStatus = 0;
    if (currentBrush === 'available') newStatus = 1;
    else if (currentBrush === 'busy') newStatus = 2;

    for (let i = startAtomic; i < endAtomic; i++) {
        if (i < TOTAL_BASE_SLOTS) user.schedule[day][i] = newStatus;
    }

    updateGridUI();
}

function updateGridUI() {
    const slots = document.querySelectorAll('.slot');
    const isComparing = selectedUserIds.length > 1;
    const comparingUsers = users.filter(u => selectedUserIds.includes(u.id));
    const activeUser = users.find(u => u.id === selectedUserIds[0]);

    const atomicPerVisible = currentGranularity / ATOMIC_MINUTES;

    slots.forEach(slot => {
        const day = parseInt(slot.dataset.day);
        const vIdx = parseInt(slot.dataset.visibleIdx);
        const hour = Math.floor((vIdx * currentGranularity) / 60);
        
        const startAtomic = vIdx * atomicPerVisible;
        const endAtomic = startAtomic + atomicPerVisible;

        slot.className = 'grid-cell slot';
        slot.innerText = '';

        if (isSleepTime(hour)) {
            slot.classList.add('sleep');
            return;
        }

        if (isComparing) {
            // Aggregated Comparison
            let availInBlock = 0;
            comparingUsers.forEach(u => {
                let userIsBusy = false;
                for (let i = startAtomic; i < endAtomic; i++) {
                    if (u.schedule[day][i] === 2) userIsBusy = true;
                }
                if (!userIsBusy) availInBlock++;
            });

            if (availInBlock === comparingUsers.length) {
                slot.classList.add('available');
            } else if (availInBlock > 0) {
                slot.classList.add('conflict');
                slot.innerText = availInBlock;
            } else {
                slot.classList.add('busy');
            }
        } else {
            if (activeUser) {
                // Aggregated status for this block
                let hasBusy = false;
                let hasAvail = false;
                for (let i = startAtomic; i < endAtomic; i++) {
                    if (activeUser.schedule[day][i] === 2) hasBusy = true;
                    if (activeUser.schedule[day][i] === 1) hasAvail = true;
                }

                if (hasBusy) slot.classList.add('busy');
                else if (hasAvail) slot.classList.add('available');
            }
        }
    });

    updateResultsText();
}

function isSleepTime(hour) {
    const start = parseInt(document.getElementById('sleepStart').value);
    const end = parseInt(document.getElementById('sleepEnd').value);
    return start < end ? (hour >= start && hour < end) : (hour >= start || hour < end);
}

// --- Tools ---

function setBrush(type) {
    currentBrush = type;
    document.querySelectorAll('.brush-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.type === type);
    });
}

function addCustomBlock() {
    const title = document.getElementById('eventTitle').value.trim() || "Bloque";
    const startVal = document.getElementById('eventStart').value;
    const endVal = document.getElementById('eventEnd').value;
    
    if (selectedUserIds.length !== 1) {
        alert("Selecciona a una sola persona para añadirle un bloque.");
        return;
    }
    const user = users.find(u => u.id === selectedUserIds[0]);
    if (!user) return;

    // Convert time to slot indices
    const [sH, sM] = startVal.split(':').map(Number);
    const [eH, eM] = endVal.split(':').map(Number);
    
    const startIdx = sH * BASE_SLOTS_PER_HOUR + Math.floor(sM / ATOMIC_MINUTES);
    const endIdx = eH * BASE_SLOTS_PER_HOUR + Math.ceil(eM / ATOMIC_MINUTES);

    const dayInput = document.getElementById('eventDay').value;
    const daysToApply = dayInput === 'todos' ? [0,1,2,3,4,5,6] : [parseInt(dayInput)];

    daysToApply.forEach(d => {
        if (isNaN(d) || d < 0 || d > 6) return;
        for (let i = startIdx; i < endIdx; i++) {
            if (i < TOTAL_BASE_SLOTS) user.schedule[d][i] = 2; // Mark as Busy
        }
    });

    updateGridUI();
    saveToLocalStorage();
    alert(`Bloque '${title}' añadido.`);
}

// --- User Management ---

function openAddUserModal() { document.getElementById('modalOverlay').style.display = 'flex'; }
function closeAddUserModal() { document.getElementById('modalOverlay').style.display = 'none'; }

function addUser() {
    const name = document.getElementById('newUserName').value.trim() || "Usuario";
    const tag = document.getElementById('userTag').value.trim() || "";
    addUserInternal(name, tag);
    closeAddUserModal();
}

function addUserInternal(name, tag) {
    const newUser = {
        id: Date.now().toString(),
        name,
        tag,
        schedule: {}
    };
    for (let d = 0; d < 7; d++) {
        newUser.schedule[d] = Array(TOTAL_BASE_SLOTS).fill(0);
    }
    users.push(newUser);
    saveToLocalStorage();
    renderUserList();
    selectUser(newUser.id);
}

function selectUser(id) {
    const user = users.find(u => u.id === id);
    if (!user) return;
    
    selectedUserIds = [id];
    
    const titleEl = document.getElementById('viewTitle');
    titleEl.innerHTML = `<i data-lucide="user"></i> Horario de ${user.name}`;
    
    const compareBtn = document.getElementById('compareBtn');
    compareBtn.classList.remove('btn-primary');
    compareBtn.classList.add('btn-ghost');
    
    renderUserList();
    updateGridUI();
    lucide.createIcons();
}

function toggleUserSelection(id, e) {
    e.stopPropagation();
    if (selectedUserIds.includes(id)) {
        selectedUserIds = selectedUserIds.filter(uid => uid !== id);
    } else {
        selectedUserIds.push(id);
    }
    
    updateUIForSelection();
    renderUserList();
    updateGridUI();
}

function updateUIForSelection() {
    const titleEl = document.getElementById('viewTitle');
    const compareBtn = document.getElementById('compareBtn');
    
    if (selectedUserIds.length > 1) {
        titleEl.innerHTML = `<i data-lucide="layers"></i> Comparando ${selectedUserIds.length} personas (Edición desactivada)`;
        compareBtn.classList.add('btn-primary');
    } else if (selectedUserIds.length === 1) {
        const user = users.find(u => u.id === selectedUserIds[0]);
        titleEl.innerHTML = `<i data-lucide="user"></i> Editando Horario: ${user.name}`;
        compareBtn.classList.remove('btn-primary');
    } else {
        titleEl.innerHTML = `<i data-lucide="users"></i> Selecciona alguien para ver o editar`;
        compareBtn.classList.remove('btn-primary');
    }
}

function toggleComparison() {
    if (selectedUserIds.length === users.length) {
        selectedUserIds = [users[0].id];
    } else {
        selectedUserIds = users.map(u => u.id);
    }
    
    updateUIForSelection();
    renderUserList();
    updateGridUI();
}

function renderUserList() {
    const list = document.getElementById('userList');
    list.innerHTML = '';
    
    users.forEach(user => {
        const item = document.createElement('div');
        const isSelected = selectedUserIds.includes(user.id);
        const isActive = isSelected && selectedUserIds.length === 1;
        
        item.className = `user-item ${isActive ? 'active' : ''}`;
        
        item.innerHTML = `
            <div style="display: flex; align-items: center; gap: 10px; flex: 1;">
                <input type="checkbox" ${isSelected ? 'checked' : ''} onclick="toggleUserSelection('${user.id}', event)" style="width: 16px; height: 16px; cursor: pointer;">
                <div class="user-info" onclick="selectUser('${user.id}')" style="cursor: pointer; flex: 1;">
                    <span class="user-name">${user.name}</span>
                    <span style="font-size: 0.75rem; color: var(--text-muted);">${user.tag || ''}</span>
                </div>
            </div>
            <div style="display: flex; gap: 4px;">
                <button class="btn btn-ghost btn-sm" style="border:none; padding: 4px;" onclick="editUser('${user.id}', event)" title="Editar">
                    <i data-lucide="edit-3" style="width:14px; height:14px;"></i>
                </button>
                <button class="btn btn-ghost btn-sm" style="border:none; padding: 4px; color: var(--accent);" onclick="removeUser('${user.id}', event)" title="Eliminar">
                    <i data-lucide="trash-2" style="width:14px; height:14px;"></i>
                </button>
            </div>
        `;
        list.appendChild(item);
    });
    lucide.createIcons();
}

function editUser(id, e) {
    e.stopPropagation();
    const user = users.find(u => u.id === id);
    if (!user) return;

    const newName = prompt("Nuevo nombre:", user.name);
    if (newName === null) return;
    const newTag = prompt("Nueva etiqueta/carácter:", user.tag);
    if (newTag === null) return;

    user.name = newName.trim() || user.name;
    user.tag = newTag.trim() || user.tag;
    
    saveToLocalStorage();
    renderUserList();
    if (selectedUserIds.length === 1 && selectedUserIds[0] === id) {
        document.getElementById('viewTitle').innerHTML = `<i data-lucide="user"></i> Horario de ${user.name}`;
    }
}

function removeUser(id, e) {
    e.stopPropagation();
    if (users.length <= 1) return;
    if (!confirm("¿Estás seguro de eliminar este participante?")) return;
    
    users = users.filter(u => u.id !== id);
    if (selectedUserIds.includes(id)) {
        selectUser(users[0].id);
    } else {
        renderUserList();
        updateGridUI();
    }
    saveToLocalStorage();
}

// --- Analysis & Persistence ---

function updateResultsText() {
    const resultsContainer = document.getElementById('resultsText');
    if (selectedUserIds.length < 2) {
        resultsContainer.innerHTML = "<p style='color: var(--text-muted)'>Selecciona al menos dos participantes para comparar.</p>";
        return;
    }

    const comparingUsers = users.filter(u => selectedUserIds.includes(u.id));
    let totalShared = [];
    
    for (let d = 0; d < 7; d++) {
        let currentBlock = null;
        for (let s = 0; s < TOTAL_BASE_SLOTS; s++) {
            const hour = Math.floor(s/BASE_SLOTS_PER_HOUR);
            if (isSleepTime(hour)) continue;

            const availableCount = comparingUsers.filter(u => u.schedule[d][s] !== 2).length;
            
            if (availableCount === comparingUsers.length) {
                if (!currentBlock) currentBlock = { day: d, start: s, end: s + 1 };
                else currentBlock.end = s + 1;
            } else {
                if (currentBlock) {
                    totalShared.push(currentBlock);
                    currentBlock = null;
                }
            }
        }
        if (currentBlock) totalShared.push(currentBlock);
    }

    let html = "";
    if (totalShared.length > 0) {
        let title = comparingUsers.length === 2 
            ? `✨ <strong>${comparingUsers[0].name} y ${comparingUsers[1].name}</strong> coinciden en:`
            : `👥 <strong>Los seleccionados</strong> coinciden en:`;
        
        html += `<div style="margin-bottom: 1.5rem;">${title}\n`;
        totalShared.forEach(b => {
            html += `• ${DAYS[b.day]}: ${formatSlotTime(b.start)} a ${formatSlotTime(b.end)}\n`;
        });
        html += `</div>`;
    } else {
        html += `<p>❌ <strong>No hay coincidencia total</strong>.</p>`;
    }
    resultsContainer.innerHTML = html;
}

function formatSlotTime(idx) {
    const h = Math.floor(idx / BASE_SLOTS_PER_HOUR);
    const m = (idx % BASE_SLOTS_PER_HOUR) * ATOMIC_MINUTES;
    return `${h}:${m.toString().padStart(2,'0')}`;
}

function saveToLocalStorage() {
    localStorage.setItem('synctime_v2_users', JSON.stringify(users));
}

function loadFromLocalStorage() {
    let data = localStorage.getItem('synctime_v2_users');
    if (data) {
        users = JSON.parse(data);
    } else {
        // Migración de la versión 1 si existe
        const oldData = localStorage.getItem('synctime_users');
        if (oldData) {
            users = JSON.parse(oldData);
            // Convertir horarios de v1 (24h) a v2 (72 slots)
            users.forEach(u => {
                if (Object.keys(u.schedule[0]).length === 24) {
                    const newSched = {};
                    for(let d=0; d<7; d++) {
                        newSched[d] = Array(TOTAL_BASE_SLOTS).fill(0);
                        for(let h=0; h<24; h++) {
                            // Si estaba disponible en esa hora, marcar los 12 slots de 5min
                            if (u.schedule[d][h]) {
                                for(let k=0; k<12; k++) {
                                    newSched[d][h*12 + k] = 1;
                                }
                            }
                        }
                    }
                    u.schedule = newSched;
                }
            });
            saveToLocalStorage();
        }
    }
}

// --- SQLite Export/Import ---

async function exportDatabase() {
    if (!SQL) return alert("SQLite no está listo");
    const db = new SQL.Database();
    
    db.run("CREATE TABLE synctime (id INTEGER PRIMARY KEY, data TEXT)");
    db.run("INSERT INTO synctime (data) VALUES (?)", [JSON.stringify(users)]);
    
    const binary = db.export();
    const blob = new Blob([binary], { type: 'application/x-sqlite3' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SyncTime_DB_${Date.now()}.db`;
    a.click();
}

function setupDragAndDrop() {
    const body = document.body;

    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
        body.addEventListener(eventName, e => {
            e.preventDefault();
            e.stopPropagation();
        }, false);
    });

    ['dragenter', 'dragover'].forEach(eventName => {
        body.addEventListener(eventName, () => {
            body.classList.add('drag-active');
        }, false);
    });

    ['dragleave', 'drop'].forEach(eventName => {
        body.addEventListener(eventName, () => {
            body.classList.remove('drag-active');
        }, false);
    });

    body.addEventListener('drop', e => {
        const dt = e.dataTransfer;
        const file = dt.files[0];
        if (file) processDatabaseFile(file);
    });
}

async function importDatabase(input) {
    const file = input.files[0];
    if (file) processDatabaseFile(file);
}

function processDatabaseFile(file) {
    if (!SQL) return alert("SQLite no está listo. Reintenta en un momento.");
    
    const reader = new FileReader();
    reader.onload = function() {
        try {
            const uInt8Array = new Uint8Array(this.result);
            const db = new SQL.Database(uInt8Array);
            const res = db.exec("SELECT data FROM synctime LIMIT 1");
            
            if (res.length > 0) {
                users = JSON.parse(res[0].values[0][0]);
                saveToLocalStorage();
                selectUser(users[0].id);
                alert("✅ Base de datos importada correctamente.");
            } else {
                alert("❌ El archivo no parece ser una base de datos válida de SyncTime.");
            }
        } catch (err) {
            console.error("Error al procesar DB:", err);
            alert("❌ Error al leer el archivo .db");
        }
    };
    reader.readAsArrayBuffer(file);
}

// --- Excel Export ---
function exportToExcel() {
    const wb = XLSX.utils.book_new();
    const data = [["Día", "Hora", "Disponibles"]];
    
    DAYS.forEach((day, d) => {
        for (let s = 0; s < TOTAL_BASE_SLOTS; s++) {
            const avail = users.filter(u => {
                // Dominant availability in this atomic slot
                return u.schedule[d][s] === 1;
            }).map(u => u.name).join(", ");
            
            if (avail) {
                const h = Math.floor(s/BASE_SLOTS_PER_HOUR);
                const m = (s%BASE_SLOTS_PER_HOUR)*ATOMIC_MINUTES;
                data.push([day, `${h}:${m.toString().padStart(2,'0')}`, avail]);
            }
        }
    });

    const ws = XLSX.utils.aoa_to_sheet(data);
    XLSX.utils.book_append_sheet(wb, ws, "Resumen");
    XLSX.writeFile(wb, "SyncTime_Report.xlsx");
}
