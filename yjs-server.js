// yjs-server.js - Collaborative editing server
import { WebSocketServer } from 'ws';
import * as Y from 'yjs';
import { setupWSConnection } from 'y-websocket/bin/utils.js';
import http from 'http';

const PORT = process.env.YJS_PORT || 1234;

// Create HTTP server
const server = http.createServer((request, response) => {
  response.writeHead(200, { 'Content-Type': 'text/plain' });
  response.end('Yjs WebSocket Server Running');
});

// Create WebSocket server
const wss = new WebSocketServer({ server });

// Store documents in memory (in production, use a database)
const docs = new Map();

wss.on('connection', (conn, req) => {
  console.log('✅ New Yjs client connected');
  
  setupWSConnection(conn, req, {
    // Store documents in memory
    gc: true, // Enable garbage collection
  });
  
  conn.on('close', () => {
    console.log('❌ Yjs client disconnected');
  });
});

server.listen(PORT, () => {
  console.log(`🔗 Yjs WebSocket Server running on ws://localhost:${PORT}`);
  console.log(`📝 Collaborative editing ready for multiple users`);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('Shutting down Yjs server...');
  wss.close(() => {
    server.close(() => {
      console.log('Yjs server closed');
      process.exit(0);
    });
  });
});