// server.js – Full backend with file upload, real‑time updates, static frontend
// Updated: Fixed mutual communication between customer and admin, profit analytics based on actual data

const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const cors = require('cors');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: { origin: '*', methods: ['GET', 'POST'] }
});

// Middleware
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Serve static frontend files from current directory
app.use(express.static(__dirname));

// Ensure uploads folder exists
const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir);

// Multer config
const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadDir),
    filename: (req, file, cb) => {
        const unique = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, unique + path.extname(file.originalname));
    }
});
const upload = multer({ storage, limits: { fileSize: 50 * 1024 * 1024 } });

// ---------- JSON Database Helpers ----------
const DB_PATH = path.join(__dirname, 'db.json');
let db = {
    users: [],
    orders: [],
    messages: [],
    notifications: [],
    expenses: [],
    pricing: {
        blackWhite: 5,
        color: 10,
        imagePrint: 25
    }
};

function loadDB() {
    if (fs.existsSync(DB_PATH)) {
        const data = fs.readFileSync(DB_PATH, 'utf8');
        db = JSON.parse(data);
        if (!db.expenses) db.expenses = [];
    } else {
        const sampleUser = {
            id: genId(),
            firstName: 'John',
            lastName: 'Doe',
            email: 'john@example.com',
            phone: '0712345678',
            password: Buffer.from('password123').toString('base64'),
            address: '123 Main St, Nairobi',
            createdAt: new Date().toISOString(),
            lastActive: new Date().toISOString(),
            suspended: false,
            totalSpent: 0
        };
        db.users.push(sampleUser);
        
        // Sample expenses for demonstration based on actual system costs
        db.expenses = [
            { id: genId(), amount: 5000, category: 'Rent', date: new Date().toISOString(), description: 'Monthly rent' },
            { id: genId(), amount: 2000, category: 'Utilities', date: new Date().toISOString(), description: 'Electricity & Water' },
            { id: genId(), amount: 3000, category: 'Supplies', date: new Date().toISOString(), description: 'Paper and ink' }
        ];
        saveDB();
    }
}
function saveDB() { fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2)); }
loadDB();

function genId() { return Date.now() + '-' + Math.random().toString(36).substr(2, 9); }

// Helper: Add notification and emit via socket
function addNotification(userId, message, type = 'info') {
    const notification = {
        id: genId(),
        userId: userId,
        message: message,
        type: type,
        read: false,
        createdAt: new Date().toISOString()
    };
    db.notifications.push(notification);
    saveDB();
    // Emit to specific user if they're connected
    io.emit('notification', notification);
}

// ---------- Profit Analytics Helper - Based on ACTUAL system revenue and expenses ----------
function getProfitData(period) {
    const now = new Date();
    const labels = [];
    const revenueData = [];
    const expensesData = [];
    const profitData = [];
    
    // Get all completed orders (paid orders) for revenue - this is actual system revenue
    const completedOrders = db.orders.filter(o => o.paymentStatus === 'completed');
    
    switch(period) {
        case 'daily':
            // Last 30 days
            for (let i = 29; i >= 0; i--) {
                const date = new Date(now);
                date.setDate(now.getDate() - i);
                date.setHours(0, 0, 0, 0);
                const nextDate = new Date(date);
                nextDate.setDate(date.getDate() + 1);
                
                labels.push(date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }));
                
                // Revenue for this day from actual paid orders
                const dayRevenue = completedOrders
                    .filter(o => {
                        const orderDate = new Date(o.paymentDate || o.createdAt);
                        return orderDate >= date && orderDate < nextDate;
                    })
                    .reduce((sum, o) => sum + (o.paidAmount || o.finalCost || 0), 0);
                revenueData.push(dayRevenue);
                
                // Expenses for this day from actual recorded expenses
                const dayExpenses = db.expenses
                    .filter(e => {
                        const expenseDate = new Date(e.date);
                        return expenseDate >= date && expenseDate < nextDate;
                    })
                    .reduce((sum, e) => sum + e.amount, 0);
                expensesData.push(dayExpenses);
                
                profitData.push(dayRevenue - dayExpenses);
            }
            break;
            
        case 'weekly':
            // Last 12 weeks
            for (let i = 11; i >= 0; i--) {
                const weekStart = new Date(now);
                weekStart.setDate(now.getDate() - (now.getDay() + 7 * i));
                weekStart.setHours(0, 0, 0, 0);
                const weekEnd = new Date(weekStart);
                weekEnd.setDate(weekStart.getDate() + 7);
                
                labels.push(`Week ${Math.abs(i - 11) + 1}`);
                
                const weekRevenue = completedOrders
                    .filter(o => {
                        const orderDate = new Date(o.paymentDate || o.createdAt);
                        return orderDate >= weekStart && orderDate < weekEnd;
                    })
                    .reduce((sum, o) => sum + (o.paidAmount || o.finalCost || 0), 0);
                revenueData.push(weekRevenue);
                
                const weekExpenses = db.expenses
                    .filter(e => {
                        const expenseDate = new Date(e.date);
                        return expenseDate >= weekStart && expenseDate < weekEnd;
                    })
                    .reduce((sum, e) => sum + e.amount, 0);
                expensesData.push(weekExpenses);
                
                profitData.push(weekRevenue - weekExpenses);
            }
            break;
            
        case 'monthly':
            // Last 12 months
            for (let i = 11; i >= 0; i--) {
                const monthStart = new Date(now.getFullYear(), now.getMonth() - i, 1);
                const monthEnd = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
                
                labels.push(monthStart.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }));
                
                const monthRevenue = completedOrders
                    .filter(o => {
                        const orderDate = new Date(o.paymentDate || o.createdAt);
                        return orderDate >= monthStart && orderDate < monthEnd;
                    })
                    .reduce((sum, o) => sum + (o.paidAmount || o.finalCost || 0), 0);
                revenueData.push(monthRevenue);
                
                const monthExpenses = db.expenses
                    .filter(e => {
                        const expenseDate = new Date(e.date);
                        return expenseDate >= monthStart && expenseDate < monthEnd;
                    })
                    .reduce((sum, e) => sum + e.amount, 0);
                expensesData.push(monthExpenses);
                
                profitData.push(monthRevenue - monthExpenses);
            }
            break;
            
        case 'quarterly':
            // Last 8 quarters (2 years)
            for (let i = 7; i >= 0; i--) {
                const quarterStart = new Date(now.getFullYear(), now.getMonth() - (i * 3), 1);
                const quarterEnd = new Date(now.getFullYear(), now.getMonth() - (i * 3) + 3, 1);
                
                const quarter = Math.floor(quarterStart.getMonth() / 3) + 1;
                labels.push(`Q${quarter} ${quarterStart.getFullYear()}`);
                
                const quarterRevenue = completedOrders
                    .filter(o => {
                        const orderDate = new Date(o.paymentDate || o.createdAt);
                        return orderDate >= quarterStart && orderDate < quarterEnd;
                    })
                    .reduce((sum, o) => sum + (o.paidAmount || o.finalCost || 0), 0);
                revenueData.push(quarterRevenue);
                
                const quarterExpenses = db.expenses
                    .filter(e => {
                        const expenseDate = new Date(e.date);
                        return expenseDate >= quarterStart && expenseDate < quarterEnd;
                    })
                    .reduce((sum, e) => sum + e.amount, 0);
                expensesData.push(quarterExpenses);
                
                profitData.push(quarterRevenue - quarterExpenses);
            }
            break;
            
        case 'halfYearly':
            // Last 4 half-years (2 years)
            for (let i = 3; i >= 0; i--) {
                const halfStart = new Date(now.getFullYear(), now.getMonth() - (i * 6), 1);
                const halfEnd = new Date(now.getFullYear(), now.getMonth() - (i * 6) + 6, 1);
                
                const halfNum = Math.floor(halfStart.getMonth() / 6) + 1;
                labels.push(`${halfStart.getFullYear()} H${halfNum}`);
                
                const halfRevenue = completedOrders
                    .filter(o => {
                        const orderDate = new Date(o.paymentDate || o.createdAt);
                        return orderDate >= halfStart && orderDate < halfEnd;
                    })
                    .reduce((sum, o) => sum + (o.paidAmount || o.finalCost || 0), 0);
                revenueData.push(halfRevenue);
                
                const halfExpenses = db.expenses
                    .filter(e => {
                        const expenseDate = new Date(e.date);
                        return expenseDate >= halfStart && expenseDate < halfEnd;
                    })
                    .reduce((sum, e) => sum + e.amount, 0);
                expensesData.push(halfExpenses);
                
                profitData.push(halfRevenue - halfExpenses);
            }
            break;
            
        case 'yearly':
        default:
            // Last 5 years
            const currentYear = now.getFullYear();
            for (let i = 4; i >= 0; i--) {
                const year = currentYear - i;
                const yearStart = new Date(year, 0, 1);
                const yearEnd = new Date(year + 1, 0, 1);
                
                labels.push(year.toString());
                
                const yearRevenue = completedOrders
                    .filter(o => {
                        const orderDate = new Date(o.paymentDate || o.createdAt);
                        return orderDate >= yearStart && orderDate < yearEnd;
                    })
                    .reduce((sum, o) => sum + (o.paidAmount || o.finalCost || 0), 0);
                revenueData.push(yearRevenue);
                
                const yearExpenses = db.expenses
                    .filter(e => {
                        const expenseDate = new Date(e.date);
                        return expenseDate >= yearStart && expenseDate < yearEnd;
                    })
                    .reduce((sum, e) => sum + e.amount, 0);
                expensesData.push(yearExpenses);
                
                profitData.push(yearRevenue - yearExpenses);
            }
            break;
    }
    
    return { labels, revenue: revenueData, expenses: expensesData, profit: profitData };
}

// ---------- Auth ----------
app.post('/api/register', (req, res) => {
    try {
        const { firstName, lastName, email, phone, password, address } = req.body;
        
        if (!firstName || !lastName || !email || !phone || !password || !address) {
            return res.status(400).json({ error: 'All fields are required' });
        }
        
        const phoneRegex = /^[0-9]{10,12}$/;
        if (!phoneRegex.test(phone)) {
            return res.status(400).json({ error: 'Please enter a valid phone number (10-12 digits, numbers only)' });
        }
        
        if (db.users.find(u => u.email === email)) {
            return res.status(400).json({ error: 'Email already registered' });
        }
        
        if (db.users.find(u => u.phone === phone)) {
            return res.status(400).json({ error: 'Phone number already registered' });
        }
        
        const newUser = {
            id: genId(),
            firstName,
            lastName,
            email,
            phone,
            password: Buffer.from(password).toString('base64'),
            address,
            addresses: [address],
            createdAt: new Date().toISOString(),
            lastActive: new Date().toISOString(),
            suspended: false,
            totalSpent: 0
        };
        
        db.users.push(newUser);
        saveDB();
        
        const { password: _, ...safeUser } = newUser;
        res.json({ success: true, user: safeUser });
        
    } catch (error) {
        console.error('Registration error:', error);
        res.status(500).json({ error: 'Registration failed. Please try again.' });
    }
});

app.post('/api/login', (req, res) => {
    try {
        const { email, password } = req.body;
        
        if (!email || !password) {
            return res.status(400).json({ error: 'Email and password are required' });
        }
        
        const user = db.users.find(u => u.email === email);
        if (!user) return res.status(401).json({ error: 'User not found' });
        if (user.suspended) return res.status(401).json({ error: 'Account suspended' });
        if (Buffer.from(password).toString('base64') !== user.password) {
            return res.status(401).json({ error: 'Invalid password' });
        }
        
        user.lastActive = new Date().toISOString();
        saveDB();
        const { password: _, ...safeUser } = user;
        res.json({ success: true, user: safeUser });
        
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ error: 'Login failed. Please try again.' });
    }
});

app.post('/api/admin/login', (req, res) => {
    const { email, password } = req.body;
    if (email === 'amoskipkirui1927@gmail.com' && password === '34155041') {
        res.json({ success: true, agent: { id: 'admin1', name: 'Amos Kipkirui', email, role: 'super_admin' } });
    } else {
        res.status(401).json({ error: 'Invalid admin credentials' });
    }
});

// ---------- Profit Analytics Endpoint ----------
app.get('/api/admin/profit-analytics', (req, res) => {
    const period = req.query.period || 'monthly';
    const data = getProfitData(period);
    res.json(data);
});

// ---------- File Upload & Order Creation ----------
app.post('/api/orders', upload.array('files', 10), (req, res) => {
    try {
        const { customerId, customerName, customerEmail, customerPhone, settings } = JSON.parse(req.body.orderData);
        const files = req.files.map(f => ({
            name: f.originalname,
            size: f.size,
            type: f.mimetype,
            fileType: /image\/(jpeg|png|gif|bmp)/.test(f.mimetype) ? 'image' : 'document',
            serverPath: '/uploads/' + path.basename(f.path)
        }));
        const allImages = files.every(f => f.fileType === 'image');
        const copies = parseInt(settings.copies) || 1;
        
        let finalCost = null;
        
        if (allImages) {
            // Calculate cost for images immediately
            finalCost = files.length * db.pricing.imagePrint * copies;
        }
        
        const order = {
            id: genId(),
            customerId, 
            customerName, 
            customerEmail, 
            customerPhone,
            files,
            settings: { 
                ...settings, 
                finalPageCount: null, 
                copies: copies,
                allImages
            },
            finalCost: finalCost,
            amountToPay: finalCost,
            status: allImages ? 'awaiting_payment' : 'pending_admin_review',
            paymentStatus: 'pending',
            adminConfirmedPages: allImages,
            adminConfirmedAt: allImages ? new Date().toISOString() : null,
            createdAt: new Date().toISOString(),
            tracking: { 
                orderReceived: new Date().toISOString(), 
                adminConfirmed: allImages ? new Date().toISOString() : null 
            }
        };
        
        db.orders.push(order);
        saveDB();
        
        // Emit to all connected clients (admin and customer)
        io.emit('orderUpdate', order);
        
        const notificationMsg = allImages ? 
            `Your order #${order.id.slice(-8)} has been submitted. Please complete payment of Ksh ${finalCost}.` :
            `Your order #${order.id.slice(-8)} has been submitted and is pending admin review.`;
        addNotification(customerId, notificationMsg, 'order');
        
        res.json({ success: true, orderId: order.id, allImages, finalCost });
        
    } catch (error) {
        console.error('Order creation error:', error);
        res.status(500).json({ error: 'Failed to create order' });
    }
});

// ---------- Admin: get pending review orders ----------
app.get('/api/admin/orders/pending', (req, res) => {
    const pending = db.orders.filter(o => o.status === 'pending_admin_review');
    res.json(pending);
});

// Calculate final cost for an order
function calculateOrderCost(order, pageCount) {
    const copies = order.settings.copies || 1;
    const pricePerPage = order.settings.printType === 'bw' ? db.pricing.blackWhite : db.pricing.color;
    
    let printingCost = 0;
    if (pageCount && pageCount > 0) {
        printingCost = pageCount * pricePerPage * copies;
    }
    
    let imageCost = 0;
    if (order.files) {
        const imageFiles = order.files.filter(f => f.fileType === 'image');
        if (imageFiles.length > 0) {
            imageCost = imageFiles.length * db.pricing.imagePrint * copies;
        }
    }
    
    const totalCost = printingCost + imageCost;
    return totalCost;
}

app.post('/api/admin/orders/:orderId/confirm-pages', (req, res) => {
    const { finalPageCount } = req.body;
    const order = db.orders.find(o => o.id === req.params.orderId);
    
    if (!order) return res.status(404).json({ error: 'Order not found' });
    if (order.settings.allImages) return res.status(400).json({ error: 'Images have fixed pricing' });
    
    if (!finalPageCount || finalPageCount < 1) {
        return res.status(400).json({ error: 'Invalid page count' });
    }
    
    order.settings.finalPageCount = parseInt(finalPageCount);
    
    const calculatedCost = calculateOrderCost(order, finalPageCount);
    
    if (calculatedCost <= 0) {
        return res.status(400).json({ error: 'Calculated cost is invalid. Please check pricing configuration.' });
    }
    
    order.finalCost = calculatedCost;
    order.amountToPay = calculatedCost;
    order.adminConfirmedPages = true;
    order.adminConfirmedAt = new Date().toISOString();
    order.status = 'awaiting_payment';
    order.tracking.adminConfirmed = new Date().toISOString();
    
    saveDB();
    
    // Emit to all connected clients
    io.emit('orderUpdate', order);
    
    addNotification(order.customerId, `Your order #${order.id.slice(-8)} has been reviewed. Final cost: Ksh ${calculatedCost}. Please complete payment.`, 'order');
    
    res.json({ success: true, finalCost: calculatedCost });
});

app.post('/api/orders/:orderId/pay', (req, res) => {
    const { mpesaNumber } = req.body;
    const order = db.orders.find(o => o.id === req.params.orderId);
    
    if (!order) return res.status(404).json({ error: 'Order not found' });
    if (!order.adminConfirmedPages) return res.status(400).json({ error: 'Admin must confirm page count first' });
    
    const amountToPay = order.amountToPay || order.finalCost;
    
    if (!amountToPay || amountToPay <= 0) {
        return res.status(400).json({ error: 'Invalid order amount. Please contact support.' });
    }
    
    if (order.paymentStatus === 'completed') {
        return res.status(400).json({ error: 'Already paid' });
    }
    
    const phoneRegex = /^[0-9]{10,12}$/;
    if (!phoneRegex.test(mpesaNumber)) {
        return res.status(400).json({ error: 'Please enter a valid phone number (10-12 digits, numbers only)' });
    }
    
    order.paymentStatus = 'completed';
    order.status = 'paid';
    order.mpesaNumber = mpesaNumber;
    order.paymentDate = new Date().toISOString();
    order.paidAmount = amountToPay;
    
    saveDB();

    const user = db.users.find(u => u.id === order.customerId);
    if (user) {
        user.totalSpent = (user.totalSpent || 0) + amountToPay;
        saveDB();
    }

    // Emit to all connected clients
    io.emit('orderUpdate', order);
    addNotification(order.customerId, `Payment of Ksh ${amountToPay} received for order #${order.id.slice(-8)}. We will start processing soon.`, 'payment');
    
    res.json({ 
        success: true, 
        message: `Payment of Ksh ${amountToPay} successful`, 
        amount: amountToPay 
    });
});

app.put('/api/admin/orders/:orderId/status', (req, res) => {
    const { status } = req.body;
    const order = db.orders.find(o => o.id === req.params.orderId);
    if (!order) return res.status(404).json({ error: 'Order not found' });
    
    order.status = status;
    switch(status) {
        case 'printing': order.tracking.printing = new Date().toISOString(); break;
        case 'ready': order.tracking.ready = new Date().toISOString(); break;
        case 'completed': order.tracking.completed = new Date().toISOString(); break;
        case 'cancelled': order.tracking.cancelled = new Date().toISOString(); break;
    }
    saveDB();
    
    // Emit to all connected clients
    io.emit('orderUpdate', order);
    
    let friendlyMessage = '';
    switch(status) {
        case 'paid': friendlyMessage = `Payment confirmed for order #${order.id.slice(-8)}. We will start processing soon.`; break;
        case 'printing': friendlyMessage = `Your order #${order.id.slice(-8)} is now being printed.`; break;
        case 'ready': friendlyMessage = `Your order #${order.id.slice(-8)} is ready for pickup.`; break;
        case 'completed': friendlyMessage = `Your order #${order.id.slice(-8)} has been completed. Thank you!`; break;
        case 'cancelled': friendlyMessage = `Your order #${order.id.slice(-8)} has been cancelled.`; break;
        default: friendlyMessage = `Order #${order.id.slice(-8)} status updated to ${status}`;
    }
    addNotification(order.customerId, friendlyMessage, 'order');
    
    res.json({ success: true });
});

// ---------- File download for admin ----------
app.get('/api/orders/:orderId/file/:fileIndex', (req, res) => {
    const order = db.orders.find(o => o.id === req.params.orderId);
    if (!order) return res.status(404).json({ error: 'Order not found' });
    const file = order.files[parseInt(req.params.fileIndex)];
    if (!file) return res.status(404).json({ error: 'File not found' });
    const filePath = path.join(__dirname, file.serverPath);
    if (fs.existsSync(filePath)) {
        res.download(filePath, file.name);
    } else {
        res.status(404).json({ error: 'File missing on server' });
    }
});

// ---------- Get orders for a customer ----------
app.get('/api/users/:userId/orders', (req, res) => {
    const userOrders = db.orders
        .filter(o => o.customerId === req.params.userId)
        .sort((a,b) => new Date(b.createdAt) - new Date(a.createdAt));
    
    userOrders.forEach(order => {
        if (!order.amountToPay && order.finalCost) {
            order.amountToPay = order.finalCost;
        }
    });
    
    res.json(userOrders);
});

// ---------- Admin stats & all orders ----------
app.get('/api/admin/stats', (req, res) => {
    const totalOrders = db.orders.length;
    const completedOrders = db.orders.filter(o => o.status === 'completed').length;
    const totalRevenue = db.orders
        .filter(o => o.paymentStatus === 'completed')
        .reduce((sum, o) => sum + (o.paidAmount || o.finalCost || 0), 0);
    const pendingReview = db.orders.filter(o => o.status === 'pending_admin_review').length;
    const awaitingPayment = db.orders.filter(o => o.status === 'awaiting_payment').length;
    const activeOrders = db.orders.filter(o => ['paid','printing','ready'].includes(o.status)).length;
    res.json({ totalOrders, completedOrders, totalRevenue, pendingReview, awaitingPayment, activeOrders, customers: db.users.length });
});

app.get('/api/admin/orders', (req, res) => {
    const orders = db.orders.sort((a,b) => new Date(b.createdAt) - new Date(a.createdAt));
    orders.forEach(order => {
        if (!order.amountToPay && order.finalCost) {
            order.amountToPay = order.finalCost;
        }
    });
    res.json(orders);
});

// ---------- Messaging - FIXED MUTUAL COMMUNICATION ----------
app.get('/api/users/:userId/messages', (req, res) => {
    const userId = req.params.userId;
    const userMessages = db.messages.filter(m => 
        !m.deletedBy.includes(userId) && (m.senderId === userId || m.recipientId === userId)
    ).sort((a,b) => new Date(a.createdAt) - new Date(b.createdAt));
    res.json(userMessages);
});

app.post('/api/messages', (req, res) => {
    const { senderId, senderType, recipientId, recipientType, content } = req.body;
    const message = {
        id: genId(),
        senderId, 
        senderType, 
        recipientId, 
        recipientType,
        content, 
        createdAt: new Date().toISOString(),
        read: false, 
        deletedBy: []
    };
    db.messages.push(message);
    saveDB();
    
    // Emit to both sender and recipient via socket
    io.emit('newMessage', message);
    
    // Also create notification for recipient if it's from customer to admin or vice versa
    if (recipientType === 'admin') {
        // Notify admin about new customer message (handled by socket)
    } else if (recipientType === 'customer') {
        addNotification(recipientId, `New message from ${senderType === 'admin' ? 'Support Team' : 'Customer'}`, 'message');
    }
    
    res.json({ success: true, message });
});

app.put('/api/messages/:messageId/read', (req, res) => {
    const msg = db.messages.find(m => m.id === req.params.messageId);
    if (msg) { 
        msg.read = true; 
        saveDB();
    }
    res.json({ success: true });
});

app.delete('/api/messages/:messageId/for-me', (req, res) => {
    const { userId } = req.body;
    const msg = db.messages.find(m => m.id === req.params.messageId);
    if (msg && !msg.deletedBy.includes(userId)) {
        msg.deletedBy.push(userId);
        saveDB();
        io.emit('messageDeleted', { messageId: msg.id, forEveryone: false });
    }
    res.json({ success: true });
});

// Admin conversations - FIXED to show all messages properly
app.get('/api/admin/conversations', (req, res) => {
    const convMap = new Map();
    db.messages.forEach(msg => {
        if (msg.deletedBy.includes('admin')) return;
        let customerId = null;
        if (msg.senderType === 'customer') customerId = msg.senderId;
        if (msg.recipientType === 'customer') customerId = msg.recipientId;
        if (!customerId) return;
        if (!convMap.has(customerId)) convMap.set(customerId, []);
        convMap.get(customerId).push(msg);
    });
    const result = [];
    for (let [cid, msgs] of convMap.entries()) {
        const user = db.users.find(u => u.id === cid);
        const unreadCount = msgs.filter(m => !m.read && m.senderType === 'customer').length;
        result.push({
            customerId: cid,
            customerName: user ? `${user.firstName} ${user.lastName}` : 'Unknown',
            customerPhone: user ? user.phone : 'Unknown',
            unreadCount: unreadCount,
            messages: msgs.sort((a,b) => new Date(a.createdAt) - new Date(b.createdAt))
        });
    }
    res.json(result);
});

// Admin broadcast message
app.post('/api/admin/broadcast', (req, res) => {
    const { recipientIds, content } = req.body;
    if (!recipientIds || !recipientIds.length) return res.status(400).json({ error: 'No recipients selected' });
    const messages = [];
    for (const recipientId of recipientIds) {
        const msg = {
            id: genId(),
            senderId: 'admin',
            senderType: 'admin',
            recipientId: recipientId,
            recipientType: 'customer',
            content: content,
            createdAt: new Date().toISOString(),
            read: false,
            deletedBy: []
        };
        db.messages.push(msg);
        messages.push(msg);
        // Emit to recipient
        io.emit('newMessage', msg);
        addNotification(recipientId, `Broadcast: ${content.substring(0, 100)}${content.length > 100 ? '...' : ''}`, 'message');
    }
    saveDB();
    res.json({ success: true, count: messages.length });
});

// ---------- Notifications ----------
app.get('/api/users/:userId/notifications', (req, res) => {
    const notifications = db.notifications.filter(n => n.userId === req.params.userId).sort((a,b) => new Date(b.createdAt) - new Date(a.createdAt));
    res.json(notifications);
});

app.put('/api/notifications/:notificationId/read', (req, res) => {
    const notification = db.notifications.find(n => n.id === req.params.notificationId);
    if (notification) { notification.read = true; saveDB(); }
    res.json({ success: true });
});

app.put('/api/notifications/mark-all-read', (req, res) => {
    const { userId } = req.body;
    db.notifications.forEach(n => { if (n.userId === userId) n.read = true; });
    saveDB();
    res.json({ success: true });
});

// ---------- Pricing ----------
app.get('/api/pricing', (req, res) => res.json(db.pricing));
app.post('/api/admin/pricing', (req, res) => {
    db.pricing = { ...db.pricing, ...req.body };
    saveDB();
    res.json({ success: true });
});

// ---------- Users ----------
app.get('/api/admin/users', (req, res) => {
    const safe = db.users.map(({ password, ...rest }) => rest);
    res.json(safe);
});
app.delete('/api/admin/users/:userId', (req, res) => {
    db.users = db.users.filter(u => u.id !== req.params.userId);
    db.orders = db.orders.filter(o => o.customerId !== req.params.userId);
    db.messages = db.messages.filter(m => m.senderId !== req.params.userId && m.recipientId !== req.params.userId);
    saveDB();
    res.json({ success: true });
});
app.put('/api/admin/users/:userId/toggle-suspend', (req, res) => {
    const user = db.users.find(u => u.id === req.params.userId);
    if (user) { 
        user.suspended = !user.suspended; 
        saveDB();
        addNotification(user.id, `Your account has been ${user.suspended ? 'suspended' : 'activated'} by admin. Please contact support if you have questions.`, 'account');
    }
    res.json({ success: true, suspended: user ? user.suspended : false });
});

// ---------- Unattended tasks count ----------
app.get('/api/admin/unattended-count', (req, res) => {
    const pendingReview = db.orders.filter(o => o.status === 'pending_admin_review').length;
    const unreadMessages = db.messages.filter(m => m.senderType === 'customer' && !m.read && !m.deletedBy.includes('admin')).length;
    res.json({ pendingReview, unreadMessages });
});

// ---------- Start Server ----------
const PORT = process.env.PORT || 5000;
server.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));